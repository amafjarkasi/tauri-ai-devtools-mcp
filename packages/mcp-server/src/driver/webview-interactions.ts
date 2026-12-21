import { z } from 'zod';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
   executeInWebview,
   executeInWebviewWithContext,
   executeAsyncInWebview,
   captureScreenshot,
   getConsoleLogs as getConsoleLogsFromCapture,
   ScreenshotResult,
} from './webview-executor.js';
import { SCRIPTS, buildScript, buildTypeScript, buildKeyEventScript } from './scripts/index.js';

// ============================================================================
// Structured error surfaces
// ============================================================================

/**
 * Build a structured, three-part error message (what / why / next) so an AI
 * agent — or a human — can diagnose a failure and choose a recovery without
 * guessing. Generic "something went wrong" errors are especially costly in
 * agentic loops, where the agent must decide whether to retry, re-target, or
 * escalate. `next` offers concrete suggestions tailored to the failure kind.
 */
export function structuredError(
   what: string,
   why: string,
   next: string[],
): Error {
   const lines = [`What: ${what}`, `Why: ${why}`, 'Next:'];
   for (const suggestion of next) {
      lines.push(`  - ${suggestion}`);
   }

   return new Error(lines.join('\n'));
}

/** Map a raw error message to concrete recovery suggestions by failure kind. */
function recoveryHints(message: string): string[] {
   const m = message.toLowerCase();
   const hints: string[] = [];

   if (m.includes('element not found')) {
      hints.push('The selector matched nothing — the element may have moved, been renamed, or been restyled.');
      hints.push('Re-run webview_dom_snapshot to get fresh refs, or use a role+name selector (strategy "role").');
      hints.push('The interact tool self-heals by text/role when a selector fails; check the result for a self-heal note.');
   } else if (m.includes('ambiguous') || m.includes('more match')) {
      hints.push('The selector matched multiple elements — pass `nth` to pick one, or narrow the selector.');
   } else if (m.includes('timeout') || m.includes('timed out')) {
      hints.push('The operation timed out — the app may be busy or the condition never became true.');
      hints.push('Increase the timeout, or wait for a more specific condition with webview_wait_for.');
   } else if (m.includes('requires') || m.includes('must be')) {
      hints.push('A required parameter is missing or invalid — check the tool schema for the expected fields.');
   } else if (m.includes('not available') || m.includes('unavailable')) {
      hints.push('A capability is unavailable in this webview — ensure the app is connected and the bridge plugin is loaded.');
   }

   if (hints.length === 0) {
      hints.push('Inspect the app state with webview_dom_snapshot or a screenshot to understand the current UI.');
      hints.push('Retry the operation, or break it into smaller steps with tauri_ui(op: "batch").');
   }

   return hints;
}

// ============================================================================
// Base Schema for Window Targeting
// ============================================================================

/**
 * Base schema mixin for tools that can target a specific window and app.
 * All webview tools extend this to support multi-window and multi-app scenarios.
 */
export const WindowTargetSchema = z.object({
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

// ============================================================================
// Shared Selector Strategy
// ============================================================================

/**
 * Reusable strategy field for tools that accept a selector.
 * Defaults to 'css' for backward compatibility.
 */
const selectorStrategyField = z.enum([ 'css', 'xpath', 'text', 'role' ]).default('css').describe(
   'Selector strategy: "css" (default) for CSS selectors, "xpath" for XPath expressions, ' +
   '"text" to find elements by text content (with fallback to placeholder, aria-label, ' +
   'and title), or "role" to find by ARIA role + accessible name (e.g. role "button" named ' +
   '"Login" — the most resilient strategy, surviving layout/class/wording changes). Ref IDs ' +
   '(e.g., "ref=e3") work with any strategy. The "role" strategy also accepts an inline ' +
   'selector like "role:button:Login".'
);

/**
 * Optional nth parameter for disambiguating multiple matches.
 * Required when a text selector matches more than one visible element.
 */
const nthField = z.number().int().min(0).optional().describe(
   'Zero-based index to pick one of several matching elements. ' +
   'Omit when the selector is unique. Required when a text selector matches more than one visible element.'
);

// ============================================================================
// Schemas
// ============================================================================

export const InteractSchema = WindowTargetSchema.extend({
   action: z.enum([
      'click', 'double-click', 'long-press', 'scroll', 'swipe', 'focus',
      'hover', 'right-click', 'select_option', 'check', 'uncheck',
      'fill_form', 'drag_and_drop', 'type', 'clear', 'submit', 'press_key', 'read',
   ]).describe(
      'Type of interaction: pointer (click, double-click, long-press, hover, ' +
      'right-click), scroll/swipe, text input (type, clear, submit, press_key), ' +
      'form controls (focus, select_option, check, uncheck, fill_form), state ' +
      'reading (read), or drag_and_drop.'
   ),
   selector: z.string().optional().describe(
      'Element selector: CSS selector (default), XPath expression, text content, or ref ID (e.g., "ref=e3")'
   ),
   strategy: selectorStrategyField,
   nth: nthField,
   x: z.number().optional().describe('X coordinate for direct coordinate interaction'),
   y: z.number().optional().describe('Y coordinate for direct coordinate interaction'),
   duration: z.number().optional()
      .describe('Duration in ms for long-press or swipe (default: 500ms for long-press, 300ms for swipe)'),
   scrollX: z.number().optional().describe('Horizontal scroll amount in pixels (positive = right)'),
   scrollY: z.number().optional().describe('Vertical scroll amount in pixels (positive = down)'),
   fromX: z.number().optional().describe('Starting X coordinate for swipe'),
   fromY: z.number().optional().describe('Starting Y coordinate for swipe'),
   toX: z.number().optional().describe('Ending X coordinate for swipe'),
   toY: z.number().optional().describe('Ending Y coordinate for swipe'),
   value: z.string().optional().describe(
      'Option value or label (for "select_option"), the text to type (for "type"), ' +
      'or the key to press (for "press_key", e.g. "Enter", "Tab", "ArrowDown")'
   ),
   modifiers: z.array(z.enum([ 'Shift', 'Control', 'Alt', 'Meta' ])).optional().describe(
      'Modifier keys held during a "click" (e.g. ["Shift"] for Shift+Click)'
   ),
   attribute: z.string().optional().describe(
      'Attribute name to read (for "read") — e.g. "href", "aria-label". When set, ' +
      'the read action returns just that attribute instead of the full state.'
   ),
   targetSelector: z.string().optional().describe('Drop target selector (for "drag_and_drop")'),
   fields: z.array(z.object({
      selector: z.string(),
      value: z.union([ z.string(), z.boolean(), z.number() ]),
   })).optional().describe('Array of {selector, value} entries for bulk "fill_form"'),
});

export const ScreenshotSchema = WindowTargetSchema.extend({
   format: z.enum([ 'png', 'jpeg' ]).optional().default('jpeg').describe('Image format'),
   quality: z.number().min(0).max(100).optional().default(80).describe('JPEG quality (0-100, only for jpeg format)'),
   filePath: z.string().optional().describe('File path to save the screenshot to instead of returning as base64'),
   maxWidth: z.number().int().positive().optional().describe(
      'Maximum width in pixels. Images wider than this will be scaled down proportionally. ' +
      'Can also be set via TAURI_MCP_SCREENSHOT_MAX_WIDTH environment variable.'
   ),
   allowScreenCapture: z.boolean().optional().default(false).describe(
      'Allow an interactive OS screen-sharing permission prompt if native and html2canvas capture fail'
   ),
   selector: z.string().optional().describe(
      'Optional CSS selector or ref to scope the capture to a single element ' +
      '(e.g. a dialog or card) instead of the full viewport. Uses html2canvas.'
   ),
});

export const KeyboardSchema = WindowTargetSchema.extend({
   action: z.enum([ 'type', 'press', 'down', 'up' ])
      .describe('Keyboard action type: "type" for typing text into an element, "press/down/up" for key events'),
   selector: z.string().optional().describe(
      'Element selector for element to type into (required for "type" action): ' +
      'CSS selector (default), XPath, text content, or ref ID'
   ),
   strategy: selectorStrategyField,
   nth: nthField,
   text: z.string().optional().describe('Text to type (required for "type" action)'),
   key: z.string().optional().describe('Key to press (required for "press/down/up" actions, e.g., "Enter", "a", "Escape")'),
   modifiers: z.array(z.enum([ 'Control', 'Alt', 'Shift', 'Meta' ])).optional().describe('Modifier keys to hold'),
});

export const WaitForSchema = WindowTargetSchema.extend({
   type: z.enum([ 'selector', 'text', 'gone', 'url', 'network-idle', 'dom-mutation', 'ipc-event' ])
      .describe('What to wait for'),
   value: z.string().describe(
      'Selector/ref, text content, URL substring, idle ms (default 500), or an ' +
      'IPC event/command name to wait for (ipc-event resolves on a new event, or ' +
      'one matching the name)'
   ),
   strategy: selectorStrategyField.describe(
      'Selector strategy (applies when type is "selector" or "gone"): "css" (default), "xpath", or "text".'
   ),
   timeout: z.number().optional().default(5000).describe('Timeout in milliseconds (default: 5000ms)'),
});

export const ExecuteJavaScriptSchema = WindowTargetSchema.extend({
   script: z.string().describe(
      'JavaScript code to execute in the webview context. ' +
      'If returning a value, it must be JSON-serializable. ' +
      'For functions that return values, use IIFE syntax: "(() => { return value; })()" not "() => { return value; }"'
   ),
   args: z.array(z.unknown()).optional().describe('Arguments to pass to the script'),
   timeout: z.number().int().positive().optional().describe('Execution timeout in milliseconds'),
});

export const FocusElementSchema = WindowTargetSchema.extend({
   selector: z.string().describe('CSS selector for element to focus'),
   strategy: selectorStrategyField,
   nth: nthField,
});

export const FindElementSchema = WindowTargetSchema.extend({
   selector: z.string().describe(
      'The selector to find: CSS selector (default), XPath expression, text content, or ref ID (e.g., "ref=e3"). ' +
      'Interpretation depends on strategy.'
   ),
   strategy: selectorStrategyField,
   nth: nthField,
   limit: z.number().int().min(1).max(50).optional().default(5)
      .describe('Maximum number of matches to return. Total match count is always reported.'),
   properties: z.array(z.string()).optional().describe(
      'Computed CSS properties to include for each match, e.g. ["display","opacity","font-size"].'
   ),
   visibleOnly: z.boolean().optional().default(true)
      .describe('Return only rendered elements. Set false to include display:none and off-screen nodes.'),
   includeHtml: z.boolean().optional().default(false)
      .describe('Include outerHTML for each match, truncated to 2000 characters.'),
});

export const GetConsoleLogsSchema = WindowTargetSchema.extend({
   filter: z.string().optional().describe('Regex or keyword to filter logs'),
   since: z.string().optional().describe('ISO timestamp to filter logs since'),
});

export const DomSnapshotSchema = WindowTargetSchema.extend({
   type: z.enum([ 'accessibility', 'structure' ]).describe('Snapshot type'),
   selector: z.string().optional().describe(
      'Selector to scope the snapshot: CSS selector (default), XPath, text content, or ref ID. If omitted, snapshots entire document.'
   ),
   strategy: selectorStrategyField,
   diff: z.boolean().optional().default(false)
      .describe('Return only added/removed lines compared to the previous snapshot of this window.'),
   interactiveOnly: z.boolean().optional().default(true)
      .describe('For accessibility snapshots, flatten non-interactive containers to save tokens (default: true).'),
   maxDepth: z.number().int().positive().optional()
      .describe('Maximum tree depth to traverse.'),
});

// ============================================================================
// Implementation Functions
// ============================================================================

export async function interact(options: {
   action: string;
   selector?: string;
   strategy?: string;
   nth?: number;
   x?: number;
   y?: number;
   duration?: number;
   scrollX?: number;
   scrollY?: number;
   fromX?: number;
   fromY?: number;
   toX?: number;
   toY?: number;
   value?: string;
   modifiers?: string[];
   attribute?: string;
   targetSelector?: string;
   fields?: Array<{ selector: string; value: string | boolean | number }>;
   windowId?: string;
   appIdentifier?: string | number;
}): Promise<string> {
   const {
      action, selector, strategy, nth, x, y, duration, scrollX, scrollY,
      fromX, fromY, toX, toY, value, modifiers, attribute, targetSelector, fields, windowId, appIdentifier,
   } = options;

   // Handle swipe action separately since it has different logic
   if (action === 'swipe') {
      return performSwipe({ fromX, fromY, toX, toY, duration, windowId, appIdentifier });
   }

   // Handle focus action
   if (action === 'focus') {
      if (!selector) {
         throw new Error('Focus action requires a selector');
      }
      return focusElement({ selector, strategy, nth, windowId, appIdentifier });
   }

   const script = buildScript(SCRIPTS.interact, {
      action,
      selector: selector ?? null,
      strategy: strategy ?? 'css',
      nth: nth ?? null,
      x: x ?? null,
      y: y ?? null,
      duration: duration ?? 500,
      scrollX: scrollX ?? 0,
      scrollY: scrollY ?? 0,
      value: value ?? null,
      modifiers: modifiers ?? null,
      attribute: attribute ?? null,
      targetSelector: targetSelector ?? null,
      fields: fields ?? null,
   });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw structuredError(
         `The "${action}" interaction failed.`,
         message,
         recoveryHints(message),
      );
   }
}

interface SwipeOptions {
   fromX?: number;
   fromY?: number;
   toX?: number;
   toY?: number;
   duration?: number;
   windowId?: string;
   appIdentifier?: string | number;
}

async function performSwipe(options: SwipeOptions): Promise<string> {
   const { fromX, fromY, toX, toY, duration = 300, windowId, appIdentifier } = options;

   if (fromX === undefined || fromY === undefined || toX === undefined || toY === undefined) {
      throw new Error('Swipe action requires fromX, fromY, toX, and toY coordinates');
   }

   const script = buildScript(SCRIPTS.swipe, { fromX, fromY, toX, toY, duration });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw structuredError('The swipe gesture failed.', message, recoveryHints(message));
   }
}

export interface ScreenshotOptions {
   quality?: number;
   format?: 'png' | 'jpeg';
   windowId?: string;
   filePath?: string;
   appIdentifier?: string | number;
   maxWidth?: number;
   allowScreenCapture?: boolean;
   selector?: string;
}

export interface ScreenshotFileResult {
   filePath: string;
   format: 'png' | 'jpeg';
}

export async function screenshot(options: ScreenshotOptions = {}): Promise<ScreenshotResult | ScreenshotFileResult> {
   const { quality, format = 'jpeg', windowId, filePath, appIdentifier, maxWidth, allowScreenCapture, selector } = options;

   // Use the native screenshot function from webview-executor
   const result = await captureScreenshot({
      format, quality, windowId, appIdentifier, maxWidth, allowScreenCapture, selector,
   });

   // If filePath is provided, write to file instead of returning base64
   if (filePath) {
      // Find the image content in the result
      const imageContent = result.content.find((c) => { return c.type === 'image'; });

      if (!imageContent || imageContent.type !== 'image') {
         throw new Error('Screenshot capture failed: no image data');
      }

      const resolvedPath = resolve(filePath);

      await writeFile(resolvedPath, imageContent.data, 'base64');

      return { filePath: resolvedPath, format };
   }

   return result;
}

export interface KeyboardOptions {
   action: string;
   selectorOrKey?: string;
   strategy?: string;
   nth?: number;
   textOrModifiers?: string | string[];
   modifiers?: string[];
   windowId?: string;
   appIdentifier?: string | number;
}

export async function keyboard(options: KeyboardOptions): Promise<string> {
   const { action, selectorOrKey, strategy, nth, textOrModifiers, modifiers, windowId, appIdentifier } = options;

   // Handle the different parameter combinations based on action
   if (action === 'type') {
      const selector = selectorOrKey;

      const text = textOrModifiers as string;

      if (!selector || text === undefined) {
         throw structuredError(
            'The type action is missing required parameters.',
            'A type action needs both a selector (the input to type into) and text (what to type).',
            ['Provide a `selector` (CSS, XPath, text, ref, or role:role:name).',
             'Provide `text` — the string to type into the element.'],
         );
      }

      const script = buildTypeScript(selector, text, strategy, nth);

       try {
          return await executeInWebview(script, windowId, appIdentifier);
       } catch(error: unknown) {
          const message = error instanceof Error ? error.message : String(error);

          throw structuredError('The type action failed.', message, recoveryHints(message));
       }
    }

    // For press/down/up actions: key is required, modifiers optional
    const key = selectorOrKey;

    const mods = Array.isArray(textOrModifiers) ? textOrModifiers : modifiers;

    if (!key) {
       throw structuredError(
          `The "${action}" keyboard action is missing a key.`,
          'A key parameter is required for press/down/up actions.',
          ['Pass a `key` such as "Enter", "Escape", "Tab", or a letter (e.g. "s").',
           'Add `modifiers` (Control/Alt/Shift/Meta) for shortcut combinations.'],
       );
    }

    const script = buildKeyEventScript(action, key, mods || []);

    try {
       return await executeInWebview(script, windowId, appIdentifier);
    } catch(error: unknown) {
       const message = error instanceof Error ? error.message : String(error);

       throw structuredError('The keyboard action failed.', message, recoveryHints(message));
    }
}

export interface WaitForOptions {
   type: string;
   value: string;
   strategy?: string;
   timeout?: number;
   windowId?: string;
   appIdentifier?: string | number;
}

export async function waitFor(options: WaitForOptions): Promise<string> {
   const { type, value, strategy, timeout = 5000, windowId, appIdentifier } = options;

   const script = buildScript(SCRIPTS.waitFor, { type, value, strategy: strategy ?? 'css', timeout });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw structuredError(
         `Waiting for "${type}" did not succeed.`,
         message,
         recoveryHints(message),
      );
   }
}

export interface ExecuteJavaScriptOptions {
   script: string;
   args?: unknown[];
   timeout?: number;
   windowId?: string;
   appIdentifier?: string | number;
}

export async function executeJavaScript(options: ExecuteJavaScriptOptions): Promise<string> {
   const { script, args, timeout, windowId, appIdentifier } = options;

   // If args are provided, we need to inject them into the script context
   const wrappedScript = args && args.length > 0
      ? `
         (function() {
            const args = ${JSON.stringify(args)};
            return (${script}).apply(null, args);
         })();
      `
      : script;

   try {
      const execution = timeout === undefined
         ? await executeInWebviewWithContext(wrappedScript, windowId, appIdentifier)
         : {
            result: await executeAsyncInWebview(buildTimedScript(wrappedScript), windowId, timeout, appIdentifier),
            windowLabel: windowId ?? 'main',
         };

      const { result, windowLabel, warning } = execution;

      // Build response with window context
      let response = result;

      if (warning) {
         response = `⚠️ ${warning}\n\n${response}`;
      }

      // Add window info footer for clarity
      response += `\n\n[Executed in window: ${windowLabel}]`;

      return response;
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw structuredError(
         'JavaScript execution in the webview failed.',
         message,
         recoveryHints(message),
      );
   }
}

function buildTimedScript(script: string): string {
   const trimmed = script.trim();

   if (/\breturn\b/.test(trimmed) && !trimmed.startsWith('(')) {
      return `return (async () => { ${trimmed} })();`;
   }

   return `return (${trimmed});`;
}

export interface FocusElementOptions {
   selector: string;
   strategy?: string;
   nth?: number;
   windowId?: string;
   appIdentifier?: string | number;
}

export async function focusElement(options: FocusElementOptions): Promise<string> {
   const { selector, strategy, nth, windowId, appIdentifier } = options;

   const script = buildScript(SCRIPTS.focus, { selector, strategy: strategy ?? 'css', nth: nth ?? null });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw structuredError('Focusing the element failed.', message, recoveryHints(message));
   }
}

export interface FindElementOptions {
   selector: string;
   strategy: string;
   nth?: number;
   limit?: number;
   properties?: string[];
   visibleOnly?: boolean;
   includeHtml?: boolean;
   windowId?: string;
   appIdentifier?: string | number;
}

/**
 * Find an element using various selector strategies.
 */
export async function findElement(options: FindElementOptions): Promise<string> {
   const { selector, strategy, nth, limit, properties, visibleOnly, includeHtml, windowId, appIdentifier } = options;

   await ensureAriaApiLoaded(windowId, appIdentifier);

   const script = buildScript(SCRIPTS.findElement, {
      selector,
      strategy,
      nth: nth ?? null,
      limit: limit ?? 5,
      properties: properties || [],
      visibleOnly: visibleOnly ?? true,
      includeHtml: includeHtml ?? false,
   });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Find element failed: ${message}`);
   }
}

export interface GetConsoleLogsOptions {
   lines?: number;
   level?: 'log' | 'debug' | 'info' | 'warn' | 'error';
   maxChars?: number;
   maxCharsPerEntry?: number;
   filter?: string;
   since?: string;
   windowId?: string;
   appIdentifier?: string | number;
}

/**
 * Get console logs from the webview.
 */
export async function getConsoleLogs(options: GetConsoleLogsOptions = {}): Promise<string> {
   const { lines = 50, level, maxChars = 20000, maxCharsPerEntry = 2000, filter, since, windowId, appIdentifier } = options;

   try {
      return await getConsoleLogsFromCapture({ filter, since, lines, windowId, appIdentifier, level, maxChars, maxCharsPerEntry });
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to get console logs: ${message}`);
   }
}

export interface DomSnapshotOptions {
   type: 'accessibility' | 'structure';
   selector?: string;
   strategy?: string;
   diff?: boolean;
   interactiveOnly?: boolean;
   maxDepth?: number;
   windowId?: string;
   appIdentifier?: string | number;
}

/**
 * Generate a structured DOM snapshot for AI consumption.
 * Uses aria-api for comprehensive, spec-compliant accessibility computation.
 */
export async function domSnapshot(options: DomSnapshotOptions): Promise<string> {
   const { type, selector, strategy, diff = false, interactiveOnly = true, maxDepth, windowId, appIdentifier } = options;

   // Only load aria-api for accessibility snapshots
   if (type === 'accessibility') {
      await ensureAriaApiLoaded(windowId, appIdentifier);
   }

   // Then execute the snapshot script
   const script = buildScript(SCRIPTS.domSnapshot, {
      type,
      selector: selector ?? null,
      strategy: strategy ?? 'css',
      diff,
      interactiveOnly,
      maxDepth: maxDepth ?? null,
   });

   try {
      return await executeInWebview(script, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`DOM snapshot failed: ${message}`);
   }
}

/**
 * Ensure aria-api library is loaded in the webview.
 * Uses the script manager to inject the library if not already present.
 */
async function ensureAriaApiLoaded(windowId?: string, appIdentifier?: string | number): Promise<void> {
   const { getAriaApiSource, ARIA_API_SCRIPT_ID: ariaApiScriptId } = await import('./scripts/aria-api-loader.js');

   const { registerScript, isScriptRegistered } = await import('./script-manager.js');

   if (await isScriptRegistered(ariaApiScriptId, appIdentifier)) {
      return;
   }

   await registerScript(ariaApiScriptId, 'inline', getAriaApiSource(), windowId, appIdentifier);
}

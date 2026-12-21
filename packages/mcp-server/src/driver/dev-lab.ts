import { z } from 'zod';
import { executeInWebview } from './webview-executor.js';
import { manageWindow } from './plugin-commands.js';
import { interact, keyboard } from './webview-interactions.js';
import { appControl } from './app-control.js';

export const DevLabSchema = z.object({
   mode: z.enum([
      'hud',
      'black_box',
      'heatmap',
      'chaos_monkey',
      'responsive_audit',
      'ipc_contract_check',
      'css_scratchpad',
      'ghost_overlay',
      'multi_sync',
      'walkthrough',
      'batch_actions',
      'parse_dev_errors',
   ]).describe('Creative/composite developer lab tool mode.'),
   action: z.string().optional().default('status').describe('Sub-action for the selected mode.'),
   name: z.string().optional().describe('CSS variable name (for css_scratchpad.set_var)'),
   value: z.string().optional().describe('CSS variable value or CSS text (for css_scratchpad)'),
   imageSrc: z.string().optional().describe('Image URL or data URL (for ghost_overlay.show)'),
   opacity: z.number().min(0).max(1).optional().default(0.4).describe('Overlay opacity (for ghost_overlay.show)'),
   steps: z.number().int().positive().max(100).optional().default(15).describe('Step count (for chaos_monkey)'),
   viewports: z.array(z.object({ width: z.number().int().positive(), height: z.number().int().positive() })).optional()
      .describe('Viewports to test (for responsive_audit)'),
   themes: z.array(z.enum([ 'light', 'dark' ])).optional().describe('Themes to test (for responsive_audit)'),
   targetApps: z.array(z.union([ z.string(), z.number() ])).optional()
      .describe('List of appIdentifiers to broadcast an action to (for multi_sync)'),
   batch: z.array(z.object({
      action: z.enum([ 'click', 'type', 'select_option', 'check', 'uncheck', 'wait_ms' ]),
      selector: z.string().optional(),
      value: z.string().optional(),
      ms: z.number().int().nonnegative().optional(),
   })).optional().describe('Ordered actions to execute in one call (for batch_actions or multi_sync)'),
   rawText: z.string().optional().describe('Optional raw cargo/vite output to parse (for parse_dev_errors)'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type DevLabOptions = z.infer<typeof DevLabSchema>;

function parseCompilerErrors(raw: string): Array<{
   tool: 'rustc' | 'ts' | 'vite';
   file?: string;
   line?: number;
   column?: number;
   code?: string;
   message: string;
}> {
   const results: Array<{
      tool: 'rustc' | 'ts' | 'vite';
      file?: string;
      line?: number;
      column?: number;
      code?: string;
      message: string;
   }> = [];

   const lines = raw.split(/\r?\n/);

   for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const rustErr = line.match(/^error(?:\[(E\d+)\])?:\s+(.+)$/);

      if (rustErr) {
         const nextLoc = (lines[i + 1] || '').match(/^\s*-->\s+([^:]+):(\d+):(\d+)/);

         results.push({
            tool: 'rustc',
            code: rustErr[1],
            message: rustErr[2],
            file: nextLoc?.[1],
            line: nextLoc ? Number(nextLoc[2]) : undefined,
            column: nextLoc ? Number(nextLoc[3]) : undefined,
         });
         continue;
      }

      const tsErr = line.match(/^([^\s(]+)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.+)$/);

      if (tsErr) {
         results.push({
            tool: 'ts',
            file: tsErr[1],
            line: Number(tsErr[2]),
            column: Number(tsErr[3]),
            code: tsErr[4],
            message: tsErr[5],
         });
         continue;
      }

      if (/\[vite\]\s+Internal server error|SyntaxError:|Pre-transform error/i.test(line)) {
         results.push({ tool: 'vite', message: line.trim() });
      }
   }

   return results;
}

export async function runDevLab(options: DevLabOptions): Promise<string> {
   const { mode, action = 'status', windowId, appIdentifier } = options;

   switch (mode) {
      case 'hud':
         return await executeInWebview(
            `if (!window.__MCP_HUD__) throw new Error('__MCP_HUD__ not available');
             if (${JSON.stringify(action)} === 'show') return window.__MCP_HUD__.show();
             if (${JSON.stringify(action)} === 'hide') return window.__MCP_HUD__.hide();
             return window.__MCP_HUD__.status();`,
            windowId,
            appIdentifier
         );

      case 'black_box':
         return await executeInWebview(
            `if (!window.__MCP_BLACK_BOX__) throw new Error('__MCP_BLACK_BOX__ not available');
             if (${JSON.stringify(action)} === 'dump') return window.__MCP_BLACK_BOX__.dump();
             if (${JSON.stringify(action)} === 'clear') return window.__MCP_BLACK_BOX__.clear();
             return window.__MCP_BLACK_BOX__.status();`,
            windowId,
            appIdentifier
         );

      case 'heatmap':
         return await executeInWebview(
            `if (!window.__MCP_HEATMAP__) throw new Error('__MCP_HEATMAP__ not available');
             if (${JSON.stringify(action)} === 'clear') return window.__MCP_HEATMAP__.clear();
             return window.__MCP_HEATMAP__.showOverflow();`,
            windowId,
            appIdentifier
         );

      case 'css_scratchpad':
         return await executeInWebview(
            `if (!window.__MCP_CSS_SCRATCHPAD__) throw new Error('__MCP_CSS_SCRATCHPAD__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'set_var') return window.__MCP_CSS_SCRATCHPAD__.setVar(${JSON.stringify(options.name ?? '')}, ${JSON.stringify(options.value ?? '')});
             if (act === 'inject_css') return window.__MCP_CSS_SCRATCHPAD__.injectCss(${JSON.stringify(options.value ?? '')});
             if (act === 'clear') return window.__MCP_CSS_SCRATCHPAD__.clear();
             return window.__MCP_CSS_SCRATCHPAD__.list();`,
            windowId,
            appIdentifier
         );

      case 'ghost_overlay':
         return await executeInWebview(
            `if (!window.__MCP_GHOST_OVERLAY__) throw new Error('__MCP_GHOST_OVERLAY__ not available');
             if (${JSON.stringify(action)} === 'clear') return window.__MCP_GHOST_OVERLAY__.clear();
             return window.__MCP_GHOST_OVERLAY__.show(${JSON.stringify(options.imageSrc ?? '')}, ${JSON.stringify(options.opacity ?? 0.4)});`,
            windowId,
            appIdentifier
         );

      case 'chaos_monkey':
         return await executeInWebview(
            `const steps = ${JSON.stringify(options.steps ?? 15)};
             const beforeErrors = (window.__MCP_CONSOLE_LOGS__ || []).filter((l) => l.level === 'error').length;
             const performed = [];
             const clickable = () => Array.from(document.querySelectorAll('button,a,[role="button"],input[type="checkbox"],input[type="radio"]'))
               .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.disabled; });
             for (let i = 0; i < steps; i++) {
               const els = clickable();
               if (els.length === 0) break;
               const el = els[Math.floor(Math.random() * els.length)];
               el.click();
               performed.push({ step: i + 1, tag: el.tagName.toLowerCase(), text: (el.textContent || '').trim().slice(0, 30) });
             }
             const afterErrors = (window.__MCP_CONSOLE_LOGS__ || []).filter((l) => l.level === 'error').length;
             const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
             return { stepsRun: performed.length, newErrors: afterErrors - beforeErrors, horizontalOverflow: overflow, performed };`,
            windowId,
            appIdentifier
         );

      case 'responsive_audit': {
         const vps = options.viewports ?? [
            { width: 375, height: 812 },
            { width: 768, height: 1024 },
            { width: 1280, height: 720 },
         ];

         const themes = options.themes ?? [ 'light', 'dark' ];

         const matrix: Array<{ width: number; height: number; theme: string; overflow: boolean; scrollWidth: number; clientWidth: number }> = [];

         for (const theme of themes) {
            await manageWindow({ action: 'set_theme', theme, windowId, logical: true, appIdentifier }).catch(() => { /* optional on mobile */ });
            for (const vp of vps) {
               await manageWindow({ action: 'resize', width: vp.width, height: vp.height, windowId, logical: true, appIdentifier });
               const raw = await executeInWebview(
                  'return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };',
                  windowId,
                  appIdentifier
               );

               const parsed = JSON.parse(raw) as { scrollWidth: number; clientWidth: number };

               matrix.push({
                  width: vp.width,
                  height: vp.height,
                  theme,
                  overflow: parsed.scrollWidth > parsed.clientWidth + 1,
                  scrollWidth: parsed.scrollWidth,
                  clientWidth: parsed.clientWidth,
               });
            }
         }
         return JSON.stringify({
            totalChecks: matrix.length,
            failures: matrix.filter((m) => { return m.overflow; }).length,
            matrix,
         });
      }

      case 'ipc_contract_check': {
         const raw = await executeInWebview(
            `if (!window.__TAURI_INTERNALS__) return { error: 'Tauri internals unavailable' };
             return { available: true };`,
            windowId,
            appIdentifier
         );

         const { ensureSessionAndConnect } = await import('./plugin-client.js');

         const client = await ensureSessionAndConnect(appIdentifier);

         const evRes = await client.sendCommand({
            command: 'invoke_tauri',
            args: { command: 'plugin:mcp-bridge|get_ipc_events', args: {} },
         });

         const events = (evRes.success && Array.isArray(evRes.data) ? evRes.data : []) as Array<{
            command: string; args?: Record<string, unknown>; error?: string | null;
         }>;

         const counts: Record<string, { calls: number; errors: number; argShapes: Set<string> }> = {};

         for (const ev of events) {
            if (!counts[ev.command]) {
               counts[ev.command] = { calls: 0, errors: 0, argShapes: new Set() };
            }
            counts[ev.command].calls += 1;
            if (ev.error) {
               counts[ev.command].errors += 1;
            }
            if (ev.args && typeof ev.args === 'object') {
               counts[ev.command].argShapes.add(Object.keys(ev.args).sort().join(','));
            }
         }
         const drift = Object.entries(counts)
            .map(([ command, info ]) => {
               return {
                  command,
                  calls: info.calls,
                  errors: info.errors,
                  distinctArgShapes: Array.from(info.argShapes),
                  hasShapeDrift: info.argShapes.size > 1,
               };
            });

         return JSON.stringify({ webview: JSON.parse(raw), commands: drift, totalEvents: events.length });
      }

      case 'walkthrough': {
         const raw = await executeInWebview(
            'return window.__MCP_RECORDER__ ? window.__MCP_RECORDER__.get() : { steps: [] };',
            windowId,
            appIdentifier
         );

         const parsed = JSON.parse(raw) as { steps?: Array<{ action: string; selector: string; text?: string; value?: string; timestamp: number }> };

         const steps = parsed.steps ?? [];

         const md = [
            '# Tauri Workflow Walkthrough',
            '',
            `Captured **${steps.length}** recorded step(s).`,
            '',
            ...steps.map((s, idx) => {
               const detail = s.action === 'click'
                  ? `Click \`${s.selector}\`${s.text ? ` ("${s.text}")` : ''}`
                  : `${s.action} \`${s.selector}\` → \`${s.value ?? ''}\``;

               return `${idx + 1}. ${detail}`;
            }),
         ].join('\n');

         return JSON.stringify({ stepCount: steps.length, markdown: md });
      }

      case 'batch_actions': {
         const batch = options.batch ?? [];

         const results: Array<{ index: number; action: string; ok: boolean; output: string }> = [];

         for (let i = 0; i < batch.length; i++) {
            const step = batch[i];

            try {
               if (step.action === 'wait_ms') {
                  await new Promise((r) => { setTimeout(r, step.ms ?? 250); });
                  results.push({ index: i, action: 'wait_ms', ok: true, output: `Waited ${step.ms ?? 250}ms` });
               } else if (step.action === 'type') {
                  const out = await keyboard({
                     action: 'type',
                     selectorOrKey: step.selector,
                     textOrModifiers: step.value ?? '',
                     windowId,
                     appIdentifier,
                  });

                  results.push({ index: i, action: 'type', ok: true, output: out });
               } else {
                  const out = await interact({
                     action: step.action,
                     selector: step.selector,
                     value: step.value,
                     windowId,
                     appIdentifier,
                  });

                  results.push({ index: i, action: step.action, ok: true, output: out });
               }
            } catch(e) {
               results.push({ index: i, action: step.action, ok: false, output: e instanceof Error ? e.message : String(e) });
            }
         }
         return JSON.stringify({ total: batch.length, succeeded: results.filter((r) => { return r.ok; }).length, results });
      }

      case 'multi_sync': {
         const targets = options.targetApps ?? [];

         const batch = options.batch ?? [];

         const perApp: Record<string, string> = {};

         for (const target of targets) {
            perApp[String(target)] = await runDevLab({
               mode: 'batch_actions',
               action: 'run',
               batch,
               windowId,
               appIdentifier: target,
               opacity: 0.4,
               steps: 15,
            });
         }
         return JSON.stringify({ appsTargeted: targets.length, results: perApp });
      }

      case 'parse_dev_errors': {
         const text = options.rawText ?? await appControl({ action: 'dev_logs', lines: 300 });

         const parsed = parseCompilerErrors(text);

         return JSON.stringify({ errorCount: parsed.length, errors: parsed });
      }
   }
}

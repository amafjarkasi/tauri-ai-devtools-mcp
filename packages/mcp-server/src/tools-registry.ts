/**
 * Single source of truth for all MCP tool definitions
 * This file defines all available tools and their metadata
 */

import { z } from 'zod';
import { listDevices, ListDevicesSchema } from './manager/mobile.js';
import {
   manageDriverSession,
   ManageDriverSessionSchema,
} from './driver/session-manager.js';
import { readLogs, ReadLogsSchema } from './monitor/logs.js';
import {
   executeIPCCommand,
   manageIPCMonitoring, getIPCEvents, emitTestEvent, getBackendState,
   manageWindow,
   ExecuteIPCCommandSchema,
   ManageIPCMonitoringSchema, GetIPCEventsSchema, EmitTestEventSchema,
   GetBackendStateSchema, ManageWindowSchema,
} from './driver/plugin-commands.js';
import {
   interact, screenshot, keyboard, waitFor,
   executeJavaScript, findElement, domSnapshot,
   InteractSchema, ScreenshotSchema, KeyboardSchema,
   WaitForSchema, ExecuteJavaScriptSchema,
   FindElementSchema, DomSnapshotSchema,
} from './driver/webview-interactions.js';
import {
   selectElement, getPointedElement,
   SelectElementSchema, GetPointedElementSchema,
} from './driver/element-picker.js';
import { appControl, AppControlSchema } from './driver/app-control.js';
import { networkMonitor, NetworkMonitorSchema } from './driver/network-monitor.js';
import { inspectStorage, InspectStorageSchema } from './driver/storage-inspector.js';
import { appDebugHook, AppDebugHookSchema } from './driver/debug-hooks.js';
import { nativeControl, NativeControlSchema } from './driver/native-controls.js';
import { captureDebugBundle, CaptureDebugBundleSchema } from './driver/debug-bundle.js';
import { advancedDebug, AdvancedDebugSchema } from './driver/advanced-debug.js';
import { runDevLab, DevLabSchema } from './driver/dev-lab.js';
import { runCompositeWorkflow, CompositeWorkflowSchema } from './driver/composite-workflows.js';
import { sessionRecorder, SessionRecorderSchema } from './driver/session-recorder.js';
import { devAccelerator, DevAcceleratorSchema } from './driver/dev-accelerator.js';
import { diagnosticsExtra, DiagnosticsExtraSchema } from './driver/diagnostics-extra.js';
import { DASHBOARD_UI_URI } from './resources-registry.js';
import { globalTaskManager } from './tasks-manager.js';
import { SETUP_INSTRUCTIONS } from './constants.js';

/**
 * Standard multi-app description for webview tools.
 */
const MULTI_APP_DESC = 'Targets the only connected app, or the default app if multiple are connected. ' +
   'Specify appIdentifier (port or bundle ID) to target a specific app.';

/**
 * Content types that tools can return.
 * Text content is the default, image content is used for screenshots.
 */
export interface TextContent {
   type: 'text';
   text: string;
}

export interface ImageContent {
   type: 'image';
   data: string; // Base64-encoded image data (without data URL prefix)
   mimeType: string; // e.g., 'image/png' or 'image/jpeg'
}

export type ToolContent = TextContent | ImageContent;

/**
 * Tool result can be a string (legacy, converted to TextContent) or structured content.
 */
export type ToolResult = string | ToolContent | ToolContent[];

export type ToolHandler = (args: unknown) => Promise<ToolResult>;

/**
 * Tool annotations that help the AI understand when and how to use tools.
 * These follow the MCP specification for ToolAnnotations.
 */
export interface ToolAnnotations {
   // Human-readable title for display
   title?: string;

   // If true, the tool does not modify its environment (default: false)
   readOnlyHint?: boolean;

   // If true, the tool may perform destructive updates (default: true)
   destructiveHint?: boolean;

   // If true, calling repeatedly with same args has no additional effect
   idempotentHint?: boolean;

   // If true, tool interacts with external systems (default: true)
   openWorldHint?: boolean;
}

export type ToolsetName = 'core' | 'network' | 'storage' | 'hooks' | 'native' | 'diagnostics' | 'tasks';

export interface ToolDefinition {
   name: string;
   description: string;
   category: string;
   toolset?: ToolsetName;
   schema: z.ZodSchema;
   outputSchema?: z.ZodSchema;
   _meta?: Record<string, unknown>;
   handler: ToolHandler;
   annotations?: ToolAnnotations;
}

/**
 * Tool categories for organization
 */
export const TOOL_CATEGORIES = {
   SETUP: 'Setup & Configuration',
   MOBILE_DEVELOPMENT: 'Mobile Development',
   UI_AUTOMATION: 'UI Automation & WebView Interaction',
   IPC_PLUGIN: 'IPC & Plugin Tools (via MCP Bridge)',
} as const;


/**
 * Complete registry of all available tools
 * This is the single source of truth for tool definitions
 */
export const TOOLS: ToolDefinition[] = [
   // Setup & Configuration Tools
   {
      name: 'get_setup_instructions',
      description:
         'Get instructions for setting up or updating the MCP Bridge plugin in a Tauri project. ' +
         'Call this tool when: (1) driver_session fails to connect, (2) you detect the plugin ' +
         'is not installed or outdated, or (3) the user asks about setup. ' +
         'Returns step-by-step guidance that you should follow to help the user configure their project. ' +
         'IMPORTANT: The instructions require you to examine the project first and ask for permission ' +
         'before making any changes.',
      category: TOOL_CATEGORIES.SETUP,
      schema: z.object({}),
      annotations: {
         title: 'Get Setup Instructions',
         readOnlyHint: true,
         destructiveHint: false,
         idempotentHint: true,
         openWorldHint: false,
      },
      handler: async () => {
         return SETUP_INSTRUCTIONS;
      },
   },
   // Mobile Development Tools
   {
      name: 'list_devices',
      description:
         '[Tauri Mobile Apps Only] List Android emulators/devices and iOS simulators. ' +
         'Use for Tauri mobile development (tauri android dev, tauri ios dev). ' +
         'Not needed for desktop-only Tauri apps or web projects.',
      category: TOOL_CATEGORIES.MOBILE_DEVELOPMENT,
      schema: ListDevicesSchema,
      annotations: {
         title: 'List Mobile Devices',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async () => {
         const devices = await listDevices();

         return `Android Devices:\n${devices.android.join('\n') || 'None'}\n\niOS Booted Simulators:\n${devices.ios.join('\n') || 'None'}`;
      },
   },
   // UI Automation Tools
   {
      name: 'driver_session',
      description:
         '[Tauri Apps Only] Start/stop automation session to connect to a RUNNING Tauri app. ' +
         'Supports multiple concurrent app connections - each app runs on a unique port. ' +
         'The most recently connected app becomes the "default" app used when no appIdentifier is specified. ' +
         'Use action "status" to check connection state: returns single app format when 1 app connected, ' +
         'or array format with "isDefault" indicator when multiple apps connected. ' +
         'Action "stop" without appIdentifier stops ALL sessions; with appIdentifier stops only that app. ' +
         'The identifier field (e.g., "com.example.myapp") uniquely identifies each app. ' +
         'REQUIRED before using other webview_* or ipc_* tools. ' +
         'Connects via WebSocket to the MCP Bridge plugin in the Tauri app. ' +
         'For browser automation, use Chrome DevTools MCP instead. ' +
         'For Electron apps, this tool will NOT work.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: ManageDriverSessionSchema,
      annotations: {
         title: 'Manage Tauri Session',
         readOnlyHint: false,
         destructiveHint: false,
         idempotentHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ManageDriverSessionSchema.parse(args);

         return await manageDriverSession(parsed.action, parsed.host, parsed.port, parsed.appIdentifier);
      },
   },
   {
      name: 'webview_find_element',
      description:
         '[Tauri Apps Only] Find elements in a running Tauri app\'s webview and return their geometry, text, ' +
         'accessible name, attributes, visibility, and optionally their computed styles. ' +
         'Supports CSS selectors (default), XPath expressions, and text content matching via the strategy parameter. ' +
         'The "text" strategy searches element text content (not just direct text nodes), prefers exact matches over ' +
         'substring matches, prefers innermost elements, and prefers interactive ancestors. ' +
         'Returns structured JSON with totalMatches, returned count, and array of matches each containing: ' +
         'nth index, ref ID, tag, trimmed text, accessible name, attributes, bounding rect, visibility, interactability, ' +
         'optional computed styles, and optional truncated outerHTML. ' +
         'Use this instead of webview_execute_js for querySelector, getBoundingClientRect, textContent, ' +
         'and getComputedStyle reads. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC + ' ' +
         'For browser pages or documentation sites, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: FindElementSchema,
      annotations: {
         title: 'Find Element in Tauri Webview',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = FindElementSchema.parse(args);

         return await findElement({
            selector: parsed.selector,
            strategy: parsed.strategy,
            nth: parsed.nth,
            limit: parsed.limit,
            properties: parsed.properties,
            visibleOnly: parsed.visibleOnly,
            includeHtml: parsed.includeHtml,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'read_logs',
      description:
         '[Tauri Apps Only] Read logs from various sources: "console" for webview JS logs, ' +
         '"android" for logcat, "ios" for simulator logs, "system" for desktop logs. ' +
         'Requires active driver_session for console logs. ' +
         'Use for debugging Tauri app issues at any level.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: ReadLogsSchema,
      annotations: {
         title: 'Read Logs',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ReadLogsSchema.parse(args);

         return await readLogs(parsed);
      },
   },
   // WebView Interaction Tools
   {
      name: 'webview_interact',
      description:
         '[Tauri Apps Only] Click, hover, right-click, scroll, swipe, focus, or perform gestures in a Tauri app webview. ' +
         'Supported actions: click, double-click, long-press, scroll, swipe, focus, hover, right-click. ' +
         'Supports CSS selectors (default), XPath, and text content matching via the strategy parameter. ' +
         'When using a text selector that matches multiple visible elements, you must provide the nth parameter ' +
         'to disambiguate, or the tool will throw an error listing the candidates. ' +
         'Requires active driver_session. ' +
         'For browser interaction, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: InteractSchema,
      annotations: {
         title: 'Interact with Tauri Webview',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = InteractSchema.parse(args);

         return await interact(parsed);
      },
   },
   {
      name: 'webview_screenshot',
      description:
         '[Tauri Apps Only] Screenshot a running Tauri app\'s webview. ' +
         'Requires active driver_session. Captures only visible viewport. ' +
         MULTI_APP_DESC + ' ' +
         'For browser screenshots, use Chrome DevTools MCP instead. ' +
         'For Electron apps, this will NOT work.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: ScreenshotSchema,
      annotations: {
         title: 'Screenshot Tauri Webview',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ScreenshotSchema.parse(args);

         const result = await screenshot({
            quality: parsed.quality,
            format: parsed.format,
            windowId: parsed.windowId,
            filePath: parsed.filePath,
            appIdentifier: parsed.appIdentifier,
            maxWidth: parsed.maxWidth,
            allowScreenCapture: parsed.allowScreenCapture,
         });

         // If saved to file, return text confirmation
         if ('filePath' in result) {
            return `Screenshot saved to: ${result.filePath}`;
         }

         // Return the content array directly for proper image handling
         return result.content;
      },
   },
   {
      name: 'webview_keyboard',
      description:
         '[Tauri Apps Only] Type text or send keyboard events in a Tauri app. ' +
         'The selector parameter (for "type" action) supports CSS selectors (default), ' +
         'XPath, and text content matching via the strategy parameter. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC + ' ' +
         'For browser keyboard input, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: KeyboardSchema,
      annotations: {
         title: 'Keyboard Input in Tauri',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = KeyboardSchema.parse(args);

         if (parsed.action === 'type') {
            return await keyboard({
               action: parsed.action,
               selectorOrKey: parsed.selector,
               strategy: parsed.strategy,
               nth: parsed.nth,
               textOrModifiers: parsed.text,
               windowId: parsed.windowId,
               appIdentifier: parsed.appIdentifier,
            });
         }
         return await keyboard({
            action: parsed.action,
            selectorOrKey: parsed.key,
            textOrModifiers: parsed.modifiers,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'webview_wait_for',
      description:
         '[Tauri Apps Only] Wait for elements, text, or IPC events in a Tauri app. ' +
         'When type is "selector", supports CSS (default), XPath, and text strategies via the strategy parameter. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC + ' ' +
         'For browser waits, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: WaitForSchema,
      annotations: {
         title: 'Wait for Condition in Tauri',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = WaitForSchema.parse(args);

         return await waitFor({
            type: parsed.type,
            value: parsed.value,
            strategy: parsed.strategy,
            timeout: parsed.timeout,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'webview_execute_js',
      description:
         '[Tauri Apps Only] Execute JavaScript in a Tauri app\'s webview context. ' +
         'Requires active driver_session. Has access to window.__TAURI_INTERNALS__ ' +
         '(and window.__TAURI__ only if the app sets withGlobalTauri). ' +
         'If you need a return value, it must be JSON-serializable. ' +
         'For functions that return values, use an IIFE: "(() => { return 5; })()" not "() => { return 5; }". ' +
         'Accepts an optional timeout parameter (milliseconds) for long-running scripts. ' +
         'Timeout errors will identify which layer timed out (transport, script self-race, or Rust eval). ' +
         MULTI_APP_DESC + ' ' +
         'For browser JS execution, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: ExecuteJavaScriptSchema,
      annotations: {
         title: 'Execute JS in Tauri Webview',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ExecuteJavaScriptSchema.parse(args);

         return await executeJavaScript({
            script: parsed.script,
            args: parsed.args,
            timeout: parsed.timeout,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'webview_dom_snapshot',
      description:
         '[Tauri Apps Only] Get a structured DOM snapshot of a Tauri app\'s webview. ' +
         'Supports different snapshot types for AI consumption. ' +
         'The "accessibility" type returns a YAML representation of the accessibility tree ' +
         'similar to Playwright\'s aria snapshots, including roles, names, states, and element refs. ' +
         'Use this for understanding UI semantics, finding interactive elements, or accessibility testing. ' +
         'The "structure" type returns a YAML representation of the DOM hierarchy ' +
         'with element tag names, IDs, CSS classes, and data-testid attributes (if present). ' +
         'Use this for understanding page layout, debugging CSS selectors, or locating elements by class/ID. ' +
         'Use the optional selector parameter to scope the snapshot to a subtree. ' +
         'The selector supports CSS (default), XPath, and text content matching via the strategy parameter. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC,
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: DomSnapshotSchema,
      annotations: {
         title: 'DOM Snapshot',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = DomSnapshotSchema.parse(args);

         return await domSnapshot({
            type: parsed.type,
            selector: parsed.selector,
            strategy: parsed.strategy,
            diff: parsed.diff,
            interactiveOnly: parsed.interactiveOnly,
            maxDepth: parsed.maxDepth,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   // Element Picker Tools
   {
      name: 'webview_select_element',
      description:
         '[Tauri Apps Only] Activates an element picker overlay in the Tauri app. ' +
         'The user visually selects an element by clicking it, and the tool returns ' +
         'rich element metadata (tag, id, classes, attributes, text, bounding rect, ' +
         'CSS selector, computed styles, parent chain) plus an annotated screenshot ' +
         'with the element highlighted. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC,
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: SelectElementSchema,
      annotations: {
         title: 'Select Element (Visual Picker)',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = SelectElementSchema.parse(args);

         return await selectElement({
            timeout: parsed.timeout,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'webview_get_pointed_element',
      description:
         '[Tauri Apps Only] Retrieves element metadata for an element the user previously ' +
         'pointed at via Alt+Shift+Click in the Tauri app. Returns the same rich metadata ' +
         'as webview_select_element (tag, id, classes, attributes, text, bounding rect, ' +
         'CSS selector, computed styles, parent chain) plus an annotated screenshot. ' +
         'The user must Alt+Shift+Click an element first before calling this tool. ' +
         'Requires active driver_session. ' +
         MULTI_APP_DESC,
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: GetPointedElementSchema,
      annotations: {
         title: 'Get Pointed Element',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = GetPointedElementSchema.parse(args);

         return await getPointedElement({
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   // IPC & Plugin Tools
   {
      name: 'ipc_execute_command',
      description:
         '[Tauri Apps Only] Execute Tauri IPC commands (invoke Rust backend functions). ' +
         'Requires active driver_session. This is Tauri-specific IPC, not browser APIs. ' +
         'Plugin commands (plugin:mcp-bridge|*) are routed through the bridge; all other commands ' +
         'are executed via the webview using window.__TAURI_INTERNALS__.invoke, which keeps ' +
         'the application\'s Tauri capability rules in force. ' +
         'For Electron IPC or browser APIs, use appropriate tools for those frameworks.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: ExecuteIPCCommandSchema,
      annotations: {
         title: 'Execute Tauri IPC Command',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ExecuteIPCCommandSchema.parse(args);

         return await executeIPCCommand({
            command: parsed.command,
            args: parsed.args,
            windowId: parsed.windowId,
            appIdentifier: parsed.appIdentifier,
         });
      },
   },
   {
      name: 'ipc_monitor',
      description:
         '[Tauri Apps Only] Monitor Tauri IPC calls between frontend and Rust backend. ' +
         'Requires active driver_session. Captures invoke() calls made through window.__TAURI__.core, ' +
         'which exists only when the app sets withGlobalTauri: true. ' +
         'Bridge-internal commands (plugin:mcp-bridge|*) are excluded from capture. ' +
         'This is Tauri-specific; for browser network monitoring, use Chrome DevTools MCP.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: ManageIPCMonitoringSchema,
      annotations: {
         title: 'Monitor Tauri IPC',
         readOnlyHint: false,
         destructiveHint: false,
         idempotentHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ManageIPCMonitoringSchema.parse(args);

         return await manageIPCMonitoring(parsed.action, parsed.appIdentifier, parsed.windowId);
      },
   },
   {
      name: 'ipc_get_captured',
      description:
         '[Tauri Apps Only] Get captured Tauri IPC traffic (requires ipc_monitor started). ' +
         'Shows captured commands (invoke calls) and events with arguments and responses. ' +
         'For browser network requests, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: GetIPCEventsSchema,
      annotations: {
         title: 'Get Captured IPC Traffic',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = GetIPCEventsSchema.parse(args);

         return await getIPCEvents(parsed.filter, parsed.appIdentifier);
      },
   },
   {
      name: 'ipc_emit_event',
      description:
         '[Tauri Apps Only] Emit a Tauri event to test event handlers. ' +
         'Requires active driver_session. Events are Tauri-specific (not DOM events). ' +
         'For browser DOM events, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: EmitTestEventSchema,
      annotations: {
         title: 'Emit Tauri Event',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = EmitTestEventSchema.parse(args);

         return await emitTestEvent(parsed.eventName, parsed.payload, parsed.appIdentifier);
      },
   },
   {
      name: 'ipc_get_backend_state',
      description:
         '[Tauri Apps Only] Get Tauri backend state: app metadata, Tauri version, environment. ' +
         'Requires active driver_session. ' +
         'Use to verify you\'re connected to a Tauri app and get app info.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: GetBackendStateSchema,
      annotations: {
         title: 'Get Tauri Backend State',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = GetBackendStateSchema.parse(args);

         return await getBackendState({ appIdentifier: parsed.appIdentifier });
      },
   },
   // Window Management Tools
   {
      name: 'manage_window',
      description:
         '[Tauri Apps Only] Manage Tauri windows. Actions: ' +
         '"list" - List all windows with labels, titles, URLs, and state. ' +
         '"info" - Get detailed info for a window (size, position, title, focus, visibility). ' +
         '"resize" - Resize a window (requires width/height, uses logical pixels by default). ' +
         '"focus" - Focus a window (bring to front). ' +
         '"minimize" - Minimize a window. ' +
         '"maximize" - Maximize a window. ' +
         'Desktop-only actions (focus, minimize, maximize) require tauri-plugin-mcp-bridge 0.13.0+ ' +
         'and return a version error on older plugins. ' +
         'Requires active driver_session. ' +
         'For browser windows, use Chrome DevTools MCP instead.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      schema: ManageWindowSchema,
      annotations: {
         title: 'Manage Tauri Window',
         readOnlyHint: false,
         destructiveHint: false,
         idempotentHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = ManageWindowSchema.parse(args);

         return await manageWindow(parsed);
      },
   },
   // Lifecycle, Network, Storage, Hooks, Native Mocks & Diagnostics
   {
      name: 'app_control',
      description:
         '[Tauri Apps Only] Control Tauri app lifecycle, navigation, and native DevTools. ' +
         'Actions: navigate (url), back, forward, reload, hard_reload, clear_browsing_data, ' +
         'devtools_open, devtools_close, devtools_status, restart, exit, ' +
         'launch_dev (cwd/command), stop_dev, dev_status, dev_logs.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      schema: AppControlSchema,
      annotations: {
         title: 'Control Tauri App & DevTools',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = AppControlSchema.parse(args);

         return await appControl(parsed);
      },
   },
   {
      name: 'network_monitor',
      description:
         '[Tauri Apps Only] Capture and inspect webview fetch(), XMLHttpRequest, and WebSocket traffic. ' +
         'Actions: start, stop, get_captured (supports filter, errorsOnly, limit), clear. ' +
         'Requires active driver_session.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'network',
      schema: NetworkMonitorSchema,
      outputSchema: z.object({
         enabled: z.boolean().optional(),
         total: z.number().optional(),
         cleared: z.number().optional(),
         events: z.array(z.record(z.unknown())).optional(),
      }).passthrough(),
      annotations: {
         title: 'Monitor Tauri Webview Network',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = NetworkMonitorSchema.parse(args);

         return await networkMonitor(parsed);
      },
   },
   {
      name: 'inspect_storage',
      description:
         '[Tauri Apps Only] Inspect or modify webview localStorage, sessionStorage, and cookies ' +
         '(actions: list, get, set, remove, clear), or inspect Tauri app_paths and runtime_config. ' +
         'Requires active driver_session.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      toolset: 'storage',
      schema: InspectStorageSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Inspect Tauri Storage & Config',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = InspectStorageSchema.parse(args);

         return await inspectStorage(parsed);
      },
   },
   {
      name: 'app_debug_hook',
      description:
         '[Tauri Apps Only] Discover and invoke custom app debug hooks registered on the frontend ' +
         '(window.__MCP_BRIDGE__.register) or Rust backend (Builder::register_debug_hook). ' +
         'Actions: list, call. Layers: all, js, rust.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      toolset: 'hooks',
      schema: AppDebugHookSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Invoke App Debug Hooks',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = AppDebugHookSchema.parse(args);

         return await appDebugHook(parsed);
      },
   },
   {
      name: 'native_mock_and_trigger',
      description:
         '[Tauri Apps Only] Mock native OS dialogs (open, save, ask, confirm, message), ' +
         'trigger synthetic deep links / menu / tray events, and read/write the system clipboard.',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      toolset: 'native',
      schema: NativeControlSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Native Dialog Mocks & Triggers',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = NativeControlSchema.parse(args);

         return await nativeControl(parsed);
      },
   },
   {
      name: 'capture_debug_bundle',
      description:
         '[Tauri Apps Only] Capture a one-shot diagnostic bundle in a single tool call: ' +
         'backend state, IPC latency stats, performance metrics, failed network requests, ' +
         'recent JS console logs, recent Rust backend logs, interactive accessibility snapshot, and screenshot.',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      _meta: { ui: { resourceUri: DASHBOARD_UI_URI } },
      schema: CaptureDebugBundleSchema,
      annotations: {
         title: 'Capture Debug Bundle',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = CaptureDebugBundleSchema.parse(args);

         return await captureDebugBundle(parsed);
      },
   },
   {
      name: 'manage_tasks',
      description:
         'Manage durable async MCP tasks (io.modelcontextprotocol/tasks): list, get, cancel, or launch ' +
         'a background debug_bundle capture task.',
      category: TOOL_CATEGORIES.SETUP,
      toolset: 'tasks',
      schema: z.object({
         action: z.enum([ 'list', 'get', 'cancel', 'start_debug_bundle' ]),
         taskId: z.string().optional().describe('Task ID (for get/cancel)'),
         windowId: z.string().optional().describe('Window label (for start_debug_bundle)'),
         appIdentifier: z.union([ z.string(), z.number() ]).optional(),
      }),
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Manage Async MCP Tasks',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = z.object({
            action: z.enum([ 'list', 'get', 'cancel', 'start_debug_bundle' ]),
            taskId: z.string().optional(),
            windowId: z.string().optional(),
            appIdentifier: z.union([ z.string(), z.number() ]).optional(),
         }).parse(args);

         if (parsed.action === 'list') {
            return JSON.stringify({ tasks: globalTaskManager.listTasks().map((t) => { return globalTaskManager.toProtocolTask(t); }) });
         }
         if (parsed.action === 'get') {
            const task = parsed.taskId ? globalTaskManager.getTask(parsed.taskId) : undefined;

            if (!task) {
               throw new Error(`Task not found: ${parsed.taskId}`);
            }
            return JSON.stringify({ ...globalTaskManager.toProtocolTask(task), hasResult: task.result !== undefined, error: task.error });
         }
         if (parsed.action === 'cancel') {
            const task = parsed.taskId ? globalTaskManager.cancelTask(parsed.taskId) : undefined;

            if (!task) {
               throw new Error(`Task not found: ${parsed.taskId}`);
            }
            return JSON.stringify(globalTaskManager.toProtocolTask(task));
         }
         const created = globalTaskManager.createTask(
            'capture_debug_bundle',
            async () => {
               return captureDebugBundle({
                  includeScreenshot: true,
                  includeSnapshot: true,
                  logLines: 30,
                  windowId: parsed.windowId,
                  appIdentifier: parsed.appIdentifier,
               });
            }
         );

         return JSON.stringify(globalTaskManager.toProtocolTask(created));
      },
   },
   {
      name: 'search_tools',
      description:
         'Progressive tool discovery: search available Tauri MCP tools by keyword or toolset ' +
         '(core, network, storage, hooks, native, diagnostics, tasks). ' +
         'In --slim mode, pass enableToolset to dynamically activate a toolset.',
      category: TOOL_CATEGORIES.SETUP,
      toolset: 'core',
      schema: z.object({
         query: z.string().optional().describe('Keyword to search tool names and descriptions'),
         toolset: z.enum([ 'core', 'network', 'storage', 'hooks', 'native', 'diagnostics', 'tasks' ]).optional(),
         enableToolset: z.enum([ 'core', 'network', 'storage', 'hooks', 'native', 'diagnostics', 'tasks' ]).optional()
            .describe('In --slim mode, dynamically activate this toolset and emit notifications/tools/list_changed.'),
      }),
      outputSchema: z.object({
         totalAvailable: z.number(),
         matches: z.array(z.object({
            name: z.string(),
            toolset: z.string(),
            description: z.string(),
         })),
      }),
      annotations: {
         title: 'Search Tauri MCP Tools',
         readOnlyHint: true,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = z.object({
            query: z.string().optional(),
            toolset: z.string().optional(),
         }).parse(args);

         const q = (parsed.query || '').toLowerCase();

         const matches = TOOLS.filter((t) => {
            const ts = t.toolset ?? 'core';

            if (parsed.toolset && ts !== parsed.toolset) {
               return false;
            }
            if (!q) {
               return true;
            }
            return t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
         }).map((t) => {
            return { name: t.name, toolset: t.toolset ?? 'core', description: t.description.slice(0, 140) };
         });

         return JSON.stringify({ totalAvailable: TOOLS.length, matches });
      },
   },
   {
      name: 'advanced_debug',
      description:
         '[Tauri Apps Only] Advanced runtime and agentic debugging tool covering: ' +
         'trace (W3C traceparent injection), comments (shared human/agent context notes), ' +
         'recorder (record + export_cli / export_vitest), network_mock (fetch stubbing & delay), ' +
         'clock (freeze/tick/restore Date.now), state_snapshot (time-travel save/restore storage), ' +
         'native_a11y (OS UIA / macOS System Events tree), and heal_selector (suggest live replacement selectors).',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      schema: AdvancedDebugSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Advanced Runtime & Agentic Debugging',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = AdvancedDebugSchema.parse(args);

         return await advancedDebug(parsed);
      },
   },
   {
      name: 'dev_lab',
      description:
         '[Tauri Apps Only] Creative & composite developer lab tool. Modes: ' +
         'hud (show/hide/status in-app overlay), black_box (crash flight recorder), ' +
         'heatmap (overflow highlight), chaos_monkey (randomized fuzz clicks), ' +
         'responsive_audit (viewport x theme overflow matrix), ipc_contract_check (arg shape drift), ' +
         'css_scratchpad (live CSS vars/rules), ghost_overlay (reference image overlay), ' +
         'multi_sync (broadcast batch across apps), walkthrough (Markdown PR steps), ' +
         'batch_actions (multi-step macro in 1 call), parse_dev_errors (structured rustc/ts/vite errors).',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      schema: DevLabSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Tauri Dev Lab & Composite Workflows',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = DevLabSchema.parse(args);

         return await runDevLab(parsed);
      },
   },
   {
      name: 'composite_workflow',
      description:
         '[Tauri Apps Only] Single-call composite workflows replacing 5-10 tool round-trips: ' +
         'act_and_verify (trace + action + wait + diff + errors + optional screenshot), ' +
         'repro_and_diagnose (restore snapshot + mock network/clock + replay + black box), ' +
         'responsive_audit (viewport x theme overflow matrix), ' +
         'edit_reload_verify (reload + compiler/JS/Rust errors + smoke check), ' +
         'leak_check (baseline -> N iterations -> DOM/heap delta), ' +
         'ship_readiness_check (GO/NO-GO scored audit of config, IPC, network, JS/Rust errors, overflow).',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      schema: CompositeWorkflowSchema,
      annotations: {
         title: 'Run Composite Debug Workflow',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = CompositeWorkflowSchema.parse(args);

         return await runCompositeWorkflow(parsed);
      },
   },
   {
      name: 'session_recorder',
      description:
         '[Tauri Apps Only] 3-layer session recording stack: ' +
         'keyframes (AI storyboard: capture/list/clear/storyboard_html), ' +
         'dom_replay (rrweb-style mutation + click/input/scroll/error stream: start/stop/get/search/clear/export_json), ' +
         'video (.webm MediaRecorder clip: start/stop/status/save_webm/check_ffmpeg).',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      schema: SessionRecorderSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Record Session (Keyframes, DOM Replay, Video)',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = SessionRecorderSchema.parse(args);

         return await sessionRecorder(parsed);
      },
   },
   {
      name: 'dev_accelerator',
      description:
         '[Tauri Apps Only] High-impact AI development accelerators: ' +
         'screenshot_save_baseline / screenshot_diff (visual regression), ' +
         'file_upload (<input type="file"> from local path), ' +
         'drag_drop_files (synthetic tauri://drag-drop event), ' +
         'dedup_logs (token-smart xN log deduplication), ' +
         'seed_store (write JSON fixture to appConfigDir/appDataDir), ' +
         'export_flight_trace (combined DOM replay + black box + network + logs JSON), ' +
         'pr_proof_packet (ready-to-paste Markdown PR proof summary).',
      category: TOOL_CATEGORIES.UI_AUTOMATION,
      toolset: 'diagnostics',
      schema: DevAcceleratorSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'AI Dev Accelerators',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = DevAcceleratorSchema.parse(args);

         return await devAccelerator(parsed);
      },
   },
   {
      name: 'diagnostics_extra',
      description:
         '[Tauri Apps Only] Extra diagnostics, Tauri v2 doctor & contract utilities: ' +
         'tauri_doctor (env/engine/deprecated-plugin check), hanging_ipc (in-flight stalled invoke tracker), ' +
         'channel_stats (Channel<T> stream inspector), updater_check (pubkey/HTTPS feed audit), ' +
         'classify_network_errors (CORS/CSP/asset-scope diagnosis), sql_audit (migrations list), ' +
         'validate_capabilities (src-tauri/capabilities + tauri.conf.json ACL/CSP/stronghold audit), ' +
         'resolve_stack_trace (parse JS stack frames & .map sources), ' +
         'har_export / har_replay (HAR 1.2 network export & mock replay), ' +
         'telemetry (Rust watchdog PID/uptime/stalls + webview perf), ' +
         'record_sidecar_log (unify sidecar stdout/stderr in RustLogBuffer), ' +
         'pixel_diff_png (compare baseline vs current PNG).',
      category: TOOL_CATEGORIES.IPC_PLUGIN,
      toolset: 'diagnostics',
      schema: DiagnosticsExtraSchema,
      outputSchema: z.record(z.unknown()),
      annotations: {
         title: 'Extra Diagnostics, HAR & ACL Audit',
         readOnlyHint: false,
         destructiveHint: false,
         openWorldHint: false,
      },
      handler: async (args) => {
         const parsed = DiagnosticsExtraSchema.parse(args);

         return await diagnosticsExtra(parsed);
      },
   },
];

/**
 * Get all tool names for type checking
 */
export type ToolName = typeof TOOLS[number]['name'];

/**
 * Get tools grouped by category
 */
export function getToolsByCategory(): Record<string, ToolDefinition[]> {
   const grouped: Record<string, ToolDefinition[]> = {};

   for (const tool of TOOLS) {
      if (!grouped[tool.category]) {
         grouped[tool.category] = [];
      }
      grouped[tool.category].push(tool);
   }

   return grouped;
}

/**
 * Get total tool count
 */
export function getToolCount(): number {
   return TOOLS.length;
}

/**
 * Create a Map for fast tool lookup by name
 */
export const TOOL_MAP = new Map(TOOLS.map((tool) => { return [ tool.name, tool ]; }));

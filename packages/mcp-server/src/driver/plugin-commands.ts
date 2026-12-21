import { z } from 'zod';
import { ensureSessionAndConnect, getExistingPluginClient } from './plugin-client.js';
import { executeInWebview } from './webview-executor.js';

const BRIDGE_COMMAND_PREFIX = 'plugin:mcp-bridge|';
const READ_CACHE_TTL_MS = 3000;
const listWindowsCache = new Map<string, { value: string; expiresAt: number }>();

export function invalidateReadCaches(): void {
   listWindowsCache.clear();
}

const INVOKE_ARGS_ERROR = 'args must be a JSON object such as {"name": "World"}, or an array of byte values';

// Tauri reads an object as named command arguments and an array as a raw byte payload.
const InvokeArgsSchema = z.union([ z.record(z.unknown()), z.array(z.number()) ], {
   errorMap: () => { return { message: INVOKE_ARGS_ERROR }; },
});

/**
 * Language models often serialize an object argument to a JSON string. Tauri reads a
 * string payload as a command call with no arguments, so parse the string first.
 */
function parseJSONString(value: unknown): unknown {
   if (typeof value !== 'string') {
      return value;
   }

   try {
      return JSON.parse(value);
   } catch{
      return value;
   }
}

export const ExecuteIPCCommandSchema = z.object({
   command: z.string(),
   args: z.preprocess(parseJSONString, InvokeArgsSchema.optional())
      .describe('Command arguments as an object, for example {"name": "World"}'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main") for app commands'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

async function invokeBridgeCommand(command: string, args: unknown, appIdentifier?: string | number): Promise<string> {
   const client = await ensureSessionAndConnect(appIdentifier);

   // Send IPC command via WebSocket to the mcp-bridge plugin
   const response = await client.sendCommand({
      command: 'invoke_tauri',
      args: { command, args },
   });

   if (!response.success) {
      return JSON.stringify({ success: false, error: response.error || 'Unknown error' });
   }

   return JSON.stringify({ success: true, result: response.data });
}

async function invokeAppCommand(
   command: string,
   args: unknown,
   windowId?: string,
   appIdentifier?: string | number
): Promise<string> {
   const script = `
      return (async () => {
         const internals = window.__TAURI_INTERNALS__;

         if (!internals || typeof internals.invoke !== 'function') {
            throw new Error('Tauri IPC is not available in this webview');
         }
         return await internals.invoke(${JSON.stringify(command)}, ${JSON.stringify(args ?? {})});
      })();
   `;

   const result = await executeInWebview(script, windowId, appIdentifier);

   const safeParse = (str: string): unknown => {
      try {
         return JSON.parse(str);
      } catch{
         return str;
      }
   };

   return JSON.stringify({ success: true, result: safeParse(result) });
}

export async function executeIPCCommand(options: {
   command: string;
   args?: unknown;
   windowId?: string;
   appIdentifier?: string | number;
}): Promise<string> {
   const { command, args = {}, windowId, appIdentifier } = options;

   try {
      if (command.startsWith(BRIDGE_COMMAND_PREFIX)) {
         return await invokeBridgeCommand(command, args, appIdentifier);
      }

      return await invokeAppCommand(command, args, windowId, appIdentifier);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      return JSON.stringify({ success: false, error: message });
   }
}

// Combined schema for managing IPC monitoring
export const ManageIPCMonitoringSchema = z.object({
   action: z.enum([ 'start', 'stop', 'clear', 'stats' ]).describe('Action to perform: start, stop, clear events, or get latency/error stats'),
   windowId: z.string().optional().describe('Window label to hook for JS-side interception (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

// Keep individual schemas for backward compatibility if needed
export const StartIPCMonitoringSchema = z.object({});
export const StopIPCMonitoringSchema = z.object({});

export async function manageIPCMonitoring(
   action: 'start' | 'stop' | 'clear' | 'stats',
   appIdentifier?: string | number,
   windowId?: string
): Promise<string> {
   if (action === 'start') {
      return startIPCMonitoring(appIdentifier, windowId);
   }
   if (action === 'stop') {
      return stopIPCMonitoring(appIdentifier, windowId);
   }
   const client = await ensureSessionAndConnect(appIdentifier);

   const response = await client.sendCommand({
      command: action === 'clear' ? 'clear_ipc_events' : 'get_ipc_stats',
   });

   if (!response.success) {
      throw new Error(response.error || 'Unknown error');
   }
   return JSON.stringify(response.data);
}

/**
 * Pull the bridge's interception status out of an `execute_js` response.
 *
 * `window.__MCP_START_IPC_MONITOR__()` returns `active:global` or an
 * `unavailable:*` reason. An older plugin returns nothing.
 */
function extractInterceptionStatus(response: { success?: boolean; data?: unknown }): string | null {
   if (!response || response.success !== true) {
      return null;
   }

   const { data } = response;

   return typeof data === 'string' && data.length > 0 ? data : null;
}

export async function startIPCMonitoring(appIdentifier?: string | number, windowId?: string): Promise<string> {
   try {
      // Start the Rust-side monitor state
      const result = await executeIPCCommand({ command: 'plugin:mcp-bridge|start_ipc_monitor', appIdentifier });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      // Start the JS-side IPC interception
      const client = await ensureSessionAndConnect(appIdentifier);

      const jsResponse = await client.sendCommand({
         command: 'execute_js',
         args: {
            script:
               'window.__MCP_START_IPC_MONITOR__ '
               + '? String(window.__MCP_START_IPC_MONITOR__()) '
               + ': "unavailable:bridge-not-injected";',
            windowLabel: windowId ?? 'main',
         },
      }, 5000);

      if (!jsResponse.success) {
         // Log but don't fail - Rust-side monitoring is still active
         console.error('Failed to start JS-side IPC interception:', jsResponse.error);
      }

      // Without a warning, ipc_get_captured returns an empty list and gives no reason.
      const interception = extractInterceptionStatus(jsResponse);

      if (interception && interception.startsWith('unavailable')) {
         return JSON.stringify({
            status: parsed.result,
            interception,
            warning:
               'IPC interception is not active, so ipc_get_captured stays empty. '
               + 'This app does not expose window.__TAURI__. Set "withGlobalTauri": true in '
               + 'tauri.conf.json and call window.__TAURI__.core.invoke() to capture calls.',
         });
      }

      return JSON.stringify(parsed.result);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to start IPC monitoring: ${message}`);
   }
}

export async function stopIPCMonitoring(appIdentifier?: string | number, windowId?: string): Promise<string> {
   try {
      // Stop the JS-side IPC interception first
      const client = await ensureSessionAndConnect(appIdentifier);

      const jsResponse = await client.sendCommand({
         command: 'execute_js',
         args: {
            script: 'window.__MCP_STOP_IPC_MONITOR__ && window.__MCP_STOP_IPC_MONITOR__(); true;',
            windowLabel: windowId ?? 'main',
         },
      }, 5000);

      if (!jsResponse.success) {
         // Log but don't fail - continue to stop Rust-side monitoring
         console.error('Failed to stop JS-side IPC interception:', jsResponse.error);
      }

      // Stop the Rust-side monitor state
      const result = await executeIPCCommand({ command: 'plugin:mcp-bridge|stop_ipc_monitor', appIdentifier });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      return JSON.stringify(parsed.result);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to stop IPC monitoring: ${message}`);
   }
}

export const GetIPCEventsSchema = z.object({
   filter: z.string().optional().describe('Filter events by command name'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export async function getIPCEvents(filter?: string, appIdentifier?: string | number): Promise<string> {
   try {
      const result = await executeIPCCommand({ command: 'plugin:mcp-bridge|get_ipc_events', appIdentifier });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      let events = parsed.result;

      if (filter && Array.isArray(events)) {
         events = events.filter((e: unknown) => {
            const event = e as { command?: string };

            return event.command && event.command.includes(filter);
         });
      }

      return JSON.stringify(events);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to get IPC events: ${message}`);
   }
}

export const EmitTestEventSchema = z.object({
   eventName: z.string(),
   payload: z.unknown(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export async function emitTestEvent(eventName: string, payload: unknown, appIdentifier?: string | number): Promise<string> {
   try {
      const result = await executeIPCCommand({
         command: 'plugin:mcp-bridge|emit_event',
         args: {
            eventName,
            payload,
         },
         appIdentifier,
      });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      return JSON.stringify(parsed.result);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to emit event: ${message}`);
   }
}

export const GetWindowInfoSchema = z.object({
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export async function getWindowInfo(appIdentifier?: string | number): Promise<string> {
   try {
      const result = await executeIPCCommand({ command: 'plugin:mcp-bridge|get_window_info', appIdentifier });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      return JSON.stringify(parsed.result);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to get window info: ${message}`);
   }
}

export const GetBackendStateSchema = z.object({
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

/**
 * Get backend state from the connected Tauri app.
 *
 * This function can work in two modes:
 * 1. Normal mode: Requires an active session (for MCP tool calls)
 * 2. Setup mode: Uses existing connected client (for session setup)
 *
 * @param useExistingClient If true, uses the existing connected client without
 *        session validation. Used during session setup before currentSession is set.
 */
export async function getBackendState(options: {
   useExistingClient?: boolean;
   appIdentifier?: string | number;
} = {}): Promise<string> {
   try {
      const { useExistingClient = false, appIdentifier } = options;

      if (useExistingClient) {
         // During session setup, use the already-connected client directly
         const client = getExistingPluginClient();

         if (!client || !client.isConnected()) {
            throw new Error('No connected client available');
         }

         const response = await client.sendCommand({
            command: 'invoke_tauri',
            args: { command: 'plugin:mcp-bridge|get_backend_state', args: {} },
         });

         if (!response.success) {
            throw new Error(response.error || 'Unknown error');
         }

         return JSON.stringify(response.data);
      }

      // Normal mode: use executeIPCCommand which validates session
      const result = await executeIPCCommand({ command: 'plugin:mcp-bridge|get_backend_state', appIdentifier });

      const parsed = JSON.parse(result);

      if (!parsed.success) {
         throw new Error(parsed.error || 'Unknown error');
      }

      return JSON.stringify(parsed.result);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to get backend state: ${message}`);
   }
}

// ============================================================================
// Window Management
// ============================================================================

export const ListWindowsSchema = z.object({});

/**
 * Lists all open webview windows in the Tauri application.
 */
export async function listWindows(appIdentifier?: string | number): Promise<string> {
   const cacheKey = String(appIdentifier ?? 'default');

   const cached = listWindowsCache.get(cacheKey);

   if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
   }

   try {
      const client = await ensureSessionAndConnect(appIdentifier);

      const response = await client.sendCommand({
         command: 'list_windows',
      });

      if (!response.success) {
         throw new Error(response.error || 'Unknown error');
      }

      const windows = response.data as unknown[];

      const value = JSON.stringify({
         windows,
         defaultWindow: 'main',
         totalCount: windows.length,
      });

      listWindowsCache.set(cacheKey, { value, expiresAt: Date.now() + READ_CACHE_TTL_MS });
      return value;
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to list windows: ${message}`);
   }
}

export const ResizeWindowSchema = z.object({
   width: z.number().int().positive().describe('Width in pixels'),
   height: z.number().int().positive().describe('Height in pixels'),
   windowId: z.string().optional().describe('Window label to resize (defaults to "main")'),
   logical: z.boolean().optional().default(true)
      .describe('Use logical pixels (true, default) or physical pixels (false)'),
});

/**
 * Resizes a window to the specified dimensions.
 *
 * @param options - Resize options including width, height, and optional windowId
 * @returns JSON string with the result of the resize operation
 */
export async function resizeWindow(options: {
   width: number;
   height: number;
   windowId?: string;
   logical?: boolean;
   appIdentifier?: string | number;
}): Promise<string> {
   try {
      const client = await ensureSessionAndConnect(options.appIdentifier);

      const response = await client.sendCommand({
         command: 'resize_window',
         args: {
            width: options.width,
            height: options.height,
            windowId: options.windowId,
            logical: options.logical ?? true,
         },
      });

      if (!response.success) {
         throw new Error(response.error || 'Unknown error');
      }

      return JSON.stringify(response.data);
   } catch(error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      throw new Error(`Failed to resize window: ${message}`);
   }
}

export const ManageWindowSchema = z.object({
   action: z.enum([
      'list', 'info', 'resize', 'focus', 'minimize', 'unminimize',
      'maximize', 'unmaximize', 'show', 'hide', 'close',
      'fullscreen', 'exit_fullscreen', 'always_on_top', 'not_always_on_top',
      'move', 'set_theme', 'set_zoom', 'create', 'monitors',
   ]).describe(
      'Window action: list, info, resize, focus, minimize, unminimize, maximize, unmaximize, ' +
      'show, hide, close, fullscreen, exit_fullscreen, always_on_top, not_always_on_top, ' +
      'move (x,y), set_theme (theme), set_zoom (scale), create (windowId,url,title,width,height), or monitors.'
   ),
   windowId: z.string().optional().describe(
      'Window label to target (defaults to "main"). Required for "info" and "create".'
   ),
   width: z.number().int().positive().optional()
      .describe('Width in pixels (required for "resize", optional for "create")'),
   height: z.number().int().positive().optional()
      .describe('Height in pixels (required for "resize", optional for "create")'),
   x: z.number().optional().describe('X position in pixels (required for "move")'),
   y: z.number().optional().describe('Y position in pixels (required for "move")'),
   logical: z.boolean().optional().default(true)
      .describe('Use logical pixels (true, default) or physical pixels (false). For "resize" and "move"'),
   theme: z.enum([ 'light', 'dark', 'system' ]).optional().describe('Window theme (for "set_theme")'),
   scale: z.number().positive().optional().describe('Zoom scale factor e.g. 1.0, 1.25 (for "set_zoom")'),
   url: z.string().optional().describe('URL or app path (for "create")'),
   title: z.string().optional().describe('Window title (for "create")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app ' +
      'or the default app if multiple are connected.'
   ),
});

export type ManageWindowOptions = z.infer<typeof ManageWindowSchema>;

/**
 * Unified window management function.
 */
export async function manageWindow(options: ManageWindowOptions): Promise<string> {
   const { action, windowId, width, height, x, y, logical, theme, scale, url, title, appIdentifier } = options;

   switch (action) {
      case 'list': {
         return listWindows(appIdentifier);
      }

      case 'monitors': {
         const client = await ensureSessionAndConnect(appIdentifier);

         const response = await client.sendCommand({ command: 'list_monitors' });

         if (!response.success) {
            throw new Error(response.error || 'Unknown error');
         }
         return JSON.stringify(response.data);
      }

      case 'info': {
         try {
            const client = await ensureSessionAndConnect(appIdentifier);

            const response = await client.sendCommand({
               command: 'get_window_info',
               args: { windowId },
            });

            if (!response.success) {
               throw new Error(response.error || 'Unknown error');
            }

            return JSON.stringify(response.data);
         } catch(error: unknown) {
            const message = error instanceof Error ? error.message : String(error);

            throw new Error(`Failed to get window info: ${message}`);
         }
      }

      case 'resize': {
         if (width === undefined || height === undefined) {
            throw new Error('width and height are required for resize action');
         }

         return resizeWindow({ width, height, windowId, logical, appIdentifier });
      }

      default: {
         invalidateReadCaches();
         try {
            const client = await ensureSessionAndConnect(appIdentifier);

            const response = await client.sendCommand({
               command: 'set_window_state',
               args: {
                  action,
                  windowId: windowId ?? (action === 'create' ? undefined : 'main'),
                  x,
                  y,
                  logical,
                  theme,
                  scale,
                  url,
                  title,
                  width,
                  height,
               },
            });

            if (!response.success) {
               if (response.error && response.error.includes('Unknown command')) {
                  throw new Error(
                     `manage_window action "${action}" needs tauri-plugin-mcp-bridge 0.13.0 or newer. ` +
                     'The connected app is running an older plugin. Update the plugin in Cargo.toml and rebuild the app.'
                  );
               }
               throw new Error(response.error || 'Unknown error');
            }

            return JSON.stringify(response.data);
         } catch(error: unknown) {
            const message = error instanceof Error ? error.message : String(error);

            throw new Error(`Failed to ${action} window: ${message}`);
         }
      }
   }
}

import { z } from 'zod';
import { executeInWebview } from './webview-executor.js';

export const NetworkMonitorSchema = z.object({
   action: z.enum([ 'start', 'stop', 'get_captured', 'clear' ])
      .describe('Action: start, stop, get_captured, or clear captured fetch/XHR/WebSocket events.'),
   filter: z.string().optional().describe('Substring filter matching URL or HTTP method (for get_captured)'),
   errorsOnly: z.boolean().optional().default(false).describe('Return only failed/non-2xx requests (for get_captured)'),
   limit: z.number().int().positive().optional().default(50).describe('Max events to return (for get_captured)'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type NetworkMonitorOptions = z.infer<typeof NetworkMonitorSchema>;

export async function networkMonitor(options: NetworkMonitorOptions): Promise<string> {
   const { action, filter, errorsOnly = false, limit = 50, windowId, appIdentifier } = options;

   let script: string;

   switch (action) {
      case 'start':
         script = `
            if (!window.__MCP_START_NETWORK_MONITOR__) {
               throw new Error('Network monitor helper not injected. Update tauri-plugin-mcp-bridge.');
            }
            return window.__MCP_START_NETWORK_MONITOR__();
         `;
         break;

      case 'stop':
         script = `
            if (!window.__MCP_STOP_NETWORK_MONITOR__) {
               throw new Error('Network monitor helper not injected. Update tauri-plugin-mcp-bridge.');
            }
            return window.__MCP_STOP_NETWORK_MONITOR__();
         `;
         break;

      case 'clear':
         script = `
            if (!window.__MCP_CLEAR_NETWORK_EVENTS__) {
               throw new Error('Network monitor helper not injected. Update tauri-plugin-mcp-bridge.');
            }
            return window.__MCP_CLEAR_NETWORK_EVENTS__();
         `;
         break;

      case 'get_captured':
         script = `
            if (!window.__MCP_GET_NETWORK_EVENTS__) {
               throw new Error('Network monitor helper not injected. Update tauri-plugin-mcp-bridge.');
            }
            return window.__MCP_GET_NETWORK_EVENTS__(${JSON.stringify({ filter: filter ?? null, errorsOnly, limit })});
         `;
         break;
   }

   return await executeInWebview(script, windowId, appIdentifier);
}

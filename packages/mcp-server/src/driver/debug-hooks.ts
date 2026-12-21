import { z } from 'zod';
import { ensureSessionAndConnect } from './plugin-client.js';
import { executeInWebview } from './webview-executor.js';

export const AppDebugHookSchema = z.object({
   action: z.enum([ 'list', 'call' ]).describe('Discover registered debug hooks or call one.'),
   layer: z.enum([ 'all', 'js', 'rust' ]).optional().default('all')
      .describe('Target layer: "js" (window.__MCP_BRIDGE__), "rust" (DebugHookRegistry), or "all" (for list).'),
   name: z.string().optional().describe('Hook name to invoke (required for "call")'),
   args: z.unknown().optional().describe('JSON arguments to pass to the hook'),
   windowId: z.string().optional().describe('Window label to target for JS hooks (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type AppDebugHookOptions = z.infer<typeof AppDebugHookSchema>;

export async function appDebugHook(options: AppDebugHookOptions): Promise<string> {
   const { action, layer = 'all', name, args, windowId, appIdentifier } = options;

   if (action === 'list') {
      const result: { js?: unknown; rust?: unknown } = {};

      if (layer === 'all' || layer === 'js') {
         try {
            const raw = await executeInWebview(
               'return window.__MCP_BRIDGE__ ? window.__MCP_BRIDGE__.list() : [];',
               windowId,
               appIdentifier
            );

            result.js = JSON.parse(raw);
         } catch(e) {
            result.js = { error: e instanceof Error ? e.message : String(e) };
         }
      }

      if (layer === 'all' || layer === 'rust') {
         try {
            const client = await ensureSessionAndConnect(appIdentifier);

            const resp = await client.sendCommand({ command: 'list_rust_hooks' });

            result.rust = resp.success ? resp.data : { error: resp.error };
         } catch(e) {
            result.rust = { error: e instanceof Error ? e.message : String(e) };
         }
      }

      return JSON.stringify(result);
   }

   if (!name) {
      throw new Error('Hook "name" is required for call action');
   }

   if (layer === 'rust') {
      const client = await ensureSessionAndConnect(appIdentifier);

      const resp = await client.sendCommand({
         command: 'call_rust_hook',
         args: { name, args: args ?? {} },
      });

      if (!resp.success) {
         throw new Error(resp.error || `Rust hook "${name}" failed`);
      }
      return JSON.stringify(resp.data);
   }

   const jsResult = await executeInWebview(
      `if (!window.__MCP_BRIDGE__) throw new Error('window.__MCP_BRIDGE__ not available');
       return await window.__MCP_BRIDGE__.call(${JSON.stringify(name)}, ${JSON.stringify(args ?? {})});`,
      windowId,
      appIdentifier
   );

   return jsResult;
}

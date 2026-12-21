import { z } from 'zod';
import { ensureSessionAndConnect } from './plugin-client.js';
import { executeInWebview } from './webview-executor.js';

export const InspectStorageSchema = z.object({
   target: z.enum([ 'local_storage', 'session_storage', 'cookies', 'app_paths', 'runtime_config' ])
      .describe('Storage or config target to inspect or modify.'),
   action: z.enum([ 'list', 'get', 'set', 'remove', 'clear' ]).optional().default('list')
      .describe('Action for webview storage targets (ignored for app_paths/runtime_config).'),
   key: z.string().optional().describe('Storage key or cookie name (for get/set/remove)'),
   value: z.string().optional().describe('Value to write (for set)'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type InspectStorageOptions = z.infer<typeof InspectStorageSchema>;

export async function inspectStorage(options: InspectStorageOptions): Promise<string> {
   const { target, action = 'list', key, value, windowId, appIdentifier } = options;

   if (target === 'app_paths' || target === 'runtime_config') {
      const client = await ensureSessionAndConnect(appIdentifier);

      const response = await client.sendCommand({
         command: 'app_control',
         args: { action: target === 'app_paths' ? 'get_app_paths' : 'get_runtime_config' },
      });

      if (!response.success) {
         throw new Error(response.error || `Failed to read ${target}`);
      }
      return JSON.stringify(response.data);
   }

   if (target === 'cookies') {
      const script = `
         const act = ${JSON.stringify(action)};
         const k = ${JSON.stringify(key ?? null)};
         const v = ${JSON.stringify(value ?? null)};
         const parseCookies = () => {
            const out = {};
            if (!document.cookie) return out;
            document.cookie.split(';').forEach((part) => {
               const idx = part.indexOf('=');
               if (idx > -1) {
                  out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
               }
            });
            return out;
         };
         if (act === 'list') return parseCookies();
         if (act === 'get') {
            if (!k) throw new Error('key required for cookies get');
            return { key: k, value: parseCookies()[k] ?? null };
         }
         if (act === 'set') {
            if (!k || v === null) throw new Error('key and value required for cookies set');
            document.cookie = encodeURIComponent(k) + '=' + encodeURIComponent(v) + '; path=/';
            return { set: true, key: k };
         }
         if (act === 'remove') {
            if (!k) throw new Error('key required for cookies remove');
            document.cookie = encodeURIComponent(k) + '=; max-age=0; path=/';
            return { removed: true, key: k };
         }
         if (act === 'clear') {
            const keys = Object.keys(parseCookies());
            keys.forEach((ck) => { document.cookie = encodeURIComponent(ck) + '=; max-age=0; path=/'; });
            return { cleared: keys.length };
         }
         throw new Error('Unknown action: ' + act);
      `;

      return await executeInWebview(script, windowId, appIdentifier);
   }

   const storeExpr = target === 'session_storage' ? 'window.sessionStorage' : 'window.localStorage';

   const script = `
      const store = ${storeExpr};
      const act = ${JSON.stringify(action)};
      const k = ${JSON.stringify(key ?? null)};
      const v = ${JSON.stringify(value ?? null)};
      if (act === 'list') {
         const out = {};
         for (let i = 0; i < store.length; i++) {
            const name = store.key(i);
            if (name !== null) out[name] = store.getItem(name);
         }
         return out;
      }
      if (act === 'get') {
         if (!k) throw new Error('key required for get');
         return { key: k, value: store.getItem(k) };
      }
      if (act === 'set') {
         if (!k || v === null) throw new Error('key and value required for set');
         store.setItem(k, v);
         return { set: true, key: k };
      }
      if (act === 'remove') {
         if (!k) throw new Error('key required for remove');
         store.removeItem(k);
         return { removed: true, key: k };
      }
      if (act === 'clear') {
         const count = store.length;
         store.clear();
         return { cleared: count };
      }
      throw new Error('Unknown action: ' + act);
   `;

   return await executeInWebview(script, windowId, appIdentifier);
}

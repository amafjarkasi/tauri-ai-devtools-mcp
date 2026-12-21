import { z } from 'zod';
import { ensureSessionAndConnect } from './plugin-client.js';
import { executeInWebview, captureScreenshot } from './webview-executor.js';
import { domSnapshot, getConsoleLogs } from './webview-interactions.js';
import { readLogs } from '../monitor/logs.js';
import type { ToolContent } from '../tools-registry.js';

export const CaptureDebugBundleSchema = z.object({
   includeScreenshot: z.boolean().optional().default(true).describe('Include a viewport screenshot'),
   includeSnapshot: z.boolean().optional().default(true).describe('Include an interactive accessibility snapshot'),
   logLines: z.number().int().positive().optional().default(30).describe('Recent JS and Rust log lines to include'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type CaptureDebugBundleOptions = z.infer<typeof CaptureDebugBundleSchema>;

export async function captureDebugBundle(options: CaptureDebugBundleOptions): Promise<ToolContent[]> {
   const { includeScreenshot = true, includeSnapshot = true, logLines = 30, windowId, appIdentifier } = options;

   const content: ToolContent[] = [];

   const [ backendRes, ipcStatsRes, perfRaw, netRaw, jsLogs, rustLogs, snapshotOut, screenshotOut ] =
      await Promise.all([
         ensureSessionAndConnect(appIdentifier)
            .then((c) => { return c.sendCommand({ command: 'get_backend_state' }); })
            .catch((e) => { return { success: false, error: String(e), data: null }; }),
         ensureSessionAndConnect(appIdentifier)
            .then((c) => { return c.sendCommand({ command: 'get_ipc_stats' }); })
            .catch((e) => { return { success: false, error: String(e), data: null }; }),
         executeInWebview(
            'return window.__MCP_GET_PERF_METRICS__ ? window.__MCP_GET_PERF_METRICS__() : null;',
            windowId,
            appIdentifier
         ).catch((e) => { return JSON.stringify({ error: String(e) }); }),
         executeInWebview(
            'return window.__MCP_GET_NETWORK_EVENTS__ ? window.__MCP_GET_NETWORK_EVENTS__({ errorsOnly: true, limit: 20 }) : null;',
            windowId,
            appIdentifier
         ).catch((e) => { return JSON.stringify({ error: String(e) }); }),
         getConsoleLogs({ lines: logLines, windowId, appIdentifier })
            .catch((e) => { return `[JS log error] ${String(e)}`; }),
         readLogs({ source: 'rust', lines: logLines, windowId, appIdentifier })
            .catch((e) => { return `[Rust log error] ${String(e)}`; }),
         includeSnapshot
            ? domSnapshot({ type: 'accessibility', interactiveOnly: true, windowId, appIdentifier })
               .catch((e) => { return `[Snapshot error] ${String(e)}`; })
            : Promise.resolve('(skipped)'),
         includeScreenshot
            ? captureScreenshot({ format: 'jpeg', quality: 70, maxWidth: 1280, windowId, appIdentifier })
               .catch(() => { return null; })
            : Promise.resolve(null),
      ]);

   const report = [
      '# Tauri Debug Bundle',
      '',
      '## Backend State',
      '```json',
      JSON.stringify(backendRes.success ? backendRes.data : { error: backendRes.error }, null, 2),
      '```',
      '',
      '## IPC Stats',
      '```json',
      JSON.stringify(ipcStatsRes.success ? ipcStatsRes.data : { error: ipcStatsRes.error }, null, 2),
      '```',
      '',
      '## Performance Metrics',
      '```json',
      perfRaw,
      '```',
      '',
      '## Failed Network Requests',
      '```json',
      netRaw,
      '```',
      '',
      '## Recent JS Console Logs',
      jsLogs,
      '',
      '## Recent Rust Backend Logs',
      rustLogs,
      '',
      '## Accessibility Snapshot (interactiveOnly)',
      snapshotOut,
   ].join('\n');

   content.push({ type: 'text', text: report });

   if (screenshotOut) {
      for (const item of screenshotOut.content) {
         if (item.type === 'image') {
            content.push(item);
         }
      }
   }

   return content;
}

import { z } from 'zod';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { captureScreenshot, executeInWebview } from './webview-executor.js';
import { ensureSessionAndConnect } from './plugin-client.js';
import { getConsoleLogs } from './webview-interactions.js';
import { readLogs } from '../monitor/logs.js';
import { runDevLab } from './dev-lab.js';
import { runCompositeWorkflow } from './composite-workflows.js';

export const DevAcceleratorSchema = z.object({
   action: z.enum([
      'screenshot_save_baseline',
      'screenshot_diff',
      'file_upload',
      'drag_drop_files',
      'dedup_logs',
      'seed_store',
      'export_flight_trace',
      'pr_proof_packet',
   ]).describe('High-impact AI development accelerator action.'),
   name: z.string().optional().describe('Baseline or fixture name (e.g. "home-dark", "settings.json")'),
   selector: z.string().optional().describe('CSS selector for <input type="file"> (for file_upload)'),
   filePath: z.string().optional().describe('Local file path (for file_upload, export_flight_trace, pr_proof_packet)'),
   filePaths: z.array(z.string()).optional().describe('Array of local file paths (for drag_drop_files)'),
   data: z.record(z.unknown()).optional().describe('JSON fixture content (for seed_store)'),
   lines: z.number().int().positive().optional().default(100).describe('Log lines to deduplicate (for dedup_logs)'),
   windowId: z.string().optional(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type DevAcceleratorOptions = z.infer<typeof DevAcceleratorSchema>;

function baselinePath(name: string): string {
   const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');

   return resolve(process.cwd(), '.mcp-baselines', `${safe}.png`);
}

function computeBufferDiffPercent(a: Buffer, b: Buffer): number {
   if (a.length === 0 && b.length === 0) {
      return 0;
   }
   const minLen = Math.min(a.length, b.length);

   const maxLen = Math.max(a.length, b.length);

   const step = Math.max(1, Math.floor(minLen / 4096));

   let samples = 0,
       diffCount = 0;

   for (let i = 0; i < minLen; i += step) {
      samples++;
      if (a[i] !== b[i]) {
         diffCount++;
      }
   }
   const sizePenalty = (maxLen - minLen) / maxLen;

   const byteDiff = samples > 0 ? diffCount / samples : 1;

   return Number((Math.min(1, byteDiff * 0.8 + sizePenalty * 0.2) * 100).toFixed(2));
}

function deduplicateLines(text: string): { originalLines: number; uniqueLines: number; output: string } {
   const lines = text.split(/\r?\n/).filter(Boolean);

   const counts = new Map<string, number>();

   for (const line of lines) {
      const normalized = line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s*/, '');

      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
   }
   const out = Array.from(counts.entries()).map(([ line, count ]) => {
      return count > 1 ? `(×${count}) ${line}` : line;
   });

   return { originalLines: lines.length, uniqueLines: out.length, output: out.join('\n') };
}

export async function devAccelerator(options: DevAcceleratorOptions): Promise<string> {
   const { action, name = 'default', selector, filePath, filePaths, data, lines = 100, windowId, appIdentifier } = options;

   switch (action) {
      case 'screenshot_save_baseline': {
         const shot = await captureScreenshot({ format: 'png', maxWidth: 1280, windowId, appIdentifier });

         const img = shot.content.find((c) => { return c.type === 'image'; });

         if (!img || img.type !== 'image') {
            throw new Error('Failed to capture baseline screenshot');
         }
         const dest = baselinePath(name);

         await mkdir(resolve(process.cwd(), '.mcp-baselines'), { recursive: true });
         await writeFile(dest, Buffer.from(img.data, 'base64'));
         return JSON.stringify({ saved: true, name, filePath: dest });
      }

      case 'screenshot_diff': {
         const dest = baselinePath(name);

         if (!existsSync(dest)) {
            return JSON.stringify({ error: `No baseline found for "${name}" at ${dest}. Call screenshot_save_baseline first.` });
         }
         const baseBuf = await readFile(dest);

         const shot = await captureScreenshot({ format: 'png', maxWidth: 1280, windowId, appIdentifier });

         const img = shot.content.find((c) => { return c.type === 'image'; });

         if (!img || img.type !== 'image') {
            throw new Error('Failed to capture current screenshot');
         }
         const currBuf = Buffer.from(img.data, 'base64');

         const identical = baseBuf.equals(currBuf);

         const diffPercent = identical ? 0 : computeBufferDiffPercent(baseBuf, currBuf);

         return JSON.stringify({
            name,
            baselinePath: dest,
            identical,
            diffPercent,
            baselineBytes: baseBuf.length,
            currentBytes: currBuf.length,
            status: identical ? 'PASS' : (diffPercent < 5 ? 'MINOR_DIFF' : 'CHANGED'),
         });
      }

      case 'file_upload': {
         if (!selector || !filePath) {
            throw new Error('selector and filePath are required for file_upload');
         }
         const resolved = resolve(filePath);

         const buf = await readFile(resolved);

         const b64 = buf.toString('base64');

         const fname = basename(resolved);

         return await executeInWebview(
            `const el = document.querySelector(${JSON.stringify(selector)});
             if (!el || el.tagName !== 'INPUT' || el.type !== 'file') {
               throw new Error('Element is not an <input type="file">: ' + ${JSON.stringify(selector)});
             }
             const raw = atob(${JSON.stringify(b64)});
             const bytes = new Uint8Array(raw.length);
             for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
             const file = new File([bytes], ${JSON.stringify(fname)});
             const dt = new DataTransfer();
             dt.items.add(file);
             el.files = dt.files;
             el.dispatchEvent(new Event('input', { bubbles: true }));
             el.dispatchEvent(new Event('change', { bubbles: true }));
             return { uploaded: true, fileName: file.name, size: file.size };`,
            windowId,
            appIdentifier
         );
      }

      case 'drag_drop_files': {
         const paths = filePaths ?? (filePath ? [ filePath ] : []);

         if (paths.length === 0) {
            throw new Error('filePaths (or filePath) required for drag_drop_files');
         }
         const client = await ensureSessionAndConnect(appIdentifier);

         const res = await client.sendCommand({
            command: 'invoke_tauri',
            args: {
               command: 'plugin:mcp-bridge|emit_event',
               args: { eventName: 'tauri://drag-drop', payload: { paths, position: { x: 100, y: 100 } } },
            },
         });

         return JSON.stringify({ emitted: res.success, paths, error: res.error });
      }

      case 'dedup_logs': {
         const [ jsRaw, rustRaw ] = await Promise.all([
            getConsoleLogs({ lines, windowId, appIdentifier }).catch(() => { return ''; }),
            readLogs({ source: 'rust', lines, windowId, appIdentifier }).catch(() => { return ''; }),
         ]);

         return JSON.stringify({
            js: deduplicateLines(jsRaw),
            rust: deduplicateLines(rustRaw),
         });
      }

      case 'seed_store': {
         const client = await ensureSessionAndConnect(appIdentifier);

         const pathsRes = await client.sendCommand({ command: 'app_control', args: { action: 'get_app_paths' } });

         const paths = (pathsRes.success ? pathsRes.data : {}) as { appConfigDir?: string; appDataDir?: string };

         const dir = paths.appConfigDir || paths.appDataDir;

         if (!dir) {
            throw new Error('Could not resolve appConfigDir or appDataDir');
         }
         const fileName = name.endsWith('.json') ? name : `${name}.json`;

         const target = join(dir, fileName);

         await mkdir(dir, { recursive: true });
         await writeFile(target, JSON.stringify(data ?? {}, null, 2), 'utf-8');
         return JSON.stringify({ seeded: true, filePath: target, keys: Object.keys(data ?? {}) });
      }

      case 'export_flight_trace': {
         const [ replayRaw, blackBoxRaw, netRaw, jsRaw, rustRaw ] = await Promise.all([
            executeInWebview('return window.__MCP_SESSION_REPLAY__ ? window.__MCP_SESSION_REPLAY__.get(500) : null;', windowId, appIdentifier).catch(() => { return 'null'; }),
            executeInWebview('return window.__MCP_BLACK_BOX__ ? window.__MCP_BLACK_BOX__.dump() : null;', windowId, appIdentifier).catch(() => { return 'null'; }),
            executeInWebview('return window.__MCP_GET_NETWORK_EVENTS__ ? window.__MCP_GET_NETWORK_EVENTS__({ limit: 200 }) : null;', windowId, appIdentifier).catch(() => { return 'null'; }),
            getConsoleLogs({ lines: 100, windowId, appIdentifier }).catch(() => { return ''; }),
            readLogs({ source: 'rust', lines: 100, windowId, appIdentifier }).catch(() => { return ''; }),
         ]);

         const bundle = {
            exportedAt: new Date().toISOString(),
            domReplay: JSON.parse(replayRaw),
            blackBox: JSON.parse(blackBoxRaw),
            network: JSON.parse(netRaw),
            jsLogs: deduplicateLines(jsRaw),
            rustLogs: deduplicateLines(rustRaw),
         };

         const outPath = resolve(filePath || join(process.cwd(), `tauri-flight-trace-${Date.now()}.json`));

         await writeFile(outPath, JSON.stringify(bundle, null, 2), 'utf-8');
         return JSON.stringify({ saved: true, filePath: outPath, bytes: JSON.stringify(bundle).length });
      }

      case 'pr_proof_packet': {
         const [ readinessArr, walkRaw ] = await Promise.all([
            runCompositeWorkflow({
               workflow: 'ship_readiness_check',
               waitMs: 300,
               includeScreenshot: false,
               iterations: 5,
               windowId,
               appIdentifier,
            }),
            runDevLab({ mode: 'walkthrough', action: 'export', opacity: 0.4, steps: 15, windowId, appIdentifier }),
         ]);

         const readinessText = readinessArr.find((c) => { return c.type === 'text'; });

         const readiness = readinessText && readinessText.type === 'text' ? JSON.parse(readinessText.text) : {};

         const walk = JSON.parse(walkRaw) as { stepCount: number; markdown: string };

         const md = [
            '## PR Proof Packet',
            '',
            `- **Verdict:** \`${readiness.verdict || 'UNKNOWN'}\` (${readiness.score || 'n/a'})`,
            `- **Recorded Steps:** ${walk.stepCount}`,
            '',
            '### Checks',
            ...(Array.isArray(readiness.checks)
               ? readiness.checks.map((c: { check: string; pass: boolean }) => { return `- [${c.pass ? 'x' : ' '}] \`${c.check}\``; })
               : []),
            '',
            walk.markdown,
         ].join('\n');

         if (filePath) {
            const outPath = resolve(filePath);

            await writeFile(outPath, md, 'utf-8');
            return JSON.stringify({ saved: true, filePath: outPath, verdict: readiness.verdict });
         }
         return JSON.stringify({ verdict: readiness.verdict, score: readiness.score, markdown: md });
      }
   }
}

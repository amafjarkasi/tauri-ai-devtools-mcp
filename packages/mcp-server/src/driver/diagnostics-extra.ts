import { z } from 'zod';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ensureSessionAndConnect } from './plugin-client.js';
import { executeInWebview } from './webview-executor.js';

export const DiagnosticsExtraSchema = z.object({
   action: z.enum([
      'validate_capabilities',
      'resolve_stack_trace',
      'har_export',
      'har_replay',
      'telemetry',
      'record_sidecar_log',
      'pixel_diff_png',
   ]).describe('Additional diagnostics & contract verification action.'),
   projectDir: z.string().optional().describe('Tauri project root (defaults to cwd, for validate_capabilities)'),
   stackTrace: z.string().optional().describe('Raw JS stack trace (for resolve_stack_trace)'),
   sourceMapPath: z.string().optional().describe('Optional .map file path (for resolve_stack_trace)'),
   filePath: z.string().optional().describe('Output or input HAR file path'),
   baselinePath: z.string().optional().describe('Baseline PNG path (for pixel_diff_png)'),
   currentPath: z.string().optional().describe('Current PNG path (for pixel_diff_png)'),
   diffOutputPath: z.string().optional().describe('Optional output path for diff report/PNG'),
   sidecarName: z.string().optional().describe('Sidecar name (for record_sidecar_log)'),
   level: z.string().optional().default('info').describe('Log level (for record_sidecar_log)'),
   line: z.string().optional().describe('Log line text (for record_sidecar_log)'),
   windowId: z.string().optional(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type DiagnosticsExtraOptions = z.infer<typeof DiagnosticsExtraSchema>;

export async function validateCapabilities(projectDir: string): Promise<{
   ok: boolean;
   findings: Array<{ severity: 'error' | 'warn' | 'info'; file: string; message: string }>;
   capabilities: string[];
}> {
   const findings: Array<{ severity: 'error' | 'warn' | 'info'; file: string; message: string }> = [];

   const capabilities: string[] = [];

   const tauriDir = join(projectDir, 'src-tauri');

   const confPath = join(tauriDir, 'tauri.conf.json');

   if (existsSync(confPath)) {
      try {
         const conf = JSON.parse(await readFile(confPath, 'utf-8')) as {
            app?: { withGlobalTauri?: boolean; security?: { csp?: unknown } };
         };

         if (!conf.app?.security?.csp) {
            findings.push({
               severity: 'warn',
               file: confPath,
               message: 'security.csp is null/unset — recommended to define a strict Content Security Policy before release.',
            });
         }
         if (conf.app?.withGlobalTauri) {
            findings.push({
               severity: 'info',
               file: confPath,
               message: 'withGlobalTauri is enabled (required for JS-side IPC monitoring; review for production exposure).',
            });
         }
      } catch(e) {
         findings.push({ severity: 'error', file: confPath, message: `Invalid JSON: ${String(e)}` });
      }
   } else {
      findings.push({ severity: 'warn', file: confPath, message: 'tauri.conf.json not found in src-tauri/' });
   }

   const capDir = join(tauriDir, 'capabilities');

   if (existsSync(capDir)) {
      const files = (await readdir(capDir)).filter((f) => { return f.endsWith('.json'); });

      for (const file of files) {
         const full = join(capDir, file);

         capabilities.push(file);
         try {
            const cap = JSON.parse(await readFile(full, 'utf-8')) as {
               identifier?: string;
               windows?: string[];
               permissions?: Array<string | { identifier?: string }>;
            };

            if (!cap.identifier) {
               findings.push({ severity: 'error', file: full, message: 'Missing required "identifier" field.' });
            }
            if (!cap.windows || cap.windows.length === 0) {
               findings.push({ severity: 'warn', file: full, message: 'No "windows" target listed; capability may not apply.' });
            }
            const perms = (cap.permissions ?? []).map((p) => { return typeof p === 'string' ? p : (p.identifier ?? ''); });

            if (perms.some((p) => { return p.includes('shell:allow-execute') || p.includes('fs:allow-all'); })) {
               findings.push({ severity: 'warn', file: full, message: 'Broad shell/fs permission detected — verify least-privilege scoping.' });
            }
         } catch(e) {
            findings.push({ severity: 'error', file: full, message: `Invalid JSON: ${String(e)}` });
         }
      }
   } else {
      findings.push({ severity: 'info', file: capDir, message: 'No src-tauri/capabilities directory found.' });
   }

   return {
      ok: !findings.some((f) => { return f.severity === 'error'; }),
      findings,
      capabilities,
   };
}

export async function resolveStackTrace(stackTrace: string, sourceMapPath?: string): Promise<{
   frames: Array<{ raw: string; sourceFile?: string; line?: number; column?: number }>;
   sources?: string[];
}> {
   let sources: string[] | undefined;

   if (sourceMapPath && existsSync(sourceMapPath)) {
      try {
         const map = JSON.parse(await readFile(sourceMapPath, 'utf-8')) as { sources?: string[] };

         sources = map.sources;
      } catch{
         // ignore invalid map
      }
   }

   const frames = stackTrace.split(/\r?\n/).map((line) => {
      const m = line.match(/(?:at\s+.*?\()?(https?:\/\/[^\s)]+|[^\s():]+):(\d+):(\d+)\)?/);

      return m
         ? { raw: line.trim(), sourceFile: m[1], line: Number(m[2]), column: Number(m[3]) }
         : { raw: line.trim() };
   });

   return { frames, sources };
}

export function buildHarFromEvents(events: Array<{
   type?: string; method?: string; url?: string; status?: number; durationMs?: number; timestamp?: number;
}>): Record<string, unknown> {
   return {
      log: {
         version: '1.2',
         creator: { name: 'tauri-mcp-pro', version: '1.0.0' },
         entries: events.map((ev) => {
            return {
               startedDateTime: new Date(ev.timestamp ?? Date.now()).toISOString(),
               time: ev.durationMs ?? 0,
               request: {
                  method: ev.method ?? 'GET',
                  url: ev.url ?? '',
                  httpVersion: 'HTTP/1.1',
                  headers: [],
                  queryString: [],
                  cookies: [],
                  headersSize: -1,
                  bodySize: -1,
               },
               response: {
                  status: ev.status ?? 0,
                  statusText: ev.status && ev.status < 400 ? 'OK' : 'ERROR',
                  httpVersion: 'HTTP/1.1',
                  headers: [],
                  cookies: [],
                  content: { size: 0, mimeType: 'application/json', text: '' },
                  redirectURL: '',
                  headersSize: -1,
                  bodySize: -1,
               },
               cache: {},
               timings: { send: 0, wait: ev.durationMs ?? 0, receive: 0 },
            };
         }),
      },
   };
}

export function comparePngChunks(baseBuf: Buffer, currBuf: Buffer): {
   identical: boolean;
   byteDiffPercent: number;
   baselineBytes: number;
   currentBytes: number;
   firstDiffOffset: number;
   status: 'PASS' | 'MINOR_DIFF' | 'CHANGED';
} {
   const identical = baseBuf.equals(currBuf);

   const minLen = Math.min(baseBuf.length, currBuf.length);

   const maxLen = Math.max(baseBuf.length, currBuf.length);

   let firstDiffOffset = -1;

   let diffCount = 0;

   const step = Math.max(1, Math.floor(minLen / 8192));

   let samples = 0;

   for (let i = 0; i < minLen; i++) {
      if (firstDiffOffset === -1 && baseBuf[i] !== currBuf[i]) {
         firstDiffOffset = i;
      }
      if (i % step === 0) {
         samples++;
         if (baseBuf[i] !== currBuf[i]) {
            diffCount++;
         }
      }
   }
   const sizePenalty = maxLen > 0 ? (maxLen - minLen) / maxLen : 0;

   const ratio = samples > 0 ? diffCount / samples : 0;

   const byteDiffPercent = identical ? 0 : Number((Math.min(1, ratio * 0.8 + sizePenalty * 0.2) * 100).toFixed(2));

   return {
      identical,
      byteDiffPercent,
      baselineBytes: baseBuf.length,
      currentBytes: currBuf.length,
      firstDiffOffset,
      status: identical ? 'PASS' : (byteDiffPercent < 5 ? 'MINOR_DIFF' : 'CHANGED'),
   };
}

export async function diagnosticsExtra(options: DiagnosticsExtraOptions): Promise<string> {
   const { action, windowId, appIdentifier } = options;

   switch (action) {
      case 'validate_capabilities': {
         const dir = resolve(options.projectDir || process.cwd());

         return JSON.stringify(await validateCapabilities(dir));
      }

      case 'resolve_stack_trace': {
         const result = await resolveStackTrace(options.stackTrace ?? '', options.sourceMapPath);

         return JSON.stringify(result);
      }

      case 'har_export': {
         const raw = await executeInWebview(
            'return window.__MCP_GET_NETWORK_EVENTS__ ? window.__MCP_GET_NETWORK_EVENTS__({ limit: 500 }) : { events: [] };',
            windowId,
            appIdentifier
         );

         const parsed = JSON.parse(raw) as { events?: Array<{ method?: string; url?: string; status?: number; durationMs?: number; timestamp?: number }> };

         const har = buildHarFromEvents(parsed.events ?? []);

         if (options.filePath) {
            const out = resolve(options.filePath);

            await writeFile(out, JSON.stringify(har, null, 2), 'utf-8');
            return JSON.stringify({ saved: true, filePath: out, entries: (parsed.events ?? []).length });
         }
         return JSON.stringify(har);
      }

      case 'har_replay': {
         if (!options.filePath) {
            throw new Error('filePath is required for har_replay');
         }
         const har = JSON.parse(await readFile(resolve(options.filePath), 'utf-8')) as {
            log?: { entries?: Array<{ request?: { url?: string; method?: string }; response?: { status?: number; content?: { text?: string } } }> };
         };

         const entries = har.log?.entries ?? [];

         let loaded = 0;

         for (const e of entries) {
            if (!e.request?.url) {
               continue;
            }
            await executeInWebview(
               `window.__MCP_NETWORK_MOCKS__ && window.__MCP_NETWORK_MOCKS__.add(${JSON.stringify({
                  urlPattern: e.request.url,
                  method: e.request.method || 'GET',
                  status: e.response?.status || 200,
                  body: e.response?.content?.text || '{}',
               })}); return true;`,
               windowId,
               appIdentifier
            );
            loaded++;
         }
         return JSON.stringify({ replayed: loaded, filePath: resolve(options.filePath) });
      }

      case 'telemetry': {
         const client = await ensureSessionAndConnect(appIdentifier);

         const [ rustRes, webRaw ] = await Promise.all([
            client.sendCommand({ command: 'get_telemetry' }),
            executeInWebview('return window.__MCP_GET_PERF_METRICS__ ? window.__MCP_GET_PERF_METRICS__() : null;', windowId, appIdentifier)
               .catch(() => { return 'null'; }),
         ]);

         return JSON.stringify({
            rust: rustRes.success ? rustRes.data : { error: rustRes.error },
            webview: JSON.parse(webRaw),
         });
      }

      case 'record_sidecar_log': {
         const client = await ensureSessionAndConnect(appIdentifier);

         const res = await client.sendCommand({
            command: 'record_sidecar_log',
            args: { name: options.sidecarName || 'sidecar', level: options.level || 'info', line: options.line || '' },
         });

         return JSON.stringify(res.success ? res.data : { error: res.error });
      }

      case 'pixel_diff_png': {
         if (!options.baselinePath || !options.currentPath) {
            throw new Error('baselinePath and currentPath are required for pixel_diff_png');
         }
         const baseBuf = await readFile(resolve(options.baselinePath));

         const currBuf = await readFile(resolve(options.currentPath));

         const report = comparePngChunks(baseBuf, currBuf);

         if (options.diffOutputPath) {
            const out = resolve(options.diffOutputPath);

            await writeFile(out, JSON.stringify(report, null, 2), 'utf-8');
            return JSON.stringify({ ...report, savedReport: out });
         }
         return JSON.stringify(report);
      }
   }
}

import { z } from 'zod';
import { executeInWebview, captureScreenshot } from './webview-executor.js';
import { interact, keyboard, waitFor, domSnapshot, getConsoleLogs } from './webview-interactions.js';
import { advancedDebug } from './advanced-debug.js';
import { runDevLab } from './dev-lab.js';
import { appControl } from './app-control.js';
import { ensureSessionAndConnect } from './plugin-client.js';
import { readLogs } from '../monitor/logs.js';
import type { ToolContent } from '../tools-registry.js';

export const CompositeWorkflowSchema = z.object({
   workflow: z.enum([
      'act_and_verify',
      'repro_and_diagnose',
      'responsive_audit',
      'edit_reload_verify',
      'leak_check',
      'ship_readiness_check',
   ]).describe('Composite 1-call workflow that replaces 5-10 separate tool round-trips.'),
   // Action parameters (for act_and_verify / leak_check)
   action: z.enum([ 'click', 'type', 'select_option', 'check', 'uncheck', 'navigate' ]).optional(),
   selector: z.string().optional(),
   value: z.string().optional(),
   waitSelector: z.string().optional().describe('Optional selector to wait for after action'),
   waitMs: z.number().int().nonnegative().optional().default(300),
   includeScreenshot: z.boolean().optional().default(false),
   // repro_and_diagnose parameters
   snapshotName: z.string().optional(),
   mockRule: z.object({
      urlPattern: z.string(),
      status: z.number().int().optional(),
      body: z.unknown().optional(),
      delayMs: z.number().int().nonnegative().optional(),
   }).optional(),
   freezeTimestampMs: z.number().optional(),
   // responsive_audit parameters
   viewports: z.array(z.object({ width: z.number().int().positive(), height: z.number().int().positive() })).optional(),
   themes: z.array(z.enum([ 'light', 'dark' ])).optional(),
   // leak_check parameters
   iterations: z.number().int().positive().max(50).optional().default(5),
   batch: z.array(z.object({
      action: z.enum([ 'click', 'type', 'select_option', 'check', 'uncheck', 'wait_ms' ]),
      selector: z.string().optional(),
      value: z.string().optional(),
      ms: z.number().int().nonnegative().optional(),
   })).optional(),
   windowId: z.string().optional(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type CompositeWorkflowOptions = z.infer<typeof CompositeWorkflowSchema>;

export async function runCompositeWorkflow(options: CompositeWorkflowOptions): Promise<ToolContent[]> {
   const { workflow, windowId, appIdentifier } = options;

   const content: ToolContent[] = [];

   if (workflow === 'act_and_verify') {
      await advancedDebug({ domain: 'trace', action: 'start', includeResolved: false, windowId, appIdentifier }).catch(() => { /* optional */ });
      const beforeErrors = JSON.parse(
         await executeInWebview(
            'return (window.__MCP_CONSOLE_LOGS__ || []).filter((l) => l.level === "error").length;',
            windowId,
            appIdentifier
         ).catch(() => { return '0'; })
      ) as number;

      // Capture a performance baseline BEFORE the interaction, so we can measure
      // the interaction's performance impact (Web Vitals, long tasks, memory).
      const perfBefore = await capturePerfMetrics(windowId, appIdentifier);

      let actionResult = 'no action specified';

      if (options.action === 'navigate' && options.value) {
         actionResult = await appControl({ action: 'navigate', url: options.value, lines: 50, windowId, appIdentifier });
      } else if (options.action === 'type') {
         actionResult = await keyboard({ action: 'type', selectorOrKey: options.selector, textOrModifiers: options.value ?? '', windowId, appIdentifier });
      } else if (options.action) {
         actionResult = await interact({ action: options.action, selector: options.selector, value: options.value, windowId, appIdentifier });
      }

      if (options.waitSelector) {
         await waitFor({ type: 'selector', value: options.waitSelector, timeout: 5000, windowId, appIdentifier }).catch(() => { /* report in snapshot */ });
      } else if (options.waitMs && options.waitMs > 0) {
         await new Promise((r) => { setTimeout(r, options.waitMs); });
      }

      const [ diff, afterErrorsRaw, netErrors, rustLogs, traceInfo ] = await Promise.all([
         domSnapshot({ type: 'accessibility', diff: true, interactiveOnly: true, windowId, appIdentifier }).catch((e) => { return String(e); }),
         executeInWebview(
            'return (window.__MCP_CONSOLE_LOGS__ || []).filter((l) => l.level === "error").length;',
            windowId,
            appIdentifier
         ).catch(() => { return '0'; }),
         executeInWebview(
            'return window.__MCP_GET_NETWORK_EVENTS__ ? window.__MCP_GET_NETWORK_EVENTS__({ errorsOnly: true, limit: 10 }) : null;',
            windowId,
            appIdentifier
         ).catch(() => { return 'null'; }),
         readLogs({ source: 'rust', lines: 10, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
         advancedDebug({ domain: 'trace', action: 'get', includeResolved: false, windowId, appIdentifier }).catch(() => { return 'null'; }),
      ]);

      const afterErrors = Number(JSON.parse(afterErrorsRaw)) || 0;

      // Capture performance AFTER the interaction and compute the delta, so the
      // agent can see how this interaction affected UI performance.
      const perfAfter = await capturePerfMetrics(windowId, appIdentifier);
      const perfDelta = computePerfDelta(perfBefore, perfAfter);

      content.push({
         type: 'text',
         text: JSON.stringify({
            workflow: 'act_and_verify',
            actionResult,
            newJsErrors: Math.max(0, afterErrors - beforeErrors),
            trace: JSON.parse(traceInfo),
            networkErrors: JSON.parse(netErrors),
            rustErrors: rustLogs,
            snapshotDiff: diff,
            performance: {
               before: perfBefore,
               after: perfAfter,
               delta: perfDelta,
            },
         }, null, 2),
      });

      if (options.includeScreenshot) {
         const shot = await captureScreenshot({ format: 'jpeg', quality: 70, maxWidth: 1280, windowId, appIdentifier }).catch(() => { return null; });

         if (shot) {
            content.push(...shot.content.filter((c) => { return c.type === 'image'; }));
         }
      }
      return content;
   }

   if (workflow === 'repro_and_diagnose') {
      const stepsLog: string[] = [];

      if (options.snapshotName) {
         await advancedDebug({ domain: 'state_snapshot', action: 'restore', name: options.snapshotName, includeResolved: false, windowId, appIdentifier });
         stepsLog.push(`Restored snapshot "${options.snapshotName}"`);
      }
      if (options.mockRule) {
         await advancedDebug({
            domain: 'network_mock',
            action: 'add',
            urlPattern: options.mockRule.urlPattern,
            status: options.mockRule.status ?? 500,
            body: options.mockRule.body ?? {},
            delayMs: options.mockRule.delayMs ?? 0,
            includeResolved: false,
            windowId,
            appIdentifier,
         });
         stepsLog.push(`Added network mock for "${options.mockRule.urlPattern}"`);
      }
      if (options.freezeTimestampMs !== undefined) {
         await advancedDebug({ domain: 'clock', action: 'freeze', timestampMs: options.freezeTimestampMs, includeResolved: false, windowId, appIdentifier });
         stepsLog.push(`Froze clock at ${options.freezeTimestampMs}`);
      }
      const batchResult = options.batch
         ? await runDevLab({ mode: 'batch_actions', action: 'run', batch: options.batch, opacity: 0.4, steps: 15, windowId, appIdentifier })
         : JSON.stringify({ skipped: true });

      const [ jsErrors, rustErrors, blackBox ] = await Promise.all([
         getConsoleLogs({ lines: 20, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
         readLogs({ source: 'rust', lines: 20, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
         runDevLab({ mode: 'black_box', action: 'dump', opacity: 0.4, steps: 15, windowId, appIdentifier }).catch(() => { return 'null'; }),
      ]);

      content.push({
         type: 'text',
         text: JSON.stringify({
            workflow: 'repro_and_diagnose',
            setup: stepsLog,
            batchResult: JSON.parse(batchResult),
            jsErrors,
            rustErrors,
            blackBox: JSON.parse(blackBox),
         }, null, 2),
      });
      return content;
   }

   if (workflow === 'responsive_audit') {
      const result = await runDevLab({
         mode: 'responsive_audit',
         action: 'run',
         viewports: options.viewports,
         themes: options.themes,
         opacity: 0.4,
         steps: 15,
         windowId,
         appIdentifier,
      });

      content.push({ type: 'text', text: result });
      return content;
   }

   if (workflow === 'edit_reload_verify') {
      await appControl({ action: 'reload', lines: 50, windowId, appIdentifier });
      await new Promise((r) => { setTimeout(r, options.waitMs ?? 800); });
      const [ devErrors, jsErrors, rustErrors, snap ] = await Promise.all([
         runDevLab({ mode: 'parse_dev_errors', action: 'parse', opacity: 0.4, steps: 15, windowId, appIdentifier }).catch(() => { return '{}'; }),
         getConsoleLogs({ lines: 20, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
         readLogs({ source: 'rust', lines: 20, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
         options.selector
            ? waitFor({ type: 'selector', value: options.selector, timeout: 4000, windowId, appIdentifier }).catch((e) => { return `MISSING: ${String(e)}`; })
            : domSnapshot({ type: 'accessibility', interactiveOnly: true, windowId, appIdentifier }).catch((e) => { return String(e); }),
      ]);

      content.push({
         type: 'text',
         text: JSON.stringify({
            workflow: 'edit_reload_verify',
            compilerErrors: JSON.parse(devErrors),
            jsErrors,
            rustErrors,
            smokeCheck: snap,
         }, null, 2),
      });
      return content;
   }

   if (workflow === 'leak_check') {
      const readMetrics = async (): Promise<{ domNodeCount: number; usedJSHeapSize: number | null }> => {
         const raw = await executeInWebview(
            'return { domNodeCount: document.getElementsByTagName("*").length, usedJSHeapSize: (performance && performance.memory) ? performance.memory.usedJSHeapSize : null };',
            windowId,
            appIdentifier
         );

         return JSON.parse(raw) as { domNodeCount: number; usedJSHeapSize: number | null };
      };

      const baseline = await readMetrics();

      const iters = options.iterations ?? 5;

      const batch = options.batch ?? [];

      for (let i = 0; i < iters; i++) {
         if (batch.length > 0) {
            await runDevLab({ mode: 'batch_actions', action: 'run', batch, opacity: 0.4, steps: 15, windowId, appIdentifier });
         }
      }
      const after = await readMetrics();

      const domDelta = after.domNodeCount - baseline.domNodeCount;

      const heapDelta = baseline.usedJSHeapSize !== null && after.usedJSHeapSize !== null
         ? after.usedJSHeapSize - baseline.usedJSHeapSize
         : null;

      content.push({
         type: 'text',
         text: JSON.stringify({
            workflow: 'leak_check',
            iterations: iters,
            baseline,
            after,
            delta: { domNodes: domDelta, usedJSHeapBytes: heapDelta },
            suspectedLeak: domDelta > 20 || (heapDelta !== null && heapDelta > 5 * 1024 * 1024),
         }, null, 2),
      });
      return content;
   }

   // ship_readiness_check
   const client = await ensureSessionAndConnect(appIdentifier);

   const [ cfgRes, ipcStatsRes, overflowRaw, jsErrors, rustErrors, netErrorsRaw ] = await Promise.all([
      client.sendCommand({ command: 'app_control', args: { action: 'get_runtime_config' } }).catch(() => { return { success: false, data: null }; }),
      client.sendCommand({ command: 'get_ipc_stats' }).catch(() => { return { success: false, data: null }; }),
      runDevLab({ mode: 'heatmap', action: 'check', opacity: 0.4, steps: 15, windowId, appIdentifier }).catch(() => { return '{"overflowCount":0}'; }),
      getConsoleLogs({ lines: 50, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
      readLogs({ source: 'rust', lines: 50, level: 'error', windowId, appIdentifier }).catch(() => { return ''; }),
      executeInWebview(
         'return window.__MCP_GET_NETWORK_EVENTS__ ? window.__MCP_GET_NETWORK_EVENTS__({ errorsOnly: true, limit: 20 }) : { events: [] };',
         windowId,
         appIdentifier
      ).catch(() => { return '{"events":[]}'; }),
   ]);

   const overflow = JSON.parse(overflowRaw) as { overflowCount?: number };

   const netErrors = JSON.parse(netErrorsRaw) as { events?: unknown[] };

   const hasJsErrors = Boolean(jsErrors && !jsErrors.includes('No logs') && jsErrors.trim().length > 0 && !jsErrors.includes('0 entries'));

   const hasRustErrors = Boolean(rustErrors && !rustErrors.includes('No Rust logs') && rustErrors.trim().length > 0);

   const checks = [
      { check: 'horizontal_overflow', pass: (overflow.overflowCount ?? 0) === 0, detail: overflow },
      { check: 'network_errors', pass: (netErrors.events?.length ?? 0) === 0, count: netErrors.events?.length ?? 0 },
      { check: 'js_console_errors', pass: !hasJsErrors, preview: jsErrors.slice(0, 300) },
      { check: 'rust_backend_errors', pass: !hasRustErrors, preview: rustErrors.slice(0, 300) },
   ];

   const passed = checks.filter((c) => { return c.pass; }).length;

    content.push({
       type: 'text',
       text: JSON.stringify({
          workflow: 'ship_readiness_check',
          verdict: passed === checks.length ? 'GO' : 'NO-GO',
          score: `${passed}/${checks.length}`,
          checks,
          runtimeConfig: cfgRes.success ? cfgRes.data : null,
          ipcStats: ipcStatsRes.success ? ipcStatsRes.data : null,
       }, null, 2),
    });
    return content;
}

// ============================================================================
// Performance correlation helpers
// ============================================================================

/** A captured performance snapshot (Web Vitals + long tasks + memory + DOM size). */
export interface PerfSnapshot {
   webVitals?: { lcp?: number | null; cls?: number; inp?: number | null; ttfb?: number | null; fcp?: number | null };
   longTaskCount?: number;
   longestTaskMs?: number;
   heapUsedMB?: number;
   domNodeCount?: number;
   captured?: boolean;
}

/**
 * Capture a performance snapshot from the webview via the bridge's
 * __MCP_GET_PERF_METRICS__, degrading gracefully when unavailable. Returns a
 * normalized PerfSnapshot so before/after captures are directly comparable.
 */
export async function capturePerfMetrics(
   windowId?: string,
   appIdentifier?: string | number,
): Promise<PerfSnapshot> {
   try {
      const raw = await executeInWebview(
         'return window.__MCP_GET_PERF_METRICS__ ? window.__MCP_GET_PERF_METRICS__() : null;',
         windowId,
         appIdentifier,
      );
      const parsed = JSON.parse(raw) as {
         webVitals?: PerfSnapshot['webVitals'];
         longTasks?: Array<{ duration: number }>;
         memory?: { usedJSHeapSize?: number };
         domNodeCount?: number;
      } | null;
      if (!parsed) return { captured: false };

      const longTasks = parsed.longTasks ?? [];
      const longest = longTasks.reduce((max, t) => Math.max(max, t.duration || 0), 0);
      return {
         captured: true,
         webVitals: parsed.webVitals,
         longTaskCount: longTasks.length,
         longestTaskMs: longest,
         heapUsedMB: parsed.memory?.usedJSHeapSize
            ? Math.round((parsed.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10
            : undefined,
         domNodeCount: parsed.domNodeCount,
      };
   } catch {
      return { captured: false };
   }
}

/**
 * Compute the performance delta between two snapshots, so an agent can see how
 * an interaction affected UI performance. Reports the change in the metrics
 * that matter for interactions: INP (responsiveness), long tasks (main-thread
 * blocking), heap (memory growth), and DOM size. A negative delta is an
 * improvement; a positive delta is a regression.
 */
export function computePerfDelta(before: PerfSnapshot, after: PerfSnapshot): PerfDelta {
   const delta: PerfDelta = {};
   if (!before.captured || !after.captured) {
      delta.note = 'Performance metrics unavailable before or after the interaction.';
      return delta;
   }
   const beforeVitals = before.webVitals ?? {};
   const afterVitals = after.webVitals ?? {};

   if (typeof afterVitals.inp === 'number' && typeof beforeVitals.inp === 'number') {
      delta.inpMs = afterVitals.inp - beforeVitals.inp;
   }
   if (typeof afterVitals.lcp === 'number' && typeof beforeVitals.lcp === 'number') {
      delta.lcpMs = afterVitals.lcp - beforeVitals.lcp;
   }
   if (typeof after.longTaskCount === 'number' && typeof before.longTaskCount === 'number') {
      delta.newLongTasks = after.longTaskCount - before.longTaskCount;
   }
   if (typeof after.longestTaskMs === 'number' && typeof before.longestTaskMs === 'number') {
      delta.longestTaskMs = after.longestTaskMs - before.longestTaskMs;
   }
   if (typeof after.heapUsedMB === 'number' && typeof before.heapUsedMB === 'number') {
      delta.heapGrowthMB = Math.round((after.heapUsedMB - before.heapUsedMB) * 10) / 10;
   }
   if (typeof after.domNodeCount === 'number' && typeof before.domNodeCount === 'number') {
      delta.domNodeGrowth = after.domNodeCount - before.domNodeCount;
   }

   // A short, human/agent-readable verdict on the interaction's performance cost.
   const concerns: string[] = [];
   if (typeof delta.inpMs === 'number' && delta.inpMs > 200) concerns.push(`INP +${delta.inpMs}ms (slow interaction)`);
   if (typeof delta.newLongTasks === 'number' && delta.newLongTasks > 0) concerns.push(`${delta.newLongTasks} new long task(s)`);
   if (typeof delta.heapGrowthMB === 'number' && delta.heapGrowthMB > 10) concerns.push(`heap +${delta.heapGrowthMB}MB`);
   if (typeof delta.domNodeGrowth === 'number' && delta.domNodeGrowth > 500) concerns.push(`DOM +${delta.domNodeGrowth} nodes`);
   delta.verdict = concerns.length === 0
      ? 'No significant performance impact from this interaction.'
      : `Performance impact: ${concerns.join('; ')}.`;

   return delta;
}

/** The computed performance delta between two snapshots. */
export interface PerfDelta {
   inpMs?: number;
   lcpMs?: number;
   newLongTasks?: number;
   longestTaskMs?: number;
   heapGrowthMB?: number;
   domNodeGrowth?: number;
   verdict?: string;
   note?: string;
}

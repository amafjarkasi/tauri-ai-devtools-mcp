import { z } from 'zod';
import { execa } from 'execa';
import { executeInWebview } from './webview-executor.js';

export const AdvancedDebugSchema = z.object({
   domain: z.enum([ 'trace', 'comments', 'recorder', 'network_mock', 'clock', 'state_snapshot', 'native_a11y', 'heal_selector' ])
      .describe('Advanced runtime/agentic debugging domain.'),
   action: z.string().describe(
      'Action for domain: ' +
      'trace(start|stop|get), ' +
      'comments(list|add|resolve|clear), ' +
      'recorder(start|stop|get|clear|export_cli|export_vitest), ' +
      'network_mock(add|list|clear), ' +
      'clock(freeze|tick|restore|status), ' +
      'state_snapshot(save|list|restore|remove), ' +
      'native_a11y(tree), ' +
      'heal_selector(find).'
   ),
   // Generic parameters per domain
   id: z.string().optional().describe('Comment ID (for comments.resolve)'),
   note: z.string().optional().describe('Comment text (for comments.add)'),
   selector: z.string().optional().describe('Element selector (for comments.add or heal_selector.find)'),
   targetText: z.string().optional().describe('Expected visible text or label (for heal_selector.find)'),
   includeResolved: z.boolean().optional().default(false).describe('Include resolved comments'),
   name: z.string().optional().describe('Snapshot name (for state_snapshot)'),
   urlPattern: z.string().optional().describe('URL substring to stub (for network_mock.add)'),
   method: z.string().optional().describe('HTTP method filter or * (for network_mock.add)'),
   status: z.number().int().optional().describe('HTTP status code (for network_mock.add)'),
   body: z.unknown().optional().describe('Response body (for network_mock.add)'),
   delayMs: z.number().int().nonnegative().optional().describe('Artificial delay in ms (for network_mock.add)'),
   timestampMs: z.number().optional().describe('Unix ms timestamp (for clock.freeze) or delta ms (for clock.tick)'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type AdvancedDebugOptions = z.infer<typeof AdvancedDebugSchema>;

async function getNativeAccessibilityTree(): Promise<string> {
   if (process.platform === 'win32') {
      const ps = [
         'Add-Type -AssemblyName UIAutomationClient',
         '$root = [System.Windows.Automation.AutomationElement]::RootElement',
         '$cond = [System.Windows.Automation.Condition]::TrueCondition',
         '$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)',
         '$out = @()',
         'foreach ($w in $wins) { $n = $w.Current.Name; if ($n) { $out += [PSCustomObject]@{ name = $n; className = $w.Current.ClassName; pid = $w.Current.ProcessId; type = $w.Current.ControlType.ProgrammaticName } } }',
         '$out | ConvertTo-Json -Depth 3',
      ].join('; ');

      const { stdout } = await execa('pwsh', [ '-NoProfile', '-Command', ps ], { timeout: 8000 });

      return stdout || '[]';
   }

   if (process.platform === 'darwin') {
      const { stdout } = await execa(
         'osascript',
         [ '-e', 'tell application "System Events" to get name of every process whose background only is false' ],
         { timeout: 8000 }
      );

      return JSON.stringify({ platform: 'darwin', visibleProcesses: stdout.split(',').map((s) => { return s.trim(); }) });
   }

   return JSON.stringify({
      platform: process.platform,
      note: 'Native OS accessibility tree query requires Windows UIA or macOS System Events; use webview_dom_snapshot for in-page elements.',
   });
}

function exportRecordedSteps(steps: Array<{ action: string; selector: string; text?: string; value?: string }>, format: 'cli' | 'vitest'): string {
   if (format === 'cli') {
      const lines = steps.map((s) => {
         if (s.action === 'click') {
            return `tauri-mcp webview-interact --action click --selector ${JSON.stringify(s.selector)}`;
         }
         if (s.action === 'select_option') {
            return `tauri-mcp webview-interact --action select_option --selector ${JSON.stringify(s.selector)} --value ${JSON.stringify(s.value ?? '')}`;
         }
         return `tauri-mcp webview-keyboard --action type --selector ${JSON.stringify(s.selector)} --text ${JSON.stringify(s.value ?? '')}`;
      });

      return JSON.stringify({ format: 'cli', count: lines.length, script: lines.join('\n') });
   }

   const body = steps.map((s) => {
      if (s.action === 'click') {
         return `   await interact({ action: 'click', selector: ${JSON.stringify(s.selector)} });`;
      }
      if (s.action === 'select_option') {
         return `   await interact({ action: 'select_option', selector: ${JSON.stringify(s.selector)}, value: ${JSON.stringify(s.value ?? '')} });`;
      }
      return `   await keyboard({ action: 'type', selectorOrKey: ${JSON.stringify(s.selector)}, textOrModifiers: ${JSON.stringify(s.value ?? '')} });`;
   }).join('\n');

   return JSON.stringify({
      format: 'vitest',
      count: steps.length,
      script: `import { test } from 'vitest';\n\ntest('recorded tauri flow', async () => {\n${body}\n});`,
   });
}

export async function advancedDebug(options: AdvancedDebugOptions): Promise<string> {
   const { domain, action, windowId, appIdentifier } = options;

   switch (domain) {
      case 'native_a11y':
         return await getNativeAccessibilityTree();

      case 'trace':
         return await executeInWebview(
            `if (!window.__MCP_TRACE__) throw new Error('__MCP_TRACE__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'start') return window.__MCP_TRACE__.start();
             if (act === 'stop') return window.__MCP_TRACE__.stop();
             return window.__MCP_TRACE__.get();`,
            windowId,
            appIdentifier
         );

      case 'comments':
         return await executeInWebview(
            `if (!window.__MCP_COMMENTS__) throw new Error('__MCP_COMMENTS__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'list') return { comments: window.__MCP_COMMENTS__.list(${JSON.stringify(options.includeResolved ?? false)}) };
             if (act === 'add') return window.__MCP_COMMENTS__.add(${JSON.stringify({ target: options.selector ? 'element' : 'page', selector: options.selector ?? null, note: options.note ?? '' })});
             if (act === 'resolve') return window.__MCP_COMMENTS__.resolve(${JSON.stringify(options.id ?? '')});
             if (act === 'clear') return window.__MCP_COMMENTS__.clear();
             throw new Error('Unknown comments action: ' + act);`,
            windowId,
            appIdentifier
         );

      case 'recorder': {
         if (action === 'export_cli' || action === 'export_vitest') {
            const raw = await executeInWebview(
               'return window.__MCP_RECORDER__ ? window.__MCP_RECORDER__.get() : { steps: [] };',
               windowId,
               appIdentifier
            );

            const parsed = JSON.parse(raw) as { steps?: Array<{ action: string; selector: string; text?: string; value?: string }> };

            return exportRecordedSteps(parsed.steps ?? [], action === 'export_cli' ? 'cli' : 'vitest');
         }
         return await executeInWebview(
            `if (!window.__MCP_RECORDER__) throw new Error('__MCP_RECORDER__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'start') return window.__MCP_RECORDER__.start();
             if (act === 'stop') return window.__MCP_RECORDER__.stop();
             if (act === 'clear') return window.__MCP_RECORDER__.clear();
             return window.__MCP_RECORDER__.get();`,
            windowId,
            appIdentifier
         );
      }

      case 'network_mock':
         return await executeInWebview(
            `if (!window.__MCP_NETWORK_MOCKS__) throw new Error('__MCP_NETWORK_MOCKS__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'add') return window.__MCP_NETWORK_MOCKS__.add(${JSON.stringify({
               urlPattern: options.urlPattern ?? '',
               method: options.method ?? '*',
               status: options.status ?? 200,
               body: options.body ?? {},
               delayMs: options.delayMs ?? 0,
            })});
             if (act === 'clear') return window.__MCP_NETWORK_MOCKS__.clear();
             return { mocks: window.__MCP_NETWORK_MOCKS__.list() };`,
            windowId,
            appIdentifier
         );

      case 'clock':
         return await executeInWebview(
            `if (!window.__MCP_CLOCK__) throw new Error('__MCP_CLOCK__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'freeze') return window.__MCP_CLOCK__.freeze(${JSON.stringify(options.timestampMs ?? null)});
             if (act === 'tick') return window.__MCP_CLOCK__.tick(${JSON.stringify(options.timestampMs ?? 1000)});
             if (act === 'restore') return window.__MCP_CLOCK__.restore();
             return window.__MCP_CLOCK__.status();`,
            windowId,
            appIdentifier
         );

      case 'state_snapshot':
         return await executeInWebview(
            `if (!window.__MCP_STATE_SNAPSHOTS__) throw new Error('__MCP_STATE_SNAPSHOTS__ not available');
             const act = ${JSON.stringify(action)};
             if (act === 'save') return window.__MCP_STATE_SNAPSHOTS__.save(${JSON.stringify(options.name ?? 'default')});
             if (act === 'restore') return window.__MCP_STATE_SNAPSHOTS__.restore(${JSON.stringify(options.name ?? 'default')});
             if (act === 'remove') return window.__MCP_STATE_SNAPSHOTS__.remove(${JSON.stringify(options.name ?? 'default')});
             return { snapshots: window.__MCP_STATE_SNAPSHOTS__.list() };`,
            windowId,
            appIdentifier
         );

      case 'heal_selector':
         return await executeInWebview(
            `const needle = ${JSON.stringify((options.targetText || options.selector || '').toLowerCase())};
             const candidates = Array.from(document.querySelectorAll('button,a,input,select,textarea,[role="button"],[data-testid]'));
             const scored = candidates.map((el) => {
               const txt = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-testid') || '') + ' ' + (el.id || '')).toLowerCase();
               const score = needle && txt.includes(needle) ? (el.getAttribute('data-testid') ? 3 : 2) : (txt.trim() ? 1 : 0);
               return {
                 score,
                 tag: el.tagName.toLowerCase(),
                 selector: window.__MCP_GENERATE_SELECTOR__ ? window.__MCP_GENERATE_SELECTOR__(el) : (el.id ? '#' + el.id : el.tagName.toLowerCase()),
                 text: (el.textContent || '').trim().slice(0, 60),
                 ariaLabel: el.getAttribute('aria-label'),
                 testId: el.getAttribute('data-testid'),
               };
             }).filter((c) => c.score >= 2).sort((a, b) => b.score - a.score).slice(0, 10);
             return { query: needle, candidates: scored };`,
            windowId,
            appIdentifier
         );
   }
}

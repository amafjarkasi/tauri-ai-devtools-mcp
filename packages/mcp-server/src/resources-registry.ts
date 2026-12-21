import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ensureSessionAndConnect } from './driver/plugin-client.js';
import { executeInWebview } from './driver/webview-executor.js';
import { domSnapshot, getConsoleLogs } from './driver/webview-interactions.js';
import { readLogs } from './monitor/logs.js';
import { randomUUID } from 'node:crypto';

export interface McpResourceDefinition {
   uri: string;
   name: string;
   description: string;
   mimeType: string;
   read: () => Promise<string>;
}

const EPHEMERAL_OUTPUT_LIMIT = 50;
const ephemeralOutputs = new Map<string, { content: string; mimeType: string; name: string; createdAt: number }>();

/**
 * Stores a large tool output as an ephemeral resource URI and returns a resource_link block.
 */
export function createResourceLink(name: string, content: string, mimeType = 'text/plain'): {
   type: 'resource_link';
   uri: string;
   name: string;
   mimeType: string;
   description: string;
} {
   const id = randomUUID().slice(0, 8);

   const uri = `tauri://output/${id}`;

   if (ephemeralOutputs.size >= EPHEMERAL_OUTPUT_LIMIT) {
      const oldestKey = ephemeralOutputs.keys().next().value;

      if (oldestKey) {
         ephemeralOutputs.delete(oldestKey);
      }
   }
   ephemeralOutputs.set(uri, { content, mimeType, name, createdAt: Date.now() });

   return {
      type: 'resource_link',
      uri,
      name,
      mimeType,
      description: `Large output (${content.length} chars) stored as resource. Read ${uri} to inspect.`,
   };
}

export const DASHBOARD_UI_URI = 'ui://tauri-mcp/dashboard';

function renderDashboardHtml(): string {
   return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Tauri MCP Dev Dashboard</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 16px; background: #0f172a; color: #e2e8f0; }
  h1 { font-size: 16px; margin: 0 0 12px; display: flex; align-items: center; gap: 8px; }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #0ea5e9; color: #082f49; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 12px; }
  .card h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin: 0 0 8px; }
  pre { margin: 0; font-size: 11px; max-height: 220px; overflow: auto; white-space: pre-wrap; color: #cbd5e1; }
  .meta { font-size: 11px; color: #64748b; margin-top: 10px; }
</style>
</head>
<body>
  <h1>Tauri MCP Dev Dashboard <span class="badge">MCP Apps</span></h1>
  <div class="grid">
    <div class="card"><h2>Live Resources</h2><pre>tauri://app/logs/rust
tauri://app/logs/console
tauri://app/snapshot/accessibility
tauri://app/ipc/stats
tauri://app/ipc/captured
tauri://app/perf/metrics
tauri://app/config/runtime</pre></div>
    <div class="card"><h2>Controls</h2><pre>Use MCP tools:
• capture_debug_bundle
• app_control (reload / devtools / launch_dev)
• network_monitor (fetch / XHR / WS)
• inspect_storage (storage / cookies / paths)
• app_debug_hook (JS + Rust hooks)
• native_mock_and_trigger (dialogs / deep links)</pre></div>
  </div>
  <p class="meta">This interactive widget is exposed via <code>ui://tauri-mcp/dashboard</code> (io.modelcontextprotocol/ui).</p>
</body>
</html>`;
}

export const STATIC_RESOURCES: McpResourceDefinition[] = [
   {
      uri: 'tauri://app/logs/rust',
      name: 'Rust Backend Logs',
      description: 'Live ring buffer of Rust backend logs and captured panics from tauri-plugin-mcp-bridge.',
      mimeType: 'text/plain',
      read: async () => { return readLogs({ source: 'rust', lines: 100 }); },
   },
   {
      uri: 'tauri://app/logs/console',
      name: 'WebView Console Logs',
      description: 'Live ring buffer of JavaScript console logs and unhandled errors from the main webview.',
      mimeType: 'text/plain',
      read: async () => { return getConsoleLogs({ lines: 100 }); },
   },
   {
      uri: 'tauri://app/snapshot/accessibility',
      name: 'Accessibility Tree Snapshot',
      description: 'Compact interactive accessibility tree snapshot of the active Tauri webview.',
      mimeType: 'text/yaml',
      read: async () => { return domSnapshot({ type: 'accessibility', interactiveOnly: true }); },
   },
   {
      uri: 'tauri://app/config/runtime',
      name: 'Tauri Runtime Config',
      description: 'Active Tauri configuration, CSP/security settings, and configured windows.',
      mimeType: 'application/json',
      read: async () => {
         const client = await ensureSessionAndConnect();

         const res = await client.sendCommand({ command: 'app_control', args: { action: 'get_runtime_config' } });

         return JSON.stringify(res.success ? res.data : { error: res.error }, null, 2);
      },
   },
   {
      uri: 'tauri://app/ipc/stats',
      name: 'IPC Latency & Error Stats',
      description: 'Aggregate IPC call counts, error rate, avg/p95/max latency, and top slowest commands.',
      mimeType: 'application/json',
      read: async () => {
         const client = await ensureSessionAndConnect();

         const res = await client.sendCommand({ command: 'get_ipc_stats' });

         return JSON.stringify(res.success ? res.data : { error: res.error }, null, 2);
      },
   },
   {
      uri: 'tauri://app/ipc/captured',
      name: 'Captured IPC Events',
      description: 'Recent captured Tauri IPC command invocations and results.',
      mimeType: 'application/json',
      read: async () => {
         const client = await ensureSessionAndConnect();

         const res = await client.sendCommand({
            command: 'invoke_tauri',
            args: { command: 'plugin:mcp-bridge|get_ipc_events', args: {} },
         });

         return JSON.stringify(res.success ? res.data : { error: res.error }, null, 2);
      },
   },
   {
      uri: 'tauri://app/perf/metrics',
      name: 'WebView Performance Metrics',
      description: 'Live viewport, DOM node count, JS heap (when available), long tasks, and network error count.',
      mimeType: 'application/json',
      read: async () => {
         return executeInWebview('return window.__MCP_GET_PERF_METRICS__ ? window.__MCP_GET_PERF_METRICS__() : null;');
      },
   },
   {
      uri: DASHBOARD_UI_URI,
      name: 'Tauri MCP Dev Dashboard (MCP App)',
      description: 'Interactive inline UI widget (io.modelcontextprotocol/ui) for inspecting Tauri MCP status and resources.',
      mimeType: 'text/html;profile=mcp-app',
      read: async () => { return renderDashboardHtml(); },
   },
];

const RESOURCE_MAP = new Map(STATIC_RESOURCES.map((r) => { return [ r.uri, r ]; }));

export async function readResourceByUri(uri: string): Promise<{ uri: string; mimeType: string; text: string }> {
   const ephemeral = ephemeralOutputs.get(uri);

   if (ephemeral) {
      return { uri, mimeType: ephemeral.mimeType, text: ephemeral.content };
   }
   const def = RESOURCE_MAP.get(uri);

   if (!def) {
      throw new Error(`Resource not found: ${uri}`);
   }
   const text = await def.read();

   return { uri: def.uri, mimeType: def.mimeType, text };
}

/**
 * Tracks active resource subscriptions and pushes notifications/resources/updated
 * when subscribed resources change.
 */
export class ResourceSubscriptionManager {
   private subscriptions = new Set<string>();
   private lastHashes = new Map<string, string>();
   private timer: NodeJS.Timeout | null = null;
   private server: Server;

   constructor(server: Server) {
      this.server = server;
   }

   subscribe(uri: string): void {
      this.subscriptions.add(uri);
      this.ensurePolling();
   }

   unsubscribe(uri: string): void {
      this.subscriptions.delete(uri);
      this.lastHashes.delete(uri);
      if (this.subscriptions.size === 0 && this.timer) {
         clearInterval(this.timer);
         this.timer = null;
      }
   }

   stop(): void {
      if (this.timer) {
         clearInterval(this.timer);
         this.timer = null;
      }
      this.subscriptions.clear();
      this.lastHashes.clear();
   }

   private ensurePolling(): void {
      if (this.timer) {
         return;
      }
      this.timer = setInterval(() => {
         this.poll().catch(() => { /* ignore transient disconnect errors */ });
      }, 3000);
      this.timer.unref();
   }

   private async poll(): Promise<void> {
      for (const uri of this.subscriptions) {
         try {
            const res = await readResourceByUri(uri);

            const digest = `${res.text.length}:${res.text.slice(-128)}`;

            const prev = this.lastHashes.get(uri);

            this.lastHashes.set(uri, digest);
            if (prev !== undefined && prev !== digest) {
               await this.server.notification({
                  method: 'notifications/resources/updated',
                  params: { uri },
               });
            }
         } catch{
            // Ignore resources whose target app is currently disconnected
         }
      }
   }
}

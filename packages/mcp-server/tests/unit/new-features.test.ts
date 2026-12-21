import { describe, it, expect } from 'vitest';
import { TaskManager } from '../../src/tasks-manager.js';
import { createResourceLink, readResourceByUri, STATIC_RESOURCES } from '../../src/resources-registry.js';
import { buildHarFromEvents, comparePngChunks, resolveStackTrace } from '../../src/driver/diagnostics-extra.js';
import { TOOLS, TOOL_MAP } from '../../src/tools-registry.js';

describe('TaskManager (io.modelcontextprotocol/tasks)', () => {
   it('creates, completes, lists, and cancels tasks', async () => {
      const tm = new TaskManager();

      const t = tm.createTask('quick-op', async () => { return { ok: true }; });

      expect(t.status).toBe('working');
      await new Promise((r) => { setTimeout(r, 20); });
      expect(tm.getTask(t.taskId)?.status).toBe('completed');
      expect(tm.listTasks().length).toBeGreaterThan(0);

      const cancellable = tm.createTask('long-op', async () => {
         await new Promise((r) => { setTimeout(r, 500); });
         return 'done';
      });

      const cancelled = tm.cancelTask(cancellable.taskId);

      expect(cancelled?.status).toBe('cancelled');
   });
});

describe('Resources & MCP Apps widget', () => {
   it('exposes static resources including ui://tauri-mcp/dashboard', async () => {
      const uris = STATIC_RESOURCES.map((r) => { return r.uri; });

      expect(uris).toContain('tauri://app/logs/rust');
      expect(uris).toContain('tauri://app/ipc/stats');
      expect(uris).toContain('ui://tauri-mcp/dashboard');

      const html = await readResourceByUri('ui://tauri-mcp/dashboard');

      expect(html.mimeType).toContain('text/html');
      expect(html.text).toContain('Tauri MCP Dev Dashboard');
   });

   it('stores and reads ephemeral resource_link outputs', async () => {
      const link = createResourceLink('big-output', 'hello world payload');

      expect(link.type).toBe('resource_link');
      const fetched = await readResourceByUri(link.uri);

      expect(fetched.text).toBe('hello world payload');
   });
});

describe('diagnostics-extra helpers', () => {
   it('builds valid HAR 1.2 from network events', () => {
      const har = buildHarFromEvents([
         { method: 'GET', url: 'https://api.example.com/items', status: 200, durationMs: 42, timestamp: 1700000000000 },
      ]) as { log: { version: string; entries: Array<{ request: { method: string; url: string } }> } };

      expect(har.log.version).toBe('1.2');
      expect(har.log.entries).toHaveLength(1);
      expect(har.log.entries[0].request.method).toBe('GET');
   });

   it('computes buffer diff percentage accurately', () => {
      const a = Buffer.from('abcdef123456');

      const b = Buffer.from('abcdef123456');

      const c = Buffer.from('zzzzzz123456');

      expect(comparePngChunks(a, b).identical).toBe(true);
      expect(comparePngChunks(a, b).byteDiffPercent).toBe(0);
      expect(comparePngChunks(a, c).identical).toBe(false);
      expect(comparePngChunks(a, c).byteDiffPercent).toBeGreaterThan(0);
   });

   it('parses stack trace frames', async () => {
      const out = await resolveStackTrace('Error: boom\n    at foo (src/app.ts:42:7)');

      expect(out.frames[1].sourceFile).toBe('src/app.ts');
      expect(out.frames[1].line).toBe(42);
      expect(out.frames[1].column).toBe(7);
   });
});

describe('Consolidated MCP tool registry', () => {
   it('registers all new consolidated tools', () => {
      const expected = [
         'app_control',
         'network_monitor',
         'inspect_storage',
         'app_debug_hook',
         'native_mock_and_trigger',
         'capture_debug_bundle',
         'manage_tasks',
         'search_tools',
         'advanced_debug',
         'dev_lab',
         'composite_workflow',
         'session_recorder',
         'dev_accelerator',
         'diagnostics_extra',
      ];

      for (const name of expected) {
         expect(TOOL_MAP.has(name), `Missing tool: ${name}`).toBe(true);
      }
      expect(TOOLS.length).toBeGreaterThanOrEqual(30);
   });
});

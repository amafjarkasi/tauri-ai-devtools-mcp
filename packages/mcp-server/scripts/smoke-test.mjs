import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListTasksResultSchema } from '@modelcontextprotocol/sdk/types.js';
import assert from 'node:assert/strict';

async function runMode(label, args) {
   const transport = new StdioClientTransport({ command: 'node', args });
   const client = new Client({ name: 'smoke-harness', version: '1.0.0' });
   await client.connect(transport);
   try {
      const { tools } = await client.listTools();
      const { resources } = await client.listResources();
      const tasks = await client.request({ method: 'tasks/list', params: {} }, ListTasksResultSchema);
      assert.ok(resources.length >= 8, `${label}: expected >= 8 resources, got ${resources.length}`);
      assert.ok(Array.isArray(tasks.tasks), `${label}: tasks.tasks should be an array`);
      return { tools, resources };
   } finally {
      await client.close();
   }
}

const defaultRun = await runMode('consolidated', [ 'dist/index.js' ]);
assert.equal(defaultRun.tools.length, 12, 'Default mode should expose 12 consolidated tools');

const legacyRun = await runMode('legacy', [ 'dist/index.js', '--legacy-tools' ]);
assert.ok(legacyRun.tools.length >= 33, 'Legacy mode should expose >= 33 tools');

// Verify --read-only and --no-js-eval guards
const roTransport = new StdioClientTransport({ command: 'node', args: [ 'dist/index.js', '--read-only', '--no-js-eval' ] });
const roClient = new Client({ name: 'smoke-guards', version: '1.0.0' });
await roClient.connect(roTransport);
try {
   const blockedJs = await roClient.callTool({ name: 'tauri_eval', arguments: { op: 'js', params: { script: '1+1' } } });
   assert.equal(blockedJs.isError, true, '--no-js-eval should block tauri_eval(js)');
   const blockedWrite = await roClient.callTool({ name: 'tauri_window', arguments: { op: 'app', params: { action: 'reload' } } });
   assert.equal(blockedWrite.isError, true, '--read-only should block tauri_window(app)');
} finally {
   await roClient.close();
}

console.log(`SMOKE PASS: consolidated=${defaultRun.tools.length}, legacy=${legacyRun.tools.length}, resources=${defaultRun.resources.length}, guards=ok`);

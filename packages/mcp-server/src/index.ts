#!/usr/bin/env node
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import { startStdioServer } from './server.js';

/* eslint-disable no-process-exit */

// Read version from package.json
const currentDir = dirname(fileURLToPath(import.meta.url));

const packageJson = JSON.parse(readFileSync(join(currentDir, '..', 'package.json'), 'utf-8'));

const VERSION = packageJson.version as string;

async function main(): Promise<void> {
   const slim = process.argv.includes('--slim') || process.env.TAURI_MCP_SLIM === '1';

   const readOnly = process.argv.includes('--read-only') || process.env.TAURI_MCP_READ_ONLY === '1';

   const noJsEval = process.argv.includes('--no-js-eval') || process.env.TAURI_MCP_NO_JS_EVAL === '1';

   const legacyTools = process.argv.includes('--legacy-tools') || process.env.TAURI_MCP_LEGACY_TOOLS === '1';

   const formatArgIdx = process.argv.indexOf('--format');

   const rawFormat = (formatArgIdx > -1 ? process.argv[formatArgIdx + 1] : process.env.TAURI_MCP_FORMAT) || 'json';

   const outputFormat: 'json' | 'toon' = rawFormat.toLowerCase() === 'toon' ? 'toon' : 'json';

   const compact = process.argv.includes('--compact') || process.env.TAURI_MCP_COMPACT === '1';

   await startStdioServer({
      name: 'mcp-server-tauri',
      version: VERSION,
      slim,
      readOnly,
      noJsEval,
      legacyTools,
      outputFormat,
      compact,
   });
}

main().catch(() => {
   // Don't log errors to stderr - just exit silently
   // The error will be in the MCP response if needed
   process.exit(1);
});

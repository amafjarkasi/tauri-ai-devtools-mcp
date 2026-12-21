import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
   classifyNetworkEvent,
   validateCapabilities,
   checkUpdaterConfig,
} from '../../src/driver/diagnostics-extra.js';

describe('Tauri v2 doctor & diagnostics helpers', () => {
   it('classifies CORS, CSP, asset scope, timeout, and 5xx network errors', () => {
      expect(classifyNetworkEvent({ url: 'https://api.example.com', status: 0, error: 'Failed to fetch' }).category)
         .toBe('CORS_FROM_CUSTOM_PROTOCOL');
      expect(classifyNetworkEvent({ url: 'https://api.example.com', status: 0, error: 'Blocked by Content Security Policy' }).category)
         .toBe('CSP_BLOCKED');
      expect(classifyNetworkEvent({ url: 'asset://localhost/logo.png', status: 403 }).category)
         .toBe('ASSET_SCOPE_DENIED');
      expect(classifyNetworkEvent({ url: 'https://api.example.com', status: 0, error: 'AbortError timeout' }).category)
         .toBe('TIMEOUT');
      expect(classifyNetworkEvent({ url: 'https://api.example.com', status: 502 }).category)
         .toBe('HTTP_5XX');
   });

   it('flags missing core: prefixes and deprecated stronghold plugin', async () => {
      const root = mkdtempSync(join(tmpdir(), 'tauri-cap-test-'));

      try {
         mkdirSync(join(root, 'src-tauri', 'capabilities'), { recursive: true });
         writeFileSync(
            join(root, 'src-tauri', 'tauri.conf.json'),
            JSON.stringify({ app: { security: { csp: null } }, plugins: { updater: { pubkey: 'short', endpoints: [ 'http://insecure.local' ] } } })
         );
         writeFileSync(
            join(root, 'src-tauri', 'Cargo.toml'),
            '[dependencies]\ntauri-plugin-stronghold = "2"\n'
         );
         writeFileSync(
            join(root, 'src-tauri', 'capabilities', 'default.json'),
            JSON.stringify({ identifier: 'default', windows: [ 'main' ], permissions: [ 'path:default' ] })
         );

         const res = await validateCapabilities(root);

         expect(res.ok).toBe(false);
         expect(res.findings.some((f) => { return f.message.includes('core:path:default'); })).toBe(true);
         expect(res.findings.some((f) => { return f.message.includes('deprecated'); })).toBe(true);

         const updater = await checkUpdaterConfig(root);

         expect(updater.configured).toBe(true);
         expect(updater.findings.length).toBeGreaterThanOrEqual(2);
      } finally {
         rmSync(root, { recursive: true, force: true });
      }
   });
});

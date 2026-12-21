import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodePng, decodePng, generatePixelDiffPng } from '../../src/driver/png-diff.js';
import { runBundleAudit } from '../../src/driver/final-additions.js';

describe('PNG pixel diff helper', () => {
   it('round-trips RGBA PNG and detects exact changed pixels', () => {
      const w = 4,
            h = 4;

      const a = new Uint8Array(w * h * 4).fill(255);

      const b = new Uint8Array(w * h * 4).fill(255);

      // Flip 2 pixels in b to black
      b[0] = 0; b[1] = 0; b[2] = 0;
      b[4] = 0; b[5] = 0; b[6] = 0;

      const pngA = encodePng(w, h, a);

      const pngB = encodePng(w, h, b);

      const decoded = decodePng(pngA);

      expect(decoded?.width).toBe(w);
      expect(decoded?.height).toBe(h);

      const diff = generatePixelDiffPng(pngA, pngB);

      expect(diff).not.toBeNull();
      expect(diff!.changedPixels).toBe(2);
      expect(diff!.totalPixels).toBe(16);
      expect(diff!.diffPercent).toBe(12.5);
      // Diff output is itself a valid PNG
      const diffDecoded = decodePng(diff!.diffPng);

      expect(diffDecoded?.width).toBe(w);
      expect(diffDecoded?.rgba[0]).toBe(239); // red highlight
   });
});

describe('Bundle & installer audit', () => {
   it('reports dist assets and installer bundles', async () => {
      const root = mkdtempSync(join(tmpdir(), 'tauri-bundle-test-'));

      try {
         mkdirSync(join(root, 'dist'), { recursive: true });
         mkdirSync(join(root, 'src-tauri', 'target', 'release', 'bundle', 'msi'), { recursive: true });
         writeFileSync(join(root, 'dist', 'index.js'), 'x'.repeat(2048));
         writeFileSync(join(root, 'src-tauri', 'target', 'release', 'bundle', 'msi', 'app.msi'), 'm'.repeat(4096));

         const raw = await runBundleAudit(root);

         const parsed = JSON.parse(raw) as { distFileCount: number; installerCount: number; totalDistKb: number };

         expect(parsed.distFileCount).toBe(1);
         expect(parsed.installerCount).toBe(1);
         expect(parsed.totalDistKb).toBe(2);
      } finally {
         rmSync(root, { recursive: true, force: true });
      }
   });
});

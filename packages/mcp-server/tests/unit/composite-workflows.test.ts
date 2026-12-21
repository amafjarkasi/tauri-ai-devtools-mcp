import { describe, expect, it } from 'vitest';

import { computePerfDelta, type PerfSnapshot } from '../../src/driver/composite-workflows';

describe('computePerfDelta', () => {
   it('reports no impact when metrics are unchanged', () => {
      const before: PerfSnapshot = {
         captured: true,
         webVitals: { inp: 100, lcp: 1000, cls: 0.1, ttfb: 200, fcp: 800 },
         longTaskCount: 2,
         longestTaskMs: 120,
         heapUsedMB: 50,
         domNodeCount: 500,
      };
      const after: PerfSnapshot = { ...before };

      const delta = computePerfDelta(before, after);

      expect(delta.inpMs).toBe(0);
      expect(delta.lcpMs).toBe(0);
      expect(delta.newLongTasks).toBe(0);
      expect(delta.heapGrowthMB).toBe(0);
      expect(delta.domNodeGrowth).toBe(0);
      expect(delta.verdict).toMatch(/No significant performance impact/);
   });

   it('reports a regression when INP and long tasks grow', () => {
      const before: PerfSnapshot = {
         captured: true,
         webVitals: { inp: 100, lcp: 1000, cls: 0.1, ttfb: 200, fcp: 800 },
         longTaskCount: 2,
         longestTaskMs: 120,
         heapUsedMB: 50,
         domNodeCount: 500,
      };
      const after: PerfSnapshot = {
         captured: true,
         webVitals: { inp: 350, lcp: 1000, cls: 0.1, ttfb: 200, fcp: 800 },
         longTaskCount: 4,
         longestTaskMs: 180,
         heapUsedMB: 62,
         domNodeCount: 520,
      };

      const delta = computePerfDelta(before, after);

      expect(delta.inpMs).toBe(250);
      expect(delta.newLongTasks).toBe(2);
      expect(delta.longestTaskMs).toBe(60);
      expect(delta.heapGrowthMB).toBe(12);
      expect(delta.domNodeGrowth).toBe(20);
      expect(delta.verdict).toMatch(/Performance impact/);
      expect(delta.verdict).toMatch(/INP \+250ms/);
   });

   it('notes when metrics are unavailable', () => {
      const delta = computePerfDelta({ captured: false }, { captured: false });

      expect(delta.note).toMatch(/unavailable/i);
   });

   it('handles partial snapshots (missing webVitals)', () => {
      const before: PerfSnapshot = { captured: true, longTaskCount: 1, heapUsedMB: 40, domNodeCount: 100 };
      const after: PerfSnapshot = { captured: true, longTaskCount: 3, heapUsedMB: 45, domNodeCount: 120 };

      const delta = computePerfDelta(before, after);

      expect(delta.inpMs).toBeUndefined();
      expect(delta.newLongTasks).toBe(2);
      expect(delta.heapGrowthMB).toBe(5);
      expect(delta.domNodeGrowth).toBe(20);
   });
});
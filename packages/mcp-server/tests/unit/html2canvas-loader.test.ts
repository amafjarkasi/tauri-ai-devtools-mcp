import { describe, expect, it } from 'vitest';

import { buildScreenshotCaptureScript } from '../../src/driver/scripts/html2canvas-loader.js';

describe('html2canvas screenshot script', () => {
   it('bounds fallback screenshots to the visible viewport', () => {
      const script = buildScreenshotCaptureScript('png', 80);

      // The capture crops to explicit bounds (cropX/cropY/cropW/cropH) so the
      // canvas is not allocated for the full scrollable document.
      expect(script).toContain('x: cropX');
      expect(script).toContain('y: cropY');
      expect(script).toContain('width: cropW');
      expect(script).toContain('height: cropH');
      expect(script).toContain('windowWidth: cropW');
      expect(script).toContain('windowHeight: cropH');
      expect(script).not.toContain('Capture the entire document');
   });

   it('scopes the capture to a single element when a selector is given', () => {
      const script = buildScreenshotCaptureScript('png', 80, '[role="dialog"]');

      expect(script).toContain('resolveAll');
      expect(script).toContain('getBoundingClientRect');
      // The selector is embedded via JSON.stringify, so quotes are escaped.
      expect(script).toContain('role=\\\"dialog\\\"');
   });
});

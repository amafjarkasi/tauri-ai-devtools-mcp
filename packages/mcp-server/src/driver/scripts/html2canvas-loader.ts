/**
 * html2canvas-pro library loader
 *
 * Loads the html2canvas-pro library from node_modules and provides it as a string
 * that can be injected into the webview. html2canvas-pro is a fork of html2canvas
 * that adds support for modern CSS color functions like oklch(), oklab(), lab(),
 * lch(), and color().
 */

import { readFileSync } from 'fs';
import { createRequire } from 'module';

// Use createRequire to resolve the path to html2canvas-pro in node_modules
const require = createRequire(import.meta.url);

let html2canvasProSource: string | null = null;

/** Script ID used for the html2canvas library in the script registry. */
export const HTML2CANVAS_SCRIPT_ID = '__mcp_html2canvas__';

/**
 * Get the html2canvas-pro library source code.
 * Loaded lazily and cached.
 */
export function getHtml2CanvasSource(): string {
   if (html2canvasProSource === null) {
      // Resolve the path to html2canvas-pro.js (UMD build)
      // Note: We use the main entry point since the minified version isn't exported
      const html2canvasProPath = require.resolve('html2canvas-pro');

      html2canvasProSource = readFileSync(html2canvasProPath, 'utf-8')
         // Strip sourceMappingURL to prevent the browser from trying to fetch the
         // .map file relative to the page's base URL (which fails when the app is
         // served under a sub-path like '/some/path/').
         .replace(/\/\/[#@]\s*sourceMappingURL=.*/g, '');
   }

   return html2canvasProSource;
}

export const HTML2CANVAS_RESOLVER_SCRIPT = `
      // Get the html2canvas function (may be on window, self, or globalThis)
      const html2canvasFn = typeof html2canvas !== 'undefined' ? html2canvas :
                           (typeof window !== 'undefined' && window.html2canvas) ? window.html2canvas :
                           (typeof self !== 'undefined' && self.html2canvas) ? self.html2canvas :
                           (typeof globalThis !== 'undefined' && globalThis.html2canvas) ? globalThis.html2canvas : null;

      if (!html2canvasFn) {
         throw new Error('html2canvas not loaded');
      }
`;

export const HTML2CANVAS_OPTIONS_SCRIPT = `{
         backgroundColor: null,
         scale: window.devicePixelRatio || 1,
         logging: false,
         useCORS: true,
         allowTaint: false,
         imageTimeout: 5000,
      }`;

/**
 * Build a script that captures a screenshot using html2canvas.
 * Assumes html2canvas is already loaded (either via script manager or inline).
 *
 * @param selector - Optional CSS selector / ref to scope the capture to a
 *   single element (e.g. a dialog or card) instead of the full viewport.
 */
export function buildScreenshotCaptureScript(
   format: 'png' | 'jpeg',
   quality: number,
   selector?: string
): string {
   // Note: This script is wrapped by executeAsyncInWebview, so we don't need an IIFE
   const targetSelector = selector ? JSON.stringify(selector) : 'null';
   return `
      ${HTML2CANVAS_RESOLVER_SCRIPT}

      // When a selector is given, capture just that element's bounding box;
      // otherwise crop to the visible viewport. Without explicit bounds
      // html2canvas allocates a canvas for the full scrollable document, which
      // is inconsistent with the native implementations and can time out.
      const targetSelector = ${targetSelector};
      let element = document.documentElement;
      let cropX, cropY, cropW, cropH;

      if (targetSelector && window.__MCP__ && window.__MCP__.resolveAll) {
         const matches = window.__MCP__.resolveAll(targetSelector, 'css');
         if (matches.length > 0) {
            element = matches[0];
            const rect = element.getBoundingClientRect();
            cropX = rect.left + (window.scrollX || 0);
            cropY = rect.top + (window.scrollY || 0);
            cropW = Math.max(1, Math.round(rect.width));
            cropH = Math.max(1, Math.round(rect.height));
         }
      }

      if (!element) {
         throw new Error('capture target element is null');
      }

      if (cropW === undefined) {
         const viewportWidth = Math.max(element.clientWidth, window.innerWidth || 0);
         const viewportHeight = Math.max(element.clientHeight, window.innerHeight || 0);
         cropX = window.scrollX || window.pageXOffset || 0;
         cropY = window.scrollY || window.pageYOffset || 0;
         cropW = viewportWidth;
         cropH = viewportHeight;
      }

      // Capture the element (or viewport)
      const canvas = await html2canvasFn(element, {
         ...${HTML2CANVAS_OPTIONS_SCRIPT},
         x: cropX,
         y: cropY,
         width: cropW,
         height: cropH,
         windowWidth: cropW,
         windowHeight: cropH,
         scrollX: cropX,
         scrollY: cropY,
      });
      if (!canvas) {
         throw new Error('html2canvas returned null canvas');
      }

      // Convert to data URL
      const mimeType = '${format}' === 'jpeg' ? 'image/jpeg' : 'image/png';
      const dataUrl = canvas.toDataURL(mimeType, ${quality / 100});

      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
         throw new Error('canvas.toDataURL returned invalid result: ' + (dataUrl ? dataUrl.substring(0, 50) : 'null'));
      }

      return dataUrl;
   `;
}

/**
 * Build a script that injects html2canvas and captures a screenshot.
 * This is the legacy function that inlines the library - kept for fallback.
 */
export function buildScreenshotScript(
   format: 'png' | 'jpeg',
   quality: number,
   selector?: string
): string {
   const html2canvas = getHtml2CanvasSource();

   // Note: This script is wrapped by executeAsyncInWebview, so we don't need an IIFE
   return `
      try {
         // Inject html2canvas if not already present
         // The library uses UMD and may set on globalThis, self, or window
         if (typeof html2canvas === 'undefined') {
            ${html2canvas}
            // After loading, html2canvas should be on globalThis/self/window
         }

         ${buildScreenshotCaptureScript(format, quality, selector)}
      } catch (screenshotError) {
         // Re-throw with more context
         throw new Error('Screenshot capture failed: ' + (screenshotError.message || String(screenshotError)));
      }
   `;
}

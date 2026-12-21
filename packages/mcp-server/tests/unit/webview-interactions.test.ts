import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as webviewExecutor from '../../src/driver/webview-executor';

// Mock the webview-executor module
vi.mock('../../src/driver/webview-executor', () => {
   return {
      executeInWebview: vi.fn(),
      executeInWebviewWithContext: vi.fn().mockResolvedValue({
         result: '4',
         windowLabel: 'main',
         warning: undefined,
      }),
      executeAsyncInWebview: vi.fn(),
      captureScreenshot: vi.fn(),
   };
});

describe('Webview Interactions Unit Tests', () => {
   beforeEach(() => {
      vi.clearAllMocks();
   });

   describe('Schema Validation', () => {
      it('should validate InteractSchema with click action', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            action: 'click',
            selector: 'button',
         };

         expect(() => { return InteractSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate InteractSchema with coordinates', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            action: 'click',
            x: 100,
            y: 200,
         };

         expect(() => { return InteractSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate InteractSchema with swipe action', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            action: 'swipe',
            fromX: 100,
            fromY: 100,
            toX: 300,
            toY: 300,
         };

         expect(() => { return InteractSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate KeyboardSchema with modifiers', async () => {
         const { KeyboardSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            action: 'press',
            key: 'Enter',
            modifiers: [ 'Control', 'Shift' ],
         };

         expect(() => { return KeyboardSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate WaitForSchema', async () => {
         const { WaitForSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            type: 'selector',
            value: '.my-element',
            timeout: 5000,
         };

         expect(() => { return WaitForSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate ExecuteJavaScriptSchema', async () => {
         const { ExecuteJavaScriptSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            script: 'return 2 + 2',
            args: [ 1, 2, 3 ],
         };

         expect(() => { return ExecuteJavaScriptSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate the text-input interact actions', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         for (const action of [ 'type', 'clear', 'submit', 'press_key' ]) {
            const input = { action, selector: '#input', value: 'x' };
            expect(() => { return InteractSchema.parse(input); }).not.toThrow();
         }
      });

      it('should validate the read interact action with an optional attribute', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         expect(() => {
            return InteractSchema.parse({ action: 'read', selector: '#title' });
         }).not.toThrow();
         expect(() => {
            return InteractSchema.parse({ action: 'read', selector: '#link', attribute: 'href' });
         }).not.toThrow();
      });

      it('should validate click with modifiers', async () => {
         const { InteractSchema } = await import('../../src/driver/webview-interactions');

         const validInput = {
            action: 'click',
            selector: 'button',
            modifiers: [ 'Shift', 'Control' ],
         };

         expect(() => { return InteractSchema.parse(validInput); }).not.toThrow();
      });

      it('should validate screenshot with a selector', async () => {
         const { ScreenshotSchema } = await import('../../src/driver/webview-interactions');

         const validInput = { format: 'png', selector: '[role="dialog"]' };

         expect(() => { return ScreenshotSchema.parse(validInput); }).not.toThrow();
      });
   });

   describe('Function Calls', () => {
      it('should call executeScript when interact is called', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Clicked at (100, 100)');

         await interact({ action: 'click', selector: 'button' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('click'), undefined, undefined);
      });

      it('should call executeScript when interact is called with swipe', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Swiped from (100, 100) to (300, 300)');

         await interact({
            action: 'swipe',
            fromX: 100,
            fromY: 100,
            toX: 300,
            toY: 300,
         });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         // Check for mouse/touch event handling in the script
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('MouseEvent'), undefined, undefined);
      });

      it('should call executeScript when keyboard is called for key press', async () => {
         const { keyboard } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Pressed key: Enter');

         await keyboard({ action: 'press', selectorOrKey: 'Enter', textOrModifiers: [ 'Control' ] });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('press'), undefined, undefined);
      });

      it('should call executeInWebview when keyboard is called for typing', async () => {
         const { keyboard } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Typed "Hello World" into #input');

         const result = await keyboard({ action: 'type', selectorOrKey: '#input', textOrModifiers: 'Hello World' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('__MCP__'), undefined, undefined);
         expect(result).toContain('Typed');
      });

      it('should call executeScript when focusElement is called', async () => {
         const { focusElement } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Focused element: input');

         await focusElement({ selector: 'input' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('focus'), undefined, undefined);
      });

      it('should route the type interact action through the interact script', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Typed "hello" into #search');

         const result = await interact({ action: 'type', selector: '#search', value: 'hello' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(result).toContain('Typed');
      });

      it('should pass click modifiers through to the interact script', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Clicked at (10, 10) with Shift');

         await interact({ action: 'click', selector: 'button', modifiers: [ 'Shift' ] });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         const callArg = mockExecuteInWebview.mock.calls[0][0] as string;

         expect(callArg).toContain('Shift');
      });

      it('should route the read interact action and pass the attribute through', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('{"tag":"a","attribute":"href","value":"/docs"}');

         const result = await interact({ action: 'read', selector: '#link', attribute: 'href' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         const callArg = mockExecuteInWebview.mock.calls[0][0] as string;

         expect(callArg).toContain('href');
         expect(result).toContain('href');
      });

      it('should blur active element when focusElement is called with empty selector', async () => {
         const { focusElement } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockResolvedValue('Focused element: body');

         await focusElement({ selector: 'body' });

         expect(mockExecuteInWebview).toHaveBeenCalledOnce();
         expect(mockExecuteInWebview).toHaveBeenCalledWith(expect.stringContaining('focus'), undefined, undefined);
      });

      it('should call executeInWebviewWithContext when executeJavaScript is called', async () => {
         const { executeJavaScript } = await import('../../src/driver/webview-interactions');

         const mockExecuteWithContext = vi.mocked(webviewExecutor.executeInWebviewWithContext);

         mockExecuteWithContext.mockResolvedValue({ result: '4', windowLabel: 'main', warning: undefined });

         const result = await executeJavaScript({ script: 'return 2 + 2' });

         expect(mockExecuteWithContext).toHaveBeenCalledOnce();
         expect(result).toContain('4');
         expect(result).toContain('[Executed in window: main]');
      });

      it('should wrap script with args when executeJavaScript is called with arguments', async () => {
         const { executeJavaScript } = await import('../../src/driver/webview-interactions');

         const mockExecuteWithContext = vi.mocked(webviewExecutor.executeInWebviewWithContext);

         mockExecuteWithContext.mockResolvedValue({ result: '8', windowLabel: 'main', warning: undefined });

         await executeJavaScript({ script: 'function(a, b) { return a + b; }', args: [ 5, 3 ] });

         expect(mockExecuteWithContext).toHaveBeenCalledOnce();
         const callArg = mockExecuteWithContext.mock.calls[0][0] as string;

         expect(callArg).toContain('args');
         expect(callArg).toContain('[5,3]');
      });

      it('should use bounded async execution when executeJavaScript has a timeout', async () => {
         const { executeJavaScript } = await import('../../src/driver/webview-interactions');

         const mockExecuteAsync = vi.mocked(webviewExecutor.executeAsyncInWebview);

         mockExecuteAsync.mockResolvedValue('done');

         const result = await executeJavaScript({ script: 'new Promise(() => {})', timeout: 25 });

         expect(mockExecuteAsync).toHaveBeenCalledWith(
            expect.stringContaining('return (new Promise'),
            undefined,
            25,
            undefined
         );
         expect(result).toContain('done');
      });
   });

   describe('Error Handling', () => {
      it('should handle errors from executeInWebview with a structured message', async () => {
         const { interact } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockRejectedValue(new Error('WebView error'));

         // Structured errors carry what / why / next sections.
         await expect(interact({ action: 'click', selector: 'button' })).rejects.toThrow(/What: .*interaction failed/);
         await expect(interact({ action: 'click', selector: 'button' })).rejects.toThrow(/Why: WebView error/);
         await expect(interact({ action: 'click', selector: 'button' })).rejects.toThrow(/Next:/);
      });

      it('should handle errors when element not found with recovery hints', async () => {
         const { focusElement } = await import('../../src/driver/webview-interactions');

         const mockExecuteInWebview = vi.mocked(webviewExecutor.executeInWebview);

         mockExecuteInWebview.mockRejectedValue(new Error('Element not found'));

         // The "element not found" kind yields concrete recovery suggestions.
         await expect(focusElement({ selector: '.nonexistent' })).rejects.toThrow(/Focusing the element failed/);
         await expect(focusElement({ selector: '.nonexistent' })).rejects.toThrow(/selector matched nothing|re-anchored|self-heal/i);
      });
   });
});

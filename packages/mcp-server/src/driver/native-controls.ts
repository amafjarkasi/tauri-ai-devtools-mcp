import { z } from 'zod';
import { execa } from 'execa';
import { ensureSessionAndConnect } from './plugin-client.js';

export const NativeControlSchema = z.object({
   action: z.enum([
      'dialog_mock_set', 'dialog_mock_list', 'dialog_mock_clear',
      'deep_link', 'menu_event', 'tray_event',
      'single_instance', 'global_shortcut', 'updater_mock',
      'clipboard_read', 'clipboard_write',
   ]).describe('Native OS mocking or trigger action.'),
   dialogKind: z.enum([ 'open', 'save', 'ask', 'confirm', 'message' ]).optional()
      .describe('Dialog kind (for dialog_mock_set / optional for dialog_mock_clear)'),
   response: z.unknown().optional().describe('Mock response value (for dialog_mock_set)'),
   persistent: z.boolean().optional().default(false)
      .describe('If true, mock stays active across multiple calls (for dialog_mock_set)'),
   url: z.string().optional().describe('Deep link URL (for deep_link)'),
   id: z.string().optional().describe('Menu or tray item ID (for menu_event / tray_event)'),
   eventType: z.string().optional().describe('Tray event type e.g. click, double-click (for tray_event)'),
   shortcut: z.string().optional().describe('Global shortcut string e.g. CommandOrControl+Shift+K'),
   args: z.array(z.string()).optional().describe('Simulated CLI args (for single_instance)'),
   updaterState: z.enum([ 'available', 'progress', 'invalid_signature', 'error', 'up_to_date' ]).optional()
      .describe('Simulated updater state (for updater_mock)'),
   text: z.string().optional().describe('Text to write to system clipboard (for clipboard_write)'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type NativeControlOptions = z.infer<typeof NativeControlSchema>;

async function readClipboard(): Promise<string> {
   if (process.platform === 'win32') {
      const { stdout } = await execa('pwsh', [ '-NoProfile', '-Command', 'Get-Clipboard -Raw' ], { timeout: 5000 });

      return stdout;
   }
   if (process.platform === 'darwin') {
      const { stdout } = await execa('pbpaste', [], { timeout: 5000 });

      return stdout;
   }
   const { stdout } = await execa('xclip', [ '-o', '-selection', 'clipboard' ], { timeout: 5000 });

   return stdout;
}

async function writeClipboard(text: string): Promise<void> {
   if (process.platform === 'win32') {
      await execa('pwsh', [ '-NoProfile', '-Command', 'Set-Clipboard -Value $input' ], { input: text, timeout: 5000 });
      return;
   }
   if (process.platform === 'darwin') {
      await execa('pbcopy', [], { input: text, timeout: 5000 });
      return;
   }
   await execa('xclip', [ '-selection', 'clipboard' ], { input: text, timeout: 5000 });
}

export async function nativeControl(options: NativeControlOptions): Promise<string> {
   const { action, dialogKind, response, persistent, url, id, eventType, shortcut, args, updaterState, text, appIdentifier } = options;

   if (action === 'clipboard_read') {
      const content = await readClipboard();

      return JSON.stringify({ clipboard: content });
   }

   if (action === 'clipboard_write') {
      if (text === undefined) {
         throw new Error('text is required for clipboard_write');
      }
      await writeClipboard(text);
      return JSON.stringify({ written: true, length: text.length });
   }

   const client = await ensureSessionAndConnect(appIdentifier);

   if (action === 'dialog_mock_set' || action === 'dialog_mock_list' || action === 'dialog_mock_clear') {
      const subAction = action.replace('dialog_mock_', '');

      const res = await client.sendCommand({
         command: 'dialog_mock',
         args: { action: subAction, kind: dialogKind, response, persistent },
      });

      if (!res.success) {
         throw new Error(res.error || `${action} failed`);
      }
      return JSON.stringify(res.data);
   }

   const res = await client.sendCommand({
      command: 'native_trigger',
      args: {
         kind: action,
         payload: { url, id, eventType, shortcut, args, state: updaterState },
      },
   });

   if (!res.success) {
      throw new Error(res.error || `${action} failed`);
   }
   return JSON.stringify(res.data);
}

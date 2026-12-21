import { z } from 'zod';
import { spawn, type ChildProcess } from 'node:child_process';
import { ensureSessionAndConnect } from './plugin-client.js';
import { executeInWebview } from './webview-executor.js';

export const AppControlSchema = z.object({
   action: z.enum([
      'navigate', 'back', 'forward', 'reload', 'hard_reload',
      'clear_browsing_data', 'devtools_open', 'devtools_close', 'devtools_status',
      'restart', 'exit',
      'launch_dev', 'stop_dev', 'dev_status', 'dev_logs',
   ]).describe('Lifecycle, navigation, DevTools, or dev-server action.'),
   url: z.string().optional().describe('Target URL (for "navigate")'),
   windowId: z.string().optional().describe('Window label to target (defaults to "main")'),
   code: z.number().int().optional().describe('Exit code (for "exit", default 0)'),
   cwd: z.string().optional().describe('Project directory (for "launch_dev")'),
   command: z.string().optional().describe('Dev command to run (for "launch_dev", default "npm run tauri dev")'),
   lines: z.number().int().positive().optional().default(100).describe('Number of tail log lines (for "dev_logs")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID to target. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export type AppControlOptions = z.infer<typeof AppControlSchema>;

interface ManagedDevProcess {
   proc: ChildProcess;
   command: string;
   cwd: string;
   startedAt: number;
   logs: string[];
   exited: boolean;
   exitCode: number | null;
}

const MAX_DEV_LOG_LINES = 500;
let activeDevProcess: ManagedDevProcess | null = null;

function appendDevLog(entry: ManagedDevProcess, chunk: string): void {
   const lines = chunk.split(/\r?\n/);

   for (const line of lines) {
      if (!line) {
         continue;
      }
      if (entry.logs.length >= MAX_DEV_LOG_LINES) {
         entry.logs.shift();
      }
      entry.logs.push(line);
   }
}

export async function appControl(options: AppControlOptions): Promise<string> {
   const { action, url, windowId, code, cwd, command, lines = 100, appIdentifier } = options;

   switch (action) {
      case 'launch_dev': {
         if (activeDevProcess && !activeDevProcess.exited) {
            return JSON.stringify({
               alreadyRunning: true,
               pid: activeDevProcess.proc.pid,
               command: activeDevProcess.command,
               cwd: activeDevProcess.cwd,
               startedAt: new Date(activeDevProcess.startedAt).toISOString(),
            });
         }
         const devCmd = command || 'npm run tauri dev';

         const devCwd = cwd || process.cwd();

         const proc = spawn(devCmd, {
            cwd: devCwd,
            shell: true,
            stdio: [ 'ignore', 'pipe', 'pipe' ],
         });

         const entry: ManagedDevProcess = {
            proc,
            command: devCmd,
            cwd: devCwd,
            startedAt: Date.now(),
            logs: [],
            exited: false,
            exitCode: null,
         };

         proc.stdout?.on('data', (d) => { appendDevLog(entry, String(d)); });
         proc.stderr?.on('data', (d) => { appendDevLog(entry, String(d)); });
         proc.on('exit', (exitCode) => {
            entry.exited = true;
            entry.exitCode = exitCode;
         });

         activeDevProcess = entry;
         return JSON.stringify({
            started: true,
            pid: proc.pid,
            command: devCmd,
            cwd: devCwd,
         });
      }

      case 'stop_dev': {
         if (!activeDevProcess || activeDevProcess.exited) {
            return JSON.stringify({ stopped: false, message: 'No active dev process' });
         }
         const pid = activeDevProcess.proc.pid;

         if (process.platform === 'win32' && pid) {
            spawn('taskkill', [ '/pid', String(pid), '/T', '/F' ]);
         } else {
            activeDevProcess.proc.kill('SIGTERM');
         }
         activeDevProcess.exited = true;
         return JSON.stringify({ stopped: true, pid });
      }

      case 'dev_status': {
         if (!activeDevProcess) {
            return JSON.stringify({ running: false });
         }
         return JSON.stringify({
            running: !activeDevProcess.exited,
            pid: activeDevProcess.proc.pid,
            command: activeDevProcess.command,
            cwd: activeDevProcess.cwd,
            startedAt: new Date(activeDevProcess.startedAt).toISOString(),
            exitCode: activeDevProcess.exitCode,
            logLineCount: activeDevProcess.logs.length,
         });
      }

      case 'dev_logs': {
         if (!activeDevProcess) {
            return 'No dev process has been launched by app_control.';
         }
         const tail = activeDevProcess.logs.slice(-lines);

         return tail.join('\n') || '(no output yet)';
      }

      case 'back': {
         await executeInWebview('window.history.back(); return true;', windowId, appIdentifier);
         return JSON.stringify({ action: 'back', windowId: windowId ?? 'main' });
      }

      case 'forward': {
         await executeInWebview('window.history.forward(); return true;', windowId, appIdentifier);
         return JSON.stringify({ action: 'forward', windowId: windowId ?? 'main' });
      }

      case 'reload':
      case 'hard_reload': {
         const script = action === 'hard_reload'
            ? 'window.location.href = window.location.href; return true;'
            : 'window.location.reload(); return true;';

         await executeInWebview(script, windowId, appIdentifier);
         return JSON.stringify({ action, windowId: windowId ?? 'main' });
      }

      default: {
         const client = await ensureSessionAndConnect(appIdentifier);

         const response = await client.sendCommand({
            command: 'app_control',
            args: { action, url, windowId, code },
         });

         if (!response.success) {
            throw new Error(response.error || `app_control action "${action}" failed`);
         }
         return JSON.stringify(response.data);
      }
   }
}

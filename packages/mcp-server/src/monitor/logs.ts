import { z } from 'zod';
import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getConsoleLogs } from '../driver/webview-interactions.js';
import { ensureSessionAndConnect } from '../driver/plugin-client.js';

/**
 * Find the adb executable path. Checks environment variables first, then common
 * installation locations on macOS, Linux, and Windows. This is necessary because
 * MCP servers often run without ANDROID_HOME set (e.g., global npm installs).
 */
function findAdbPath(): string {
   // Check environment variables first
   // eslint-disable-next-line no-process-env
   const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;

   if (androidHome) {
      const envPath = join(androidHome, 'platform-tools', 'adb');

      if (existsSync(envPath)) {
         return envPath;
      }
   }

   // Common installation locations to check
   const home = homedir();

   const commonPaths = [
      // macOS - Android Studio default
      join(home, 'Library', 'Android', 'sdk', 'platform-tools', 'adb'),
      // Linux - Android Studio default
      join(home, 'Android', 'Sdk', 'platform-tools', 'adb'),
      // Linux - alternative location
      join(home, 'android-sdk', 'platform-tools', 'adb'),
      // Windows - Android Studio default
      join(home, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
      // Homebrew on macOS
      '/opt/homebrew/bin/adb',
      '/usr/local/bin/adb',
      // Linux system-wide
      '/usr/bin/adb',
   ];

   for (const adbPath of commonPaths) {
      if (existsSync(adbPath)) {
         return adbPath;
      }
   }

   // Fall back to PATH (will fail if not in PATH, but gives a clear error)
   return 'adb';
}

export const ReadLogsSchema = z.object({
   source: z.enum([ 'console', 'rust', 'all', 'android', 'ios', 'system' ])
      .describe('Log source: "console" for webview JS logs, "rust" for Rust backend logs/panics, "all" for merged JS+Rust timeline, "android" for logcat, "ios" for simulator, "system" for desktop OS logs'),
   lines: z.number().int().positive().default(50),
   level: z.enum([ 'log', 'debug', 'info', 'warn', 'error' ]).optional()
      .describe('Only return entries at this console level.'),
   maxChars: z.number().int().min(500).max(100000).optional().default(20000)
      .describe('Maximum characters in the response. Entries are truncated and the oldest are dropped to fit.'),
   maxCharsPerEntry: z.number().int().min(100).max(20000).optional().default(2000)
      .describe('Maximum characters kept from each log entry.'),
   filter: z.string().optional().describe('Regex or keyword to filter logs'),
   since: z.string().optional().describe('ISO timestamp to filter logs since (e.g. 2023-10-27T10:00:00Z)'),
   windowId: z.string().optional().describe('Window label for console logs (defaults to "main")'),
   appIdentifier: z.union([ z.string(), z.number() ]).optional().describe(
      'App port or bundle ID for console logs. Defaults to the only connected app or the default app if multiple are connected.'
   ),
});

export interface ReadLogsOptions {
   source: 'console' | 'rust' | 'all' | 'android' | 'ios' | 'system';
   lines?: number;
   level?: 'log' | 'debug' | 'info' | 'warn' | 'error';
   maxChars?: number;
   maxCharsPerEntry?: number;
   filter?: string;
   since?: string;
   windowId?: string;
   appIdentifier?: string | number;
}

function compactDuplicateLines(text: string): string {
   const lines = text.split('\n');

   if (lines.length < 2) {
      return text;
   }
   const out: string[] = [];

   let prev = lines[0],
       count = 1;

   for (let i = 1; i < lines.length; i++) {
      if (lines[i] === prev) {
         count++;
      } else {
         out.push(count > 1 ? `${prev} (×${count})` : prev);
         prev = lines[i];
         count = 1;
      }
   }
   out.push(count > 1 ? `${prev} (×${count})` : prev);
   return out.join('\n');
}

export async function readLogs(options: ReadLogsOptions): Promise<string> {
   const { source, lines = 50, level, maxChars = 20000, maxCharsPerEntry = 2000, filter, since, windowId, appIdentifier } = options;

   try {
      let output = '';

      // Handle console logs (webview JS logs)
      if (source === 'console') {
         return await getConsoleLogs({ lines, level, maxChars, maxCharsPerEntry, filter, since, windowId, appIdentifier });
      }

      // Handle Rust backend logs (from bridge ring buffer + panic hook)
      if (source === 'rust') {
         const client = await ensureSessionAndConnect(appIdentifier);

         const sinceMs = since ? new Date(since).getTime() : undefined;

         const response = await client.sendCommand({
            command: 'get_rust_logs',
            args: {
               level,
               filter,
               since: Number.isFinite(sinceMs) ? sinceMs : undefined,
               limit: lines,
            },
         });

         if (!response.success) {
            return `Error reading rust logs: ${response.error || 'Unknown error'}`;
         }

         const data = response.data as { entries?: Array<{ timestamp: number; level: string; target: string; message: string }>; total?: number };

         const entries = data?.entries ?? [];

         if (entries.length === 0) {
            return `No Rust logs matching filters (buffer total: ${data?.total ?? 0})`;
         }

         output = entries
            .map((e) => {
               const ts = new Date(e.timestamp).toISOString();

               return `${ts} [RUST][${e.target}][${e.level.toUpperCase()}] ${e.message}`;
            })
            .join('\n');
      } else if (source === 'all') {
         // Merged chronological view of JS console + Rust backend logs
         const [ jsOut, rustOut ] = await Promise.all([
            getConsoleLogs({ lines, level, maxChars, maxCharsPerEntry, filter, since, windowId, appIdentifier })
               .catch((e) => { return `[JS log error] ${String(e)}`; }),
            readLogs({ source: 'rust', lines, level, maxChars, maxCharsPerEntry, filter, since, windowId, appIdentifier })
               .catch((e) => { return `[Rust log error] ${String(e)}`; }),
         ]);

         return `=== WebView Console Logs ===\n${jsOut}\n\n=== Rust Backend Logs ===\n${rustOut}`;
      } else if (source === 'android') {
         const adbPath = findAdbPath();

         const args = [ 'logcat', '-d' ];

         if (since) {
            // adb logcat -T expects "MM-DD HH:MM:SS.mmm"
            const date = new Date(since);

            const month = (date.getMonth() + 1).toString().padStart(2, '0');

            const day = date.getDate().toString().padStart(2, '0');

            const hours = date.getHours().toString().padStart(2, '0');

            const minutes = date.getMinutes().toString().padStart(2, '0');

            const seconds = date.getSeconds().toString().padStart(2, '0');

            const ms = date.getMilliseconds().toString().padStart(3, '0');

            const adbTime = `${month}-${day} ${hours}:${minutes}:${seconds}.${ms}`;

            args.push('-T', adbTime);
         } else {
            args.push('-t', lines.toString());
         }

         const { stdout } = await execa(adbPath, args, { timeout: 10000 });

         output = stdout;
      } else if (source === 'ios') {
      // iOS / macOS
         const args = [ 'log', 'show', '--style', 'syslog' ];

         if (source === 'ios') {
            args.unshift('xcrun', 'simctl', 'spawn', 'booted');
         }

         if (since) {
            // log show --start "YYYY-MM-DD HH:MM:SS"
            // It accepts ISO-like formats too usually, but let's be safe with
            // local time format if possible
            // Actually 'log show' on macOS is picky. ISO 8601 works in recent versions.
            args.push('--start', since);
         } else {
            // Default to last 1m if no since provided, as 'lines' isn't
            // directly supported by log show time window
            args.push('--last', '1m');
         }

         try {
            const { stdout } = await execa(args[0], args.slice(1));

            // We still apply line limit manually if we didn't use -t (adb)
            let outLines = stdout.split('\n');

            if (!since) {
               outLines = outLines.slice(-lines);
            }
            output = outLines.join('\n');
         } catch(e) {
            return `Error reading logs: ${e}`;
         }
      } else {
         // Cross-platform system logs: macOS (`log show`), Windows (PowerShell Get-WinEvent), Linux (`journalctl`)
         try {
            if (process.platform === 'win32') {
               const psScript =
                  `Get-WinEvent -LogName Application -MaxEvents ${Math.min(lines, 200)} -ErrorAction SilentlyContinue ` +
                  '| Sort-Object TimeCreated | ForEach-Object { "$($_.TimeCreated.ToString(\'o\')) [$($_.LevelDisplayName)] [$($_.ProviderName)] $($_.Message -replace \'\\r?\\n\', \' \')" }';

               const { stdout } = await execa('pwsh', [ '-NoProfile', '-Command', psScript ], { timeout: 10000 });

               output = stdout;
            } else if (process.platform === 'linux') {
               const args = [ '-n', lines.toString(), '--no-pager', '-o', 'short-iso' ];

               if (since) {
                  args.push('--since', since);
               }
               const { stdout } = await execa('journalctl', args, { timeout: 10000 });

               output = stdout;
            } else {
               const args = [ 'log', 'show', '--style', 'syslog' ];

               if (since) {
                  args.push('--start', since);
               } else {
                  args.push('--last', '1m');
               }
               const { stdout } = await execa('log', args.slice(1));

               let outLines = stdout.split('\n');

               if (!since) {
                  outLines = outLines.slice(-lines);
               }
               output = outLines.join('\n');
            }
         } catch(e) {
            return `Error reading system logs: ${e}`;
         }
      }

      // Apply level filter
      if (level) {
         const levelPrefix = `[ ${level.toUpperCase()} ]`;

         output = output.split('\n').filter((line) => { return line.includes(levelPrefix); }).join('\n');
      }

      // Apply regex filter
      if (filter) {
         try {
            const regex = new RegExp(filter, 'i');

            output = output.split('\n').filter((line) => { return regex.test(line); }).join('\n');
         } catch(e) {
            return `Invalid filter regex: ${e}`;
         }
      }

      // Apply character budget
      const outputLines = output.split('\n');

      let budget = maxChars,
          dropped = 0;

      const finalLines = [];

      for (let i = outputLines.length - 1; i >= 0; i--) {
         let line = outputLines[i];

         if (line.length > maxCharsPerEntry) {
            line = line.slice(0, maxCharsPerEntry) + '…[' + (line.length - maxCharsPerEntry) + ' more chars]';
         }
         if (line.length > budget) {
            dropped = i + 1;
            break;
         }
         budget -= line.length + 1; // +1 for newline
         finalLines.unshift(line);
      }

      if (dropped > 0) {
         finalLines.unshift(
            '[ ' + dropped + ' older entries dropped to fit maxChars=' + maxChars +
            '. Narrow with level, filter, or since. ]'
         );
      }

      return compactDuplicateLines(finalLines.join('\n'));
   } catch(error) {
      return `Error reading logs: ${error}`;
   }
}

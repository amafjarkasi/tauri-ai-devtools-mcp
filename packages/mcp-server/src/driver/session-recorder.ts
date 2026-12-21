import { z } from 'zod';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execa } from 'execa';
import { executeInWebview, captureScreenshot } from './webview-executor.js';

export const SessionRecorderSchema = z.object({
   layer: z.enum([ 'keyframes', 'dom_replay', 'video' ])
      .describe('Recording layer: "keyframes" (AI storyboard), "dom_replay" (rrweb-style mutation stream), or "video" (.webm clip).'),
   action: z.string().describe(
      'Action for layer: ' +
      'keyframes(capture|list|clear|storyboard_html), ' +
      'dom_replay(start|stop|get|search|clear|export_json), ' +
      'video(start|stop|status|save_webm|check_ffmpeg).'
   ),
   label: z.string().optional().describe('Optional action label (for keyframes.capture)'),
   query: z.string().optional().describe('Search substring (for dom_replay.search)'),
   limit: z.number().int().positive().optional().default(100).describe('Max replay events to return'),
   filePath: z.string().optional().describe('Output path (for storyboard_html, export_json, or video.save_webm)'),
   windowId: z.string().optional(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

export type SessionRecorderOptions = z.infer<typeof SessionRecorderSchema>;

interface KeyframeEntry {
   index: number;
   timestamp: string;
   label: string;
   mimeType: string;
   data: string;
}

const MAX_KEYFRAMES = 30;
let keyframes: KeyframeEntry[] = [];

function buildStoryboardHtml(frames: KeyframeEntry[]): string {
   const cards = frames.map((f) => {
      return `<figure style="margin:0;background:#1e293b;border:1px solid #334155;border-radius:8px;overflow:hidden;">
         <img src="data:${f.mimeType};base64,${f.data}" style="width:100%;display:block;" alt="${f.label}" />
         <figcaption style="padding:6px 8px;font:11px/1.3 ui-monospace,monospace;color:#cbd5e1;">
            #${f.index} · ${f.timestamp} · ${f.label}
         </figcaption>
      </figure>`;
   }).join('\n');

   return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Tauri Keyframe Storyboard</title></head>
<body style="margin:0;padding:16px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;">
  <h1 style="font-size:16px;margin:0 0 12px;">Tauri Session Keyframe Storyboard (${frames.length} frames)</h1>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;">
    ${cards}
  </div>
</body>
</html>`;
}

export async function sessionRecorder(options: SessionRecorderOptions): Promise<string> {
   const { layer, action, label, query, limit = 100, filePath, windowId, appIdentifier } = options;

   if (layer === 'keyframes') {
      if (action === 'capture') {
         const shot = await captureScreenshot({ format: 'jpeg', quality: 65, maxWidth: 960, windowId, appIdentifier });

         const img = shot.content.find((c) => { return c.type === 'image'; });

         if (!img || img.type !== 'image') {
            throw new Error('Keyframe capture failed: no image returned');
         }
         if (keyframes.length >= MAX_KEYFRAMES) {
            keyframes.shift();
         }
         const entry: KeyframeEntry = {
            index: keyframes.length + 1,
            timestamp: new Date().toISOString(),
            label: label || `frame-${keyframes.length + 1}`,
            mimeType: img.mimeType,
            data: img.data,
         };

         keyframes.push(entry);
         return JSON.stringify({ captured: true, index: entry.index, label: entry.label, totalKeyframes: keyframes.length });
      }
      if (action === 'clear') {
         const count = keyframes.length;

         keyframes = [];
         return JSON.stringify({ cleared: count });
      }
      if (action === 'storyboard_html') {
         const html = buildStoryboardHtml(keyframes);

         if (filePath) {
            const resolved = resolve(filePath);

            await writeFile(resolved, html, 'utf-8');
            return JSON.stringify({ saved: true, filePath: resolved, frameCount: keyframes.length });
         }
         return JSON.stringify({ frameCount: keyframes.length, html });
      }
      return JSON.stringify({
         totalKeyframes: keyframes.length,
         frames: keyframes.map((f) => { return { index: f.index, timestamp: f.timestamp, label: f.label, mimeType: f.mimeType }; }),
      });
   }

   if (layer === 'dom_replay') {
      if (action === 'export_json') {
         const raw = await executeInWebview(
            `return window.__MCP_SESSION_REPLAY__ ? window.__MCP_SESSION_REPLAY__.get(${JSON.stringify(limit)}) : { events: [] };`,
            windowId,
            appIdentifier
         );

         if (filePath) {
            const resolved = resolve(filePath);

            await writeFile(resolved, raw, 'utf-8');
            return JSON.stringify({ saved: true, filePath: resolved });
         }
         return raw;
      }
      return await executeInWebview(
         `if (!window.__MCP_SESSION_REPLAY__) throw new Error('__MCP_SESSION_REPLAY__ not available');
          const act = ${JSON.stringify(action)};
          if (act === 'start') return window.__MCP_SESSION_REPLAY__.start();
          if (act === 'stop') return window.__MCP_SESSION_REPLAY__.stop();
          if (act === 'clear') return window.__MCP_SESSION_REPLAY__.clear();
          if (act === 'search') return window.__MCP_SESSION_REPLAY__.search(${JSON.stringify(query ?? '')});
          return window.__MCP_SESSION_REPLAY__.get(${JSON.stringify(limit)});`,
         windowId,
         appIdentifier
      );
   }

   // layer === 'video'
   if (action === 'check_ffmpeg') {
      try {
         const { stdout } = await execa('ffmpeg', [ '-version' ], { timeout: 5000 });

         return JSON.stringify({ available: true, version: stdout.split(/\r?\n/)[0] });
      } catch{
         return JSON.stringify({ available: false, note: 'ffmpeg not found on PATH; MediaRecorder .webm capture still works in-webview.' });
      }
   }

   if (action === 'stop' || action === 'save_webm') {
      const raw = await executeInWebview(
         'if (!window.__MCP_VIDEO_RECORDER__) throw new Error("__MCP_VIDEO_RECORDER__ not available"); return await window.__MCP_VIDEO_RECORDER__.stop();',
         windowId,
         appIdentifier
      );

      if (action === 'save_webm' && filePath) {
         const parsed = JSON.parse(raw) as { dataUrl?: string; mimeType?: string; byteSize?: number };

         if (!parsed.dataUrl) {
            return raw;
         }
         const base64 = parsed.dataUrl.split(',')[1] || '';

         const resolved = resolve(filePath);

         await writeFile(resolved, Buffer.from(base64, 'base64'));
         return JSON.stringify({ saved: true, filePath: resolved, mimeType: parsed.mimeType, byteSize: parsed.byteSize });
      }
      return raw;
   }

   return await executeInWebview(
      `if (!window.__MCP_VIDEO_RECORDER__) throw new Error('__MCP_VIDEO_RECORDER__ not available');
       if (${JSON.stringify(action)} === 'start') return await window.__MCP_VIDEO_RECORDER__.start();
       return window.__MCP_VIDEO_RECORDER__.status();`,
      windowId,
      appIdentifier
   );
}

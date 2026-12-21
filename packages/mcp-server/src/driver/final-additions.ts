import { z } from 'zod';
import { readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execa } from 'execa';
import { executeInWebview } from './webview-executor.js';

export const FinalAdditionsSchema = z.object({
   op: z.enum([ 'bundle_audit', 'a11y_audit', 'mobile' ]),
   projectDir: z.string().optional(),
   mobileAction: z.enum([ 'adb_reverse', 'adb_clear_data', 'adb_devices', 'ios_list' ]).optional().default('adb_devices'),
   packageId: z.string().optional(),
   port: z.number().int().positive().optional().default(9223),
   windowId: z.string().optional(),
   appIdentifier: z.union([ z.string(), z.number() ]).optional(),
});

async function walkFiles(dir: string, acc: Array<{ path: string; bytes: number }> = []): Promise<Array<{ path: string; bytes: number }>> {
   if (!existsSync(dir)) {
      return acc;
   }
   const entries = await readdir(dir, { withFileTypes: true });

   for (const e of entries) {
      const full = join(dir, e.name);

      if (e.isDirectory()) {
         await walkFiles(full, acc);
      } else if (e.isFile()) {
         const st = await stat(full);

         acc.push({ path: full, bytes: st.size });
      }
   }
   return acc;
}

export async function runBundleAudit(projectDir: string): Promise<string> {
   const root = resolve(projectDir);

   const distFiles = await walkFiles(join(root, 'dist'));

   const bundleFiles = await walkFiles(join(root, 'src-tauri', 'target', 'release', 'bundle'));

   const topAssets = distFiles
      .sort((a, b) => { return b.bytes - a.bytes; })
      .slice(0, 10)
      .map((f) => { return { file: f.path.replace(root, '').replace(/^[\\/]/, ''), kb: Number((f.bytes / 1024).toFixed(1)) }; });

   const installers = bundleFiles
      .sort((a, b) => { return b.bytes - a.bytes; })
      .slice(0, 10)
      .map((f) => { return { file: f.path.replace(root, '').replace(/^[\\/]/, ''), mb: Number((f.bytes / (1024 * 1024)).toFixed(2)) }; });

   const totalDistKb = Number((distFiles.reduce((s, f) => { return s + f.bytes; }, 0) / 1024).toFixed(1));

   return JSON.stringify({
      projectDir: root,
      distFileCount: distFiles.length,
      totalDistKb,
      topAssets,
      installerCount: bundleFiles.length,
      installers,
   });
}

export async function runA11yAudit(windowId?: string, appIdentifier?: string | number): Promise<string> {
   return await executeInWebview(
      `const issues = [];
       const seenIds = new Set();
       const dupIds = new Set();
       document.querySelectorAll('[id]').forEach((el) => {
         if (seenIds.has(el.id)) dupIds.add(el.id);
         seenIds.add(el.id);
       });
       if (dupIds.size > 0) issues.push({
          kind: 'duplicate_ids', count: dupIds.size, ids: Array.from(dupIds).slice(0, 20),
          fix: 'Each id must be unique. Rename the duplicate element ids so they are distinct (ids are used by label[for], aria-labelledby, and getElementById).',
       });

       const unlabeled = [];
       document.querySelectorAll('button,a,input,select,textarea').forEach((el) => {
         const r = el.getBoundingClientRect();
         if (r.width === 0 && r.height === 0) return;
         const text = (el.textContent || '').trim();
         const aria = el.getAttribute('aria-label') || el.getAttribute('title') || '';
         const id = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
         if (!text && !aria && !id && el.tagName !== 'INPUT') {
           unlabeled.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
         } else if (el.tagName === 'INPUT' && !aria && !id && el.type !== 'hidden' && !el.placeholder) {
           unlabeled.push('input' + (el.id ? '#' + el.id : '[type=' + el.type + ']'));
         }
       });
       if (unlabeled.length > 0) issues.push({
          kind: 'missing_labels', count: unlabeled.length, elements: unlabeled.slice(0, 20),
          fix: 'Give each control an accessible name: add visible text, an aria-label attribute, or a <label for="id"> (or wrap the input in a label). Icon-only buttons need an aria-label.',
       });

       const missingAlt = Array.from(document.querySelectorAll('img')).filter((img) => !img.hasAttribute('alt')).length;
       if (missingAlt > 0) issues.push({
          kind: 'images_missing_alt', count: missingAlt,
          fix: 'Add an alt attribute to each <img>. Use descriptive text for meaningful images, or alt="" for decorative ones so screen readers skip them.',
       });

       const badTabindex = Array.from(document.querySelectorAll('[tabindex]')).filter((el) => Number(el.getAttribute('tabindex')) > 0).length;
       if (badTabindex > 0) issues.push({
          kind: 'positive_tabindex', count: badTabindex,
          fix: 'Avoid positive tabindex values — they disrupt the natural tab order. Use tabindex="0" (focusable, natural order) or remove the attribute and rely on semantic focusable elements.',
       });

       // Heading order: flag skipped levels (e.g. h1 -> h3) which confuse
       // screen-reader navigation.
       const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
          .map((h) => Number(h.tagName.substring(1)))
          .filter((n) => !Number.isNaN(n));
       const skipped = [];
       for (let i = 1; i < headings.length; i++) {
          if (headings[i] - headings[i - 1] > 1) skipped.push(headings[i - 1] + '->' + headings[i]);
       }
       if (skipped.length > 0) issues.push({
          kind: 'skipped_heading_levels', count: skipped.length, transitions: skipped.slice(0, 20),
          fix: 'Use consecutive heading levels (h1 -> h2 -> h3) without skipping, so screen-reader users can navigate the document structure logically.',
       });

       // Form controls without an associated label element (beyond aria-label/text).
       const inputsNoLabel = Array.from(document.querySelectorAll('input:not([type=hidden]),select,textarea'))
          .filter((el) => {
             const r = el.getBoundingClientRect();
             if (r.width === 0 && r.height === 0) return false;
             if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
             if (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return false;
             return !el.closest('label');
          }).length;
       if (inputsNoLabel > 0) issues.push({
          kind: 'inputs_without_label_element', count: inputsNoLabel,
          fix: 'Associate a <label> with each form control via for="id" (or wrap it), in addition to any placeholder — placeholders disappear on input and are not a reliable label.',
       });

       return { issueCount: issues.length, issues };`,
      windowId,
      appIdentifier
   );
}

export async function runMobileBridge(options: {
   mobileAction: 'adb_reverse' | 'adb_clear_data' | 'adb_devices' | 'ios_list';
   packageId?: string;
   port?: number;
}): Promise<string> {
   const { mobileAction, packageId, port = 9223 } = options;

   if (mobileAction === 'adb_reverse') {
      const { stdout } = await execa('adb', [ 'reverse', `tcp:${port}`, `tcp:${port}` ], { timeout: 8000 });

      return JSON.stringify({ reversed: true, port, output: stdout.trim() });
   }
   if (mobileAction === 'adb_clear_data') {
      if (!packageId) {
         throw new Error('packageId is required for adb_clear_data');
      }
      const { stdout } = await execa('adb', [ 'shell', 'pm', 'clear', packageId ], { timeout: 8000 });

      return JSON.stringify({ cleared: true, packageId, output: stdout.trim() });
   }
   if (mobileAction === 'ios_list') {
      const { stdout } = await execa('xcrun', [ 'simctl', 'list', 'devices', 'booted' ], { timeout: 8000 });

      return JSON.stringify({ ios: stdout.trim() });
   }
   const { stdout } = await execa('adb', [ 'devices' ], { timeout: 8000 });

   return JSON.stringify({ android: stdout.trim() });
}

/**
 * Minimal Token-Oriented Object Notation (TOON) encoder.
 * Converts JSON values into compact YAML-style nesting + CSV-like tabular rows
 * for uniform arrays of objects, typically cutting output tokens by 30-60%.
 */

function escapeScalar(val: unknown): string {
   if (val === null || val === undefined) {
      return 'null';
   }
   if (typeof val === 'number' || typeof val === 'boolean') {
      return String(val);
   }
   const str = typeof val === 'string' ? val : JSON.stringify(val);

   if (str === '' || /[\n\r,"]/.test(str) || str.startsWith(' ') || str.endsWith(' ')) {
      return `"${str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
   }
   return str;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
   return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isUniformObjectArray(arr: unknown[]): arr is Array<Record<string, unknown>> {
   if (arr.length < 2 || !arr.every(isPlainObject)) {
      return false;
   }
   const keys = Object.keys(arr[0]).sort().join(',');

   return arr.every((item) => {
      return Object.keys(item).sort().join(',') === keys &&
         Object.values(item).every((v) => { return v === null || typeof v !== 'object'; });
   });
}

export function encodeToon(value: unknown, indent = 0): string {
   const pad = '  '.repeat(indent);

   if (value === null || typeof value !== 'object') {
      return escapeScalar(value);
   }

   if (Array.isArray(value)) {
      if (value.length === 0) {
         return '[]';
      }
      if (isUniformObjectArray(value)) {
         const keys = Object.keys(value[0]);

         const header = `[${value.length}]{${keys.join(',')}}:`;

         const rows = value.map((item) => {
            return `${pad}  ${keys.map((k) => { return escapeScalar(item[k]); }).join(',')}`;
         });

         return `${header}\n${rows.join('\n')}`;
      }
      return value.map((item) => { return `${pad}- ${encodeToon(item, indent + 1).trimStart()}`; }).join('\n');
   }

   const entries = Object.entries(value);

   if (entries.length === 0) {
      return '{}';
   }
   return entries.map(([ k, v ]) => {
      if (v !== null && typeof v === 'object') {
         const encoded = encodeToon(v, indent + 1);

         if (encoded === '[]' || encoded === '{}') {
            return `${pad}${k}: ${encoded}`;
         }
         if (encoded.startsWith('[') && encoded.includes('{')) {
            return `${pad}${k}${encoded}`;
         }
         return `${pad}${k}:\n${encoded}`;
      }
      return `${pad}${k}: ${escapeScalar(v)}`;
   }).join('\n');
}

/**
 * If text is a valid JSON object/array, encodes it as TOON; otherwise returns text unchanged.
 */
export function maybeEncodeJsonAsToon(text: string): string {
   const trimmed = text.trim();

   if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return text;
   }
   try {
      const parsed: unknown = JSON.parse(trimmed);

      if (parsed && typeof parsed === 'object') {
         return encodeToon(parsed);
      }
   } catch{
      // Not valid JSON; leave as-is
   }
   return text;
}

/**
 * Recursively strips null, undefined, and empty string/array/object fields for tight token compression.
 */
export function stripEmpty(value: unknown): unknown {
   if (Array.isArray(value)) {
      return value.map(stripEmpty).filter((v) => { return v !== undefined; });
   }
   if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {};

      for (const [ k, v ] of Object.entries(value)) {
         if (v === null || v === undefined || v === '') {
            continue;
         }
         const cleaned = stripEmpty(v);

         if (Array.isArray(cleaned) && cleaned.length === 0) {
            continue;
         }
         if (cleaned !== null && typeof cleaned === 'object' && !Array.isArray(cleaned) && Object.keys(cleaned).length === 0) {
            continue;
         }
         out[k] = cleaned;
      }
      return out;
   }
   return value;
}

/**
 * Compacts JSON text by stripping null/empty fields and whitespace.
 */
export function compactJsonText(text: string): string {
   const trimmed = text.trim();

   if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return text;
   }
   try {
      return JSON.stringify(stripEmpty(JSON.parse(trimmed)));
   } catch{
      return text;
   }
}

/**
 * Projects a JSON object or array of objects down to only the requested keys.
 */
export function projectJsonFields(text: string, fields: string[]): string {
   if (!fields || fields.length === 0) {
      return text;
   }
   try {
      const parsed: unknown = JSON.parse(text);

      const pick = (obj: unknown): unknown => {
         if (Array.isArray(obj)) {
            return obj.map(pick);
         }
         if (obj && typeof obj === 'object') {
            const out: Record<string, unknown> = {};

            for (const f of fields) {
               if (Object.prototype.hasOwnProperty.call(obj, f)) {
                  out[f] = (obj as Record<string, unknown>)[f];
               }
            }
            return out;
         }
         return obj;
      };

      return JSON.stringify(pick(parsed));
   } catch{
      return text;
   }
}

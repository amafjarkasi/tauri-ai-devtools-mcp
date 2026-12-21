import { describe, it, expect } from 'vitest';
import { encodeToon, maybeEncodeJsonAsToon } from '../../src/toon.js';

describe('TOON output compressor', () => {
   it('encodes uniform object arrays as compact tabular rows', () => {
      const sample = {
         events: [
            { method: 'GET', url: '/api/a', status: 200, ms: 12 },
            { method: 'POST', url: '/api/b', status: 201, ms: 34 },
            { method: 'GET', url: '/api/c', status: 500, ms: 88 },
         ],
      };

      const json = JSON.stringify(sample);

      const toon = encodeToon(sample);

      expect(toon).toContain('[3]{method,url,status,ms}:');
      expect(toon).toContain('GET,/api/a,200,12');
      expect(toon.length).toBeLessThan(json.length);
   });

   it('leaves non-JSON text untouched', () => {
      expect(maybeEncodeJsonAsToon('plain console log line')).toBe('plain console log line');
   });
});

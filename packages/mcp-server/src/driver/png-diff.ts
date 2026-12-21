import { inflateSync, deflateSync } from 'node:zlib';

const PNG_SIG = Buffer.from([ 137, 80, 78, 71, 13, 10, 26, 10 ]);

function crc32(buf: Buffer): number {
   let c = 0xffffffff;

   for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) {
         c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      }
   }
   return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
   const typeBuf = Buffer.from(type, 'ascii');

   const lenBuf = Buffer.alloc(4);

   lenBuf.writeUInt32BE(data.length, 0);
   const crcBuf = Buffer.alloc(4);

   crcBuf.writeUInt32BE(crc32(Buffer.concat([ typeBuf, data ])), 0);
   return Buffer.concat([ lenBuf, typeBuf, data, crcBuf ]);
}

function paeth(a: number, b: number, c: number): number {
   const p = a + b - c;

   const pa = Math.abs(p - a);

   const pb = Math.abs(p - b);

   const pc = Math.abs(p - c);

   if (pa <= pb && pa <= pc) {
      return a;
   }
   if (pb <= pc) {
      return b;
   }
   return c;
}

export interface DecodedPng {
   width: number;
   height: number;
   rgba: Uint8Array;
}

export function decodePng(buf: Buffer): DecodedPng | null {
   if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) {
      return null;
   }
   let offset = 8,
       width = 0,
       height = 0,
       bitDepth = 0,
       colorType = 0;

   const idats: Buffer[] = [];

   while (offset + 8 <= buf.length) {
      const len = buf.readUInt32BE(offset);

      const type = buf.subarray(offset + 4, offset + 8).toString('ascii');

      const data = buf.subarray(offset + 8, offset + 8 + len);

      offset += 12 + len;
      if (type === 'IHDR') {
         width = data.readUInt32BE(0);
         height = data.readUInt32BE(4);
         bitDepth = data[8];
         colorType = data[9];
      } else if (type === 'IDAT') {
         idats.push(data);
      } else if (type === 'IEND') {
         break;
      }
   }

   if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || width === 0 || height === 0) {
      return null;
   }
   const bpp = colorType === 6 ? 4 : 3;

   const stride = width * bpp;

   const raw = inflateSync(Buffer.concat(idats));

   const recon = new Uint8Array(height * stride);

   for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];

      const rowStart = y * (stride + 1) + 1;

      const outStart = y * stride;

      for (let x = 0; x < stride; x++) {
         const val = raw[rowStart + x];

         const a = x >= bpp ? recon[outStart + x - bpp] : 0;

         const b = y > 0 ? recon[outStart - stride + x] : 0;

         const c = (x >= bpp && y > 0) ? recon[outStart - stride + x - bpp] : 0;

         let decoded = val;

         if (filter === 1) {
            decoded = (val + a) & 0xff;
         } else if (filter === 2) {
            decoded = (val + b) & 0xff;
         } else if (filter === 3) {
            decoded = (val + ((a + b) >> 1)) & 0xff;
         } else if (filter === 4) {
            decoded = (val + paeth(a, b, c)) & 0xff;
         }
         recon[outStart + x] = decoded;
      }
   }

   const rgba = new Uint8Array(width * height * 4);

   for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = recon[i * bpp];
      rgba[i * 4 + 1] = recon[i * bpp + 1];
      rgba[i * 4 + 2] = recon[i * bpp + 2];
      rgba[i * 4 + 3] = bpp === 4 ? recon[i * bpp + 3] : 255;
   }
   return { width, height, rgba };
}

export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
   const ihdr = Buffer.alloc(13);

   ihdr.writeUInt32BE(width, 0);
   ihdr.writeUInt32BE(height, 4);
   ihdr[8] = 8; // bit depth
   ihdr[9] = 6; // RGBA
   const stride = width * 4;

   const raw = Buffer.alloc(height * (stride + 1));

   for (let y = 0; y < height; y++) {
      raw[y * (stride + 1)] = 0; // filter None
      raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
   }
   const idat = deflateSync(raw);

   return Buffer.concat([ PNG_SIG, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0)) ]);
}

export function generatePixelDiffPng(baseBuf: Buffer, currBuf: Buffer, threshold = 16): {
   width: number;
   height: number;
   totalPixels: number;
   changedPixels: number;
   diffPercent: number;
   diffPng: Buffer;
} | null {
   const a = decodePng(baseBuf);

   const b = decodePng(currBuf);

   if (!a || !b) {
      return null;
   }
   const width = Math.min(a.width, b.width);

   const height = Math.min(a.height, b.height);

   const out = new Uint8Array(width * height * 4);

   let changedPixels = 0;

   for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
         const ai = (y * a.width + x) * 4;

         const bi = (y * b.width + x) * 4;

         const oi = (y * width + x) * 4;

         const dr = Math.abs(a.rgba[ai] - b.rgba[bi]);

         const dg = Math.abs(a.rgba[ai + 1] - b.rgba[bi + 1]);

         const db = Math.abs(a.rgba[ai + 2] - b.rgba[bi + 2]);

         if (dr + dg + db > threshold) {
            changedPixels++;
            out[oi] = 239;
            out[oi + 1] = 68;
            out[oi + 2] = 68;
            out[oi + 3] = 255;
         } else {
            out[oi] = Math.round(b.rgba[bi] * 0.35);
            out[oi + 1] = Math.round(b.rgba[bi + 1] * 0.35);
            out[oi + 2] = Math.round(b.rgba[bi + 2] * 0.35);
            out[oi + 3] = 255;
         }
      }
   }

   const totalPixels = width * height;

   return {
      width,
      height,
      totalPixels,
      changedPixels,
      diffPercent: totalPixels > 0 ? Number(((changedPixels / totalPixels) * 100).toFixed(2)) : 0,
      diffPng: encodePng(width, height, out),
   };
}

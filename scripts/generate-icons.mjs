import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ICONS_DIR = path.join(__dirname, '..', 'public', 'icons');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(rgba, width, height, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width || y >= height || a <= 0) return;
  const idx = (y * width + x) * 4;
  const alpha = Math.min(1, Math.max(0, a));
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round((alpha + (rgba[idx + 3] / 255) * inv) * 255));
}

function sdfRoundedRect(px, py, cx, cy, hw, hh, radius) {
  const qx = Math.abs(px - cx) - hw + radius;
  const qy = Math.abs(py - cy) - hh + radius;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - radius;
}

function renderGavelIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.72 : 0.88;
  const angle = -Math.PI / 4; // -45 deg tilt for gavel
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords in [-1, 1]
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      // Rich navy radial gradient background
      const distCenter = Math.hypot(nx * 0.8, (ny + 0.25) * 0.8);
      const t = Math.min(1, distCenter);
      const bgR = Math.round(30 * (1 - t) + 15 * t);
      const bgG = Math.round(41 * (1 - t) + 23 * t);
      const bgB = Math.round(69 * (1 - t) + 42 * t);

      const idx = (y * size + x) * 4;
      rgba[idx] = bgR;
      rgba[idx + 1] = bgG;
      rgba[idx + 2] = bgB;
      rgba[idx + 3] = 255;

      // Subtle gold halo ring
      const ringDist = Math.abs(Math.hypot(nx, ny) - 0.78 * scale);
      if (ringDist < 0.03) {
        const ringAlpha = Math.max(0, 1 - ringDist / 0.03) * 0.22;
        blendPixel(rgba, size, heightOr(size), x, y, 245, 158, 11, ringAlpha);
      }

      // Scaled space for artwork
      const sx = nx / scale;
      const sy = ny / scale;

      // Sounding block (base) at bottom
      const baseD = sdfRoundedRect(sx, sy, 0.02, 0.52, 0.44, 0.085, 0.05);
      const baseTopD = sdfRoundedRect(sx, sy, 0.02, 0.44, 0.34, 0.04, 0.025);
      const baseFinal = Math.min(baseD, baseTopD);
      if (baseFinal < 0.02) {
        const aa = Math.min(1, Math.max(0, (0.015 - baseFinal) / 0.03));
        const shade = sy < 0.48 ? 1.08 : 0.85;
        blendPixel(rgba, size, size, x, y, Math.min(255, 217 * shade), Math.min(255, 119 * shade), Math.min(255, 6 * shade), aa);
      }

      // Rotate coordinates around gavel pivot (-0.08, -0.05)
      const px = sx + 0.08;
      const py = sy + 0.08;
      const rx = px * cosA - py * sinA;
      const ry = px * sinA + py * cosA;

      // Handle
      const handleD = sdfRoundedRect(rx, ry, 0.36, 0.0, 0.42, 0.068, 0.045);
      if (handleD < 0.02) {
        const aa = Math.min(1, Math.max(0, (0.015 - handleD) / 0.03));
        const grad = ry < 0 ? 1.06 : 0.86;
        blendPixel(rgba, size, size, x, y, Math.min(255, 245 * grad), Math.min(255, 158 * grad), Math.min(255, 11 * grad), aa);
      }

      // Gavel head main cylinder
      const headD = sdfRoundedRect(rx, ry, -0.06, 0.0, 0.14, 0.28, 0.055);
      // Gavel head end caps
      const cap1D = sdfRoundedRect(rx, ry, -0.06, -0.27, 0.165, 0.055, 0.035);
      const cap2D = sdfRoundedRect(rx, ry, -0.06, 0.27, 0.165, 0.055, 0.035);
      const headFinal = Math.min(headD, cap1D, cap2D);

      if (headFinal < 0.02) {
        const aa = Math.min(1, Math.max(0, (0.015 - headFinal) / 0.03));
        const isCap = Math.min(cap1D, cap2D) < headD;
        const rCol = isCap ? 253 : 251;
        const gCol = isCap ? 224 : 191;
        const bCol = isCap ? 71 : 36;
        const highlight = rx < -0.06 ? 1.0 : 0.88;
        blendPixel(rgba, size, size, x, y, Math.round(rCol * highlight), Math.round(gCol * highlight), Math.round(bCol * highlight), aa);
      }
    }
  }

  return encodePng(size, size, rgba);
}

function heightOr(size) {
  return size;
}

await fs.mkdir(ICONS_DIR, { recursive: true });

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
  { file: 'apple-touch-icon-180.png', size: 180, maskable: false },
];

for (const t of targets) {
  const png = renderGavelIcon(t.size, t.maskable);
  await fs.writeFile(path.join(ICONS_DIR, t.file), png);
  console.log(`Gerado ${t.file} (${t.size}x${t.size}, ${png.length} bytes)`);
}

import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

/**
 * One-off asset generator for the application icon. Kept in the repo so the
 * icon can be regenerated without committing a binary source file.
 *
 * Usage: node scripts/generate-icon.mjs
 * Then:  npx tauri icon app-icon.png
 */

const SIZE = 1024;

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

const RECT_INSET = 40;
const RADIUS = 210;
const WAVE_POINTS = [
  [250, 512],
  [315, 512],
  [365, 372],
  [435, 676],
  [512, 316],
  [588, 660],
  [648, 468],
  [706, 512],
  [790, 512],
];
const WAVE_HALF_WIDTH = 13;

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
let offset = 0;

for (let y = 0; y < SIZE; y += 1) {
  raw[offset] = 0;
  offset += 1;
  for (let x = 0; x < SIZE; x += 1) {
    const half = SIZE / 2 - RECT_INSET;
    const qx = Math.abs(x - SIZE / 2) - (half - RADIUS);
    const qy = Math.abs(y - SIZE / 2) - (half - RADIUS);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    const distance = outside + inside - RADIUS;
    const mask = 1 - smoothstep(-1.5, 1.5, distance);

    const gradient = (x + y) / (SIZE * 2);
    let r = 146 + (66 - 146) * gradient;
    let g = 124 + (58 - 124) * gradient;
    let b = 255 + (214 - 255) * gradient;

    const glow = Math.max(0, 1 - Math.hypot(x - 340, y - 280) / 520);
    r += glow * 40;
    g += glow * 30;
    b += glow * 20;

    let waveDistance = Infinity;
    for (let index = 0; index < WAVE_POINTS.length - 1; index += 1) {
      const [ax, ay] = WAVE_POINTS[index];
      const [bx, by] = WAVE_POINTS[index + 1];
      waveDistance = Math.min(waveDistance, distanceToSegment(x, y, ax, ay, bx, by));
    }
    const waveMask = 1 - smoothstep(WAVE_HALF_WIDTH - 1, WAVE_HALF_WIDTH + 1, waveDistance);
    r = r * (1 - waveMask) + 255 * waveMask;
    g = g * (1 - waveMask) + 255 * waveMask;
    b = b * (1 - waveMask) + 255 * waveMask;

    raw[offset] = Math.round(r);
    raw[offset + 1] = Math.round(g);
    raw[offset + 2] = Math.round(b);
    raw[offset + 3] = Math.round(mask * 255);
    offset += 4;
  }
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 6; // truecolor + alpha
header[10] = 0;
header[11] = 0;
header[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

writeFileSync(new URL("../app-icon.png", import.meta.url), png);
console.log(`Generated app-icon.png (${SIZE}x${SIZE}, ${(png.length / 1024).toFixed(1)} KB)`);

// Generates the app icons (public/icons/*.png): a red cross-stitched heart on
// aida-coloured canvas with a faint grid. Node built-ins only (zlib for PNG).
// Run: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const COLS = 7;
const ROWS = HEART.length;

const CANVAS = [250, 250, 249]; // --bg light
const GRID = [214, 211, 209];
const UNDER = [185, 28, 28]; // bottom leg of the stitch
const OVER = [220, 38, 38]; // top leg, a shade lighter

/** Colour at point (x, y) in icon units 0..1; `motif` is the motif's share of the icon side. */
const colorAt = (x, y, motif) => {
  const cell = motif / COLS;
  const left = (1 - motif) / 2;
  const top = (1 - cell * ROWS) / 2 + cell * 0.25;
  const gx = (x - left) / cell;
  const gy = (y - top) / cell;
  const col = Math.floor(gx);
  const row = Math.floor(gy);
  const inside = col >= 0 && col < COLS && row >= 0 && row < ROWS;
  if (inside && HEART[row][col] === 'X') {
    const u = gx - col;
    const v = gy - row;
    const inset = 0.14;
    const half = 0.1; // half the thread width, in cells
    const inLeg = (d) => u > inset - half && u < 1 - inset + half && v > inset - half && v < 1 - inset + half && d < half * Math.SQRT2;
    if (inLeg(Math.abs(u + v - 1))) return OVER; // '/' on top
    if (inLeg(Math.abs(u - v))) return UNDER; // '\' underneath
  }
  // Grid over the whole icon, aligned with the motif cells.
  const fx = gx - Math.floor(gx);
  const fy = gy - Math.floor(gy);
  const line = 0.035;
  if (fx < line || fx > 1 - line || fy < line || fy > 1 - line) return GRID;
  return CANVAS;
};

const render = (size, motif) => {
  const SS = 4; // supersampling per axis
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, motif);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const o = (py * size + px) * 4;
      const n = SS * SS;
      rgba[o] = Math.round(r / n);
      rgba[o + 1] = Math.round(g / n);
      rgba[o + 2] = Math.round(b / n);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
};

const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const png = (size, rgba) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

// Full-bleed squares (iOS fills transparency with black). The maskable icon
// keeps the motif inside the central 80 % safe zone with room to spare.
const ICONS = [
  ['icon-192.png', 192, 0.74],
  ['icon-512.png', 512, 0.74],
  ['apple-touch-icon-180.png', 180, 0.7],
  ['icon-maskable-512.png', 512, 0.56],
];

mkdirSync(OUT, { recursive: true });
for (const [name, size, motif] of ICONS) {
  writeFileSync(join(OUT, name), png(size, render(size, motif)));
  console.log(`${name} ${size}x${size}`);
}

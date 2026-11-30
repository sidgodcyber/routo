#!/usr/bin/env node
// Draws the placeholder icons and splash images for both apps (D44), until
// the real artwork arrives. Run with `node scripts/make-placeholder-icons.mjs`;
// it overwrites apps/*/assets/{icon,adaptive-icon,splash-icon}.png.
//
// The mark is a route: a start stop joined by a line to a destination ring.
// Routo is white on deep green; Routo Partner is teal on a dark background.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const APPS = {
  passenger: { background: '#0B4D3F', mark: '#FFFFFF' },
  driver: { background: '#10201C', mark: '#14A38B' },
};

// The start stop (a) and the destination ring (b), in a unit square.
const AX = 0.3;
const AY = 0.7;
const BX = 0.68;
const BY = 0.32;

/**
 * Whether the mark covers this point of the unit square.
 * @param {number} x
 * @param {number} y
 */
function inMark(x, y) {
  const dB = Math.hypot(x - BX, y - BY);
  if (dB <= 0.07) return false; // the ring's hole
  if (dB <= 0.15) return true; // the ring
  if (Math.hypot(x - AX, y - AY) <= 0.1) return true; // the start stop
  // The line between them.
  const vx = BX - AX;
  const vy = BY - AY;
  const t = Math.max(0, Math.min(1, ((x - AX) * vx + (y - AY) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (AX + t * vx), y - (AY + t * vy)) <= 0.04;
}

/**
 * "#0B4D3F" to [11, 77, 63].
 * @param {string} h
 * @returns {[number, number, number]}
 */
const hex = (h) => [Number.parseInt(h.slice(1, 3), 16), Number.parseInt(h.slice(3, 5), 16), Number.parseInt(h.slice(5, 7), 16)];

/**
 * @param {number} size  pixels per side
 * @param {string | null} background  null for transparent
 * @param {string} mark
 * @param {number} scale  how much of the image the mark spans (1 = all)
 */
function draw(size, background, mark, scale) {
  const bg = background === null ? null : hex(background);
  const fg = hex(mark);
  const SAMPLES = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let hits = 0;
      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const ux = ((px + (sx + 0.5) / SAMPLES) / size - 0.5) / scale + 0.5;
          const uy = ((py + (sy + 0.5) / SAMPLES) / size - 0.5) / scale + 0.5;
          if (inMark(ux, uy)) hits += 1;
        }
      }
      const cover = hits / (SAMPLES * SAMPLES);
      const i = (py * size + px) * 4;
      if (bg === null) {
        rgba.set([...fg, Math.round(cover * 255)], i);
      } else {
        rgba.set([...fg.map((c, k) => Math.round(c * cover + (bg[k] ?? 0) * (1 - cover))), 255], i);
      }
    }
  }
  return png(size, rgba);
}

/**
 * @param {number} size
 * @param {Buffer} rgba
 */
function png(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/**
 * @param {string} type
 * @param {Buffer} data
 */
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

for (const [app, { background, mark }] of Object.entries(APPS)) {
  const dir = join(root, 'apps', app, 'assets');
  mkdirSync(dir, { recursive: true });
  // Store icon: full bleed, the mark well inside the rounded mask.
  writeFileSync(join(dir, 'icon.png'), draw(1024, background, mark, 0.8));
  // Android adaptive icon: transparent, the mark inside the central safe zone.
  writeFileSync(join(dir, 'adaptive-icon.png'), draw(1024, null, mark, 0.6));
  // Splash: the mark alone; the splash plugin paints the background.
  writeFileSync(join(dir, 'splash-icon.png'), draw(512, null, mark, 1));
  console.log(`apps/${app}/assets: icon.png, adaptive-icon.png, splash-icon.png`);
}

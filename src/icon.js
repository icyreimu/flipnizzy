'use strict';
const zlib = require('zlib');

// Flipnizzy icon: violet→cyan rounded square with a white "F".
// Drawn in code so the window, taskbar, tray, notifications, installer and .exe all match.

const FROM = [124, 92, 255];
const TO = [34, 211, 238];
const clamp = (v) => Math.max(0, Math.min(1, v));

function roundRect(px, py, x0, y0, x1, y1, r) {
  const qx = Math.abs(px - (x0 + x1) / 2) - (x1 - x0) / 2 + r;
  const qy = Math.abs(py - (y0 + y1) / 2) - (y1 - y0) / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function glyph(u, v) {
  return Math.min(
    roundRect(u, v, 0.31, 0.24, 0.45, 0.76, 0.025), // stem
    roundRect(u, v, 0.31, 0.24, 0.71, 0.37, 0.025), // top bar
    roundRect(u, v, 0.31, 0.45, 0.63, 0.57, 0.025), // middle bar
  );
}

/** Straight (non-premultiplied) RGBA pixels, top row first. */
function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const alpha = clamp(0.5 - roundRect(u, v, 0.03, 0.03, 0.97, 0.97, 0.24) * size);
      if (!alpha) continue;
      const t = clamp((u + v) / 2);
      let r = FROM[0] + (TO[0] - FROM[0]) * t;
      let g = FROM[1] + (TO[1] - FROM[1]) * t;
      let b = FROM[2] + (TO[2] - FROM[2]) * t;
      const shine = (1 - v) * 0.1;
      r += (255 - r) * shine; g += (255 - g) * shine; b += (255 - b) * shine;
      const shadow = clamp(0.5 - glyph(u, v - 0.022) * size) * 0.28;
      r *= 1 - shadow; g *= 1 - shadow; b *= 1 - shadow;
      const white = clamp(0.5 - glyph(u, v) * size);
      r += (255 - r) * white; g += (255 - g) * white; b += (255 - b) * white;
      const i = (y * size + x) * 4;
      px[i] = Math.round(r);
      px[i + 1] = Math.round(g);
      px[i + 2] = Math.round(b);
      px[i + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

const pixelCache = new Map();
function pixels(size) {
  if (!pixelCache.has(size)) pixelCache.set(size, drawIcon(size));
  return pixelCache.get(size);
}

// ── Minimal PNG encoder (RGBA, no filtering) ──
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const pngCache = new Map();
function iconPng(size) {
  if (!pngCache.has(size)) pngCache.set(size, encodePng(pixels(size), size, size));
  return pngCache.get(size);
}

// ── ICO encoder: classic 32-bit bitmaps for small sizes, PNG for 256 px ──
function bitmapEntry(size) {
  const rgba = pixels(size);
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // header size
  header.writeInt32LE(size, 4); // width
  header.writeInt32LE(size * 2, 8); // height: colour + mask
  header.writeUInt16LE(1, 12); // planes
  header.writeUInt16LE(32, 14); // bits per pixel
  const maskStride = Math.ceil(size / 32) * 4;
  const color = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(maskStride * size);
  for (let y = 0; y < size; y++) {
    const row = size - 1 - y; // bitmaps are stored bottom-up
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const d = (row * size + x) * 4;
      color[d] = rgba[s + 2]; // BGRA
      color[d + 1] = rgba[s + 1];
      color[d + 2] = rgba[s];
      color[d + 3] = rgba[s + 3];
      if (!rgba[s + 3]) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  header.writeUInt32LE(color.length + mask.length, 20);
  return Buffer.concat([header, color, mask]);
}

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

function iconIco(sizes = ICO_SIZES) {
  const images = sizes.map((s) => (s >= 256 ? iconPng(s) : bitmapEntry(s)));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // icon
  head.writeUInt16LE(sizes.length, 4);
  const dir = Buffer.alloc(16 * sizes.length);
  let offset = head.length + dir.length;
  sizes.forEach((s, i) => {
    const o = i * 16;
    dir[o] = s >= 256 ? 0 : s; // 0 means 256
    dir[o + 1] = s >= 256 ? 0 : s;
    dir.writeUInt16LE(1, o + 4); // colour planes
    dir.writeUInt16LE(32, o + 6); // bits per pixel
    dir.writeUInt32LE(images[i].length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, dir, ...images]);
}

module.exports = { iconPng, iconIco };
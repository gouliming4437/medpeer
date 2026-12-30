#!/usr/bin/env node
/**
 * Generate simple PNG icons (no external dependencies).
 * Design: blue rounded square with three white metric bars and a green PubPeer dot.
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, "..", "extension", "icons");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(size, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    pixels[y].copy(raw, y * (size * 4 + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function drawIcon(size) {
  const pixels = [];
  const blue = [11, 92, 173];
  const white = [255, 255, 255];
  const green = [46, 160, 67];
  const radius = size * 0.22;
  const insideRoundRect = (x, y) => {
    const r = radius;
    if (x >= r && x <= size - r) return y >= 0 && y <= size;
    if (y >= r && y <= size - r) return x >= 0 && x <= size;
    const cx = x < r ? r : size - r;
    const cy = y < r ? r : size - r;
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const bars = [
    { x: 0.18, y: 0.48, w: 0.15, h: 0.34 },
    { x: 0.42, y: 0.30, w: 0.15, h: 0.52 },
    { x: 0.66, y: 0.18, w: 0.15, h: 0.64 },
  ];
  const dot = { cx: 0.78, cy: 0.78, r: 0.11 };
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(size * 4);
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      let color = [0, 0, 0, 0];
      if (insideRoundRect(x + 0.5, y + 0.5)) color = [...blue, 255];
      for (const b of bars) {
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
          color = [...white, 255];
        }
      }
      const d2 = (px - dot.cx) ** 2 + (py - dot.cy) ** 2;
      if (d2 <= dot.r * dot.r) color = [...green, 255];
      row[x * 4] = color[0];
      row[x * 4 + 1] = color[1];
      row[x * 4 + 2] = color[2];
      row[x * 4 + 3] = color[3];
    }
    pixels.push(row);
  }
  return pixels;
}

function makeIcon(size) {
  if (size !== 128) return encodePng(size, drawIcon(size));
  // The Chrome Web Store uses a 96 px square mark with 16 px of clear space.
  const canvas = Array.from({ length: size }, () => Buffer.alloc(size * 4));
  drawIcon(96).forEach((row, index) => row.copy(canvas[index + 16], 16 * 4));
  return encodePng(size, canvas);
}

await mkdir(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = path.join(outDir, `icon${size}.png`);
  await writeFile(file, makeIcon(size));
  console.log("Wrote", file);
}

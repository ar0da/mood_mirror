// Draws the extension icons (icons/icon-{16,48,128}.png) with no image library: a mirror (white rim, violet glass
// with a glare) on a deep-navy rounded square, the panel's calm mood. 4×4 supersampling for smooth edges.
// Run: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const BG = [16, 18, 34], FRAME = [245, 247, 255], GLASS = [139, 108, 240], GLARE = [226, 218, 255];

/** Color at (x, y) in [0,1]², or null outside the rounded square. */
function shade(x, y) {
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  const r = 0.22, cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
  if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  const d = Math.hypot(x - 0.5, y - 0.5);
  if (d > 0.38) return BG;
  if (d > 0.3) return FRAME;
  const band = x + y - 0.78; // glare stripes running bottom-left → top-right, upper-left of the glass
  if (Math.abs(band) < 0.045 || Math.abs(band + 0.13) < 0.022) return GLARE;
  return GLASS;
}

// The store wants 96×96 art with 16 px transparent padding per side in the 128 px icon; small sizes use the full square.
function png(size, pad = 0) {
  const ss = 4, raw = Buffer.alloc((size * 4 + 1) * size), k = 1 - 2 * pad;
  const at = (u, v) => shade((u - pad) / k, (v - pad) / k);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let rr = 0, gg = 0, bb = 0, aa = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = at((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
        if (c) { rr += c[0]; gg += c[1]; bb += c[2]; aa++; }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      if (aa) { raw[o] = Math.round(rr / aa); raw[o + 1] = Math.round(gg / aa); raw[o + 2] = Math.round(bb / aa); }
      raw[o + 3] = Math.round((aa / (ss * ss)) * 255);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = new URL("../icons/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
for (const s of [16, 48, 128]) writeFileSync(`${dir}icon-${s}.png`, png(s, s === 128 ? 16 / 128 : 0));
console.log("icons written to icons/");

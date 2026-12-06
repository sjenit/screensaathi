// Draws the toolbar icons: teal rounded square, white speech bubble with an eye.
// Usage: pnpm icons  (writes public/icon/{16,32,48,128}.png)
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const TEAL = [15, 118, 110];
const WHITE = [255, 255, 255];
const SIZES = [16, 32, 48, 128];
const SAMPLES = 4; // supersampling per axis

/** Signed distance to a rounded rectangle centred at (cx, cy). */
function roundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const inTriangle = (x, y, [ax, ay], [bx, by], [cx, cy]) => {
  const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
  const d1 = s(x, y, ax, ay, bx, by);
  const d2 = s(x, y, bx, by, cx, cy);
  const d3 = s(x, y, cx, cy, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};

/** Colour at a point in unit space (0..1), or null for transparent. */
function shade(x, y) {
  if (roundRect(x, y, 0.5, 0.5, 0.5, 0.5, 0.22) > 0) return null;
  const bubble = roundRect(x, y, 0.5, 0.45, 0.3, 0.21, 0.12) <= 0
    || inTriangle(x, y, [0.3, 0.6], [0.44, 0.6], [0.27, 0.8]);
  if (!bubble) return TEAL;
  const eye = ((x - 0.5) / 0.17) ** 2 + ((y - 0.45) / 0.1) ** 2 <= 1;
  const pupil = Math.hypot(x - 0.5, y - 0.45) <= 0.055;
  return eye && !pupil ? TEAL : WHITE;
}

function draw(size) {
  const png = new PNG({ width: size, height: size });
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const c = shade((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size);
          if (!c) continue;
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const i = (py * size + px) * 4;
      png.data[i] = a ? Math.round(r / a) : 0;
      png.data[i + 1] = a ? Math.round(g / a) : 0;
      png.data[i + 2] = a ? Math.round(b / a) : 0;
      png.data[i + 3] = Math.round((a / SAMPLES ** 2) * 255);
    }
  }
  return PNG.sync.write(png);
}

mkdirSync('public/icon', { recursive: true });
for (const size of SIZES) writeFileSync(`public/icon/${size}.png`, draw(size));
console.log(`Wrote ${SIZES.map((s) => `public/icon/${s}.png`).join(', ')}`);

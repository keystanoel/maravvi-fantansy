// The club shirt as a PNG. Email apps don't show SVG, so this draws the same shape as shirt() in public/app.js.
const zlib = require('zlib');

const BODY = [[20, 4], [8, 10], [1, 24], [11, 29], [14, 22], [14, 58], [50, 58], [50, 22], [53, 29], [63, 24], [56, 10], [44, 4], [38, 9], [32, 11], [26, 9]];
const TRIM = [[[20, 4], [26, 9]], [[26, 9], [32, 11]], [[32, 11], [38, 9]], [[38, 9], [44, 4]], [[1, 24], [11, 29]], [[63, 24], [53, 29]]];
const W = 128, H = 120, SS = 3; // twice the drawing's 64x60, smoothed with 3x3 samples per pixel

const rgb = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = parseInt(m ? m[1] : '0059a6', 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
function inside(x, y) {
  let c = false;
  for (let i = 0, j = BODY.length - 1; i < BODY.length; j = i++) {
    const [xi, yi] = BODY[i], [xj, yj] = BODY[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function near(x, y, [[ax, ay], [bx, by]], d) {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= d * d;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}
function crc(buf) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return ~c >>> 0;
}

const cache = new Map();
function shirtPng(color, color2, gk = false) {
  const body = rgb(gk ? '#f2c500' : color), trim = rgb(gk ? '#222222' : color2), id = `${body}|${trim}`;
  if (cache.has(id)) return cache.get(id);
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    let n = 0; const sum = [0, 0, 0];
    for (let s = 0; s < SS * SS; s++) {
      const x = (px + ((s % SS) + 0.5) / SS) / 2, y = (py + (Math.floor(s / SS) + 0.5) / SS) / 2;
      const c = TRIM.some((l) => near(x, y, l, 1.5)) ? trim : inside(x, y) ? body : null;
      if (c) { n++; for (let k = 0; k < 3; k++) sum[k] += c[k]; }
    }
    const at = py * (W * 4 + 1) + 1 + px * 4;
    if (n) { for (let k = 0; k < 3; k++) raw[at + k] = Math.round(sum[k] / n); raw[at + 3] = Math.round((n / (SS * SS)) * 255); }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  if (cache.size > 100) cache.clear();
  cache.set(id, png);
  return png;
}
module.exports = { shirtPng };

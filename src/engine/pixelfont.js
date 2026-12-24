/* =====================================================================
 * NEON CLASH — src/engine/pixelfont.js
 * ---------------------------------------------------------------------
 * Font bitmap 5x7 buatan sendiri (tanpa file font eksternal) supaya
 * teks HUD & papan neon tetap berupa pixel art yang tajam.
 * Tiap huruf = 7 baris x 5 kolom ("1" = piksel menyala).
 * ===================================================================== */

const RAW = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  ':': '00000 01100 01100 00000 01100 01100 00000',
  '!': '00100 00100 00100 00100 00100 00000 00100',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '%': '11001 11010 00010 00100 01000 01011 10011',
  '/': '00001 00010 00010 00100 01000 01000 10000',
  '?': '01110 10001 00001 00010 00100 00000 00100',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '=': '00000 00000 11111 00000 11111 00000 00000',
  '_': '00000 00000 00000 00000 00000 00000 11111',
  '>': '00000 10000 01000 00100 01000 10000 00000',
  x: '00000 00000 10001 01010 00100 01010 10001',
  '|': '00100 00100 00100 00100 00100 00100 00100',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
};

// Ubah string menjadi larik baris (bitmask 5-bit)
const GLYPHS = {};
for (const ch in RAW) GLYPHS[ch] = RAW[ch].split(' ').map((r) => parseInt(r, 2));

export const FONT_W = 5;
export const FONT_H = 7;

/** Lebar teks dalam piksel pada skala tertentu. */
export function textWidth(str, scale = 1) {
  return Math.max(0, str.length * 6 * scale - scale);
}

/**
 * Menggambar teks pixel.
 * opts: { color, scale, align: 'left'|'center'|'right', shadow: warna bayangan, glow: warna glow }
 */
export function drawText(ctx, str, x, y, opts = {}) {
  const scale = opts.scale || 1;
  const color = opts.color || '#ffffff';
  str = String(str).toUpperCase();
  const w = textWidth(str, scale);
  let sx = Math.round(x);
  if (opts.align === 'center') sx = Math.round(x - w / 2);
  else if (opts.align === 'right') sx = Math.round(x - w);
  const sy = Math.round(y);

  const pass = (ox, oy, col) => {
    ctx.fillStyle = col;
    let cx = sx + ox;
    for (const ch of str) {
      const g = GLYPHS[ch] || GLYPHS['?'];
      for (let row = 0; row < FONT_H; row++) {
        const bits = g[row];
        if (!bits) continue;
        let col0 = -1;
        for (let c = 0; c <= FONT_W; c++) { // gabungkan piksel horizontal berurutan jadi satu rect
          const on = c < FONT_W && (bits >> (FONT_W - 1 - c)) & 1;
          if (on && col0 < 0) col0 = c;
          if (!on && col0 >= 0) {
            ctx.fillRect(cx + col0 * scale, sy + oy + row * scale, (c - col0) * scale, scale);
            col0 = -1;
          }
        }
      }
      cx += 6 * scale;
    }
  };

  if (opts.glow) {
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * 0.25;
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) pass(ox * scale, oy * scale, opts.glow);
    ctx.globalAlpha = prev;
  }
  if (opts.shadow) pass(scale, scale, opts.shadow);
  pass(0, 0, color);
}

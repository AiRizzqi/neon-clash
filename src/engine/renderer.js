/* =====================================================================
 * NEON CLASH — src/engine/renderer.js
 * ---------------------------------------------------------------------
 * Penggambar prosedural:
 *   - Arena animasi (langit, bulan, hujan, lava, petir, dst.)
 *   - Karakter (memakai sprites.js), bayangan, aura, afterimage
 *   - Proyektil, HUD pertarungan, banner, dan debug overlay
 *   - Preview karakter untuk menu & layar judul
 *
 * Semua metode menerima `ctx` (CanvasRenderingContext2D) — resolusi
 * internal 480x270. Animasi latar dihitung dari waktu `t` (detik),
 * sehingga tidak perlu menyimpan state partikel.
 * ===================================================================== */

import { drawText, textWidth } from './pixelfont.js';
import { drawFighterSprite, previewAnim } from './sprites.js';
import { STAGE, STATE } from './fighter.js';
import { MODE_BALANCE } from './characterModes.js';
import { BALANCE, CHARACTERS, getCharPalette } from '../data/characters.js';
import { ARENAS } from '../data/arenas.js';

export const W = 480;
export const H = 270;
const FLOOR_TOP = 212; // tepi atas permukaan lantai (kaki berdiri di STAGE.floorY = 225)

/* ---------------- utilitas warna & bentuk ---------------- */
const hexCache = {};
function hex(c) {
  if (!hexCache[c]) { const n = parseInt(c.slice(1), 16); hexCache[c] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  return hexCache[c];
}
function mixHex(a, b, t) {
  const A = hex(a), B = hex(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}
function sampleStops(stops, k) {
  k = Math.max(0, Math.min(0.9999, k));
  const seg = k * (stops.length - 1);
  const i = Math.floor(seg);
  return mixHex(stops[i], stops[i + 1], seg - i);
}
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const mod = (v, m) => ((v % m) + m) % m;

/** Lingkaran piksel terisi. */
function circle(ctx, cx, cy, r) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.3);
    ctx.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
  }
}
/** Elips terisi (untuk awan). */
function blob(ctx, cx, cy, w, h) {
  for (let dy = -h; dy <= h; dy += 2) {
    const half = w * Math.sqrt(Math.max(0, 1 - (dy / h) * (dy / h)));
    ctx.fillRect(Math.round(cx - half), Math.round(cy + dy), Math.round(half * 2), 2);
  }
}

/** Tingkat kilat petir pada waktu t (0..1) + id kilat (untuk bentuk sambaran). */
export function lightningLevel(t) {
  const P = 5.2;
  const b = Math.floor(t / P);
  const local = t - b * P;
  if (hash(b * 1.7) < 0.25) return { l: 0, b };      // beberapa siklus tanpa petir
  const start = hash(b * 3.3) * 3.2 + 0.4;
  const d = local - start;
  if (d < 0 || d > 0.5) return { l: 0, b, d };
  const flick = Math.sin(d * 60) > -0.2 ? 1 : 0.35;
  return { l: (1 - d / 0.5) * flick, b, d };
}

/* =====================================================================
 * ELEMEN LATAR ARENA — tiap fungsi (ctx, el, t, arena)
 * ===================================================================== */
const ELEMENTS = {
  stars(ctx, el, t) {
    ctx.fillStyle = '#cfd8ff';
    for (let i = 0; i < el.count; i++) {
      ctx.globalAlpha = (0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i * 1.9))) * 0.9;
      const s = i % 6 === 0 ? 2 : 1;
      ctx.fillRect(Math.floor(hash(i * 3.1) * W), Math.floor(hash(i * 7.7 + 1) * 135), s, s);
    }
    ctx.globalAlpha = 1;
  },

  moon(ctx, el, t, arena, fx) {
    const surge = fx ? fx.moonPulse : 0;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = surge > 0.2 ? '#ff6a78' : el.color;
    const pulse = 0.8 + 0.2 * Math.sin(t * 1.2) + surge * 1.4;
    for (let k = 8; k >= 1; k--) { ctx.globalAlpha = (0.035 + surge * 0.025) * pulse; circle(ctx, el.x, el.y, el.r + k * (6 + surge * 3)); }
    ctx.restore();
    ctx.fillStyle = el.color;
    circle(ctx, el.x, el.y, el.r);
    // gerhana: bayangan gelap bergeser -> tersisa bulan sabit merah menyala
    ctx.fillStyle = sampleStops(arena.sky, el.y / FLOOR_TOP);
    circle(ctx, el.x + 8, el.y - 4, el.r - 3);
    ctx.fillStyle = '#ffb0a0';
    ctx.globalAlpha = Math.min(1, 0.6 + 0.3 * Math.sin(t * 2) + surge * 0.4);
    ctx.fillRect(el.x - el.r + 2, el.y + 6, 2, 8);
    ctx.globalAlpha = 1;
  },

  mountains(ctx, el, t, arena) {
    for (let layer = 0; layer < 2; layer++) {
      ctx.fillStyle = layer === 0 ? mixHex(el.color, '#3a1030', 0.35) : el.color;
      const off = layer * 60;
      for (let x = 0; x < W; x += 4) {
        const h = 26 + layer * 10 + Math.sin((x + off) * 0.02) * 14 + Math.sin((x + off) * 0.052 + 1) * 8 + Math.sin((x + off) * 0.011 + 2) * 16;
        ctx.fillRect(x, el.base - h + layer * 12, 4, h + 30);
      }
    }
  },

  dojo(ctx, el, t) {
    const cx = el.x, c = el.color;
    ctx.fillStyle = c;
    const roof = (y0, rows, h0, h1, tip) => {
      for (let i = 0; i < rows; i++) {
        const half = Math.round(h0 + (h1 - h0) * Math.pow(i / (rows - 1), 0.85));
        ctx.fillRect(cx - half, y0 + i, half * 2, 1);
      }
      ctx.fillRect(cx - h1 - tip, y0 + rows - 5, tip + 2, 3);  // ujung atap melengkung ke atas
      ctx.fillRect(cx + h1 - 2, y0 + rows - 5, tip + 2, 3);
    };
    ctx.fillRect(cx - 3, 104, 6, 10);                      // puncak
    roof(112, 18, 12, 52, 7);                              // atap atas
    ctx.fillRect(cx - 38, 130, 76, 22);                    // dinding tengah
    roof(150, 18, 40, 82, 8);                              // atap bawah
    ctx.fillRect(cx - 62, 168, 124, 44);                   // dinding bawah
    for (const px of [-58, -30, 0, 30, 56]) ctx.fillRect(cx + px, 168, 4, 44); // tiang
    // jendela kertas bercahaya hangat
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const wx = cx - 52 + i * 30 + (i > 1 ? 6 : 0);
      const fl = 0.55 + 0.25 * Math.sin(t * 3 + i * 2) + hash(Math.floor(t * 8) + i) * 0.1;
      ctx.globalAlpha = fl * 0.55; ctx.fillStyle = '#ff8a3a';
      ctx.fillRect(wx, 178, 20, 20);
      ctx.globalAlpha = fl * 0.18;
      ctx.fillRect(wx - 3, 175, 26, 26);
    }
    ctx.restore();
    // gerbang torii kecil di kanan
    ctx.fillStyle = c;
    ctx.fillRect(cx + 150, 150, 4, 62); ctx.fillRect(cx + 188, 150, 4, 62);
    ctx.fillRect(cx + 144, 146, 54, 5); ctx.fillRect(cx + 148, 158, 46, 3);
  },

  lanterns(ctx, el, t) {
    el.xs.forEach((x, i) => {
      const len = el.len[i];
      const sway = Math.sin(t * 1.4 + i * 1.3) * 3.5;
      ctx.fillStyle = '#3a2a2a';
      for (let yy = 0; yy < len; yy++) ctx.fillRect(Math.round(x + sway * Math.pow(yy / len, 2)), yy, 1, 1);
      const lx = Math.round(x + sway) - 5, ly = len;
      const fl = 0.8 + 0.2 * Math.sin(t * 9 + i * 4) * hash(Math.floor(t * 6) + i);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff5a2a';
      ctx.globalAlpha = 0.14 * fl; circle(ctx, lx + 5, ly + 7, 26);
      ctx.globalAlpha = 0.18 * fl; circle(ctx, lx + 5, ly + 7, 14);
      ctx.restore();
      ctx.fillStyle = '#05030a'; ctx.fillRect(lx - 1, ly - 1, 12, 16);
      ctx.fillStyle = '#d8281e'; ctx.fillRect(lx, ly, 10, 14);
      ctx.fillStyle = '#7a120c'; ctx.fillRect(lx, ly + 4, 10, 1); ctx.fillRect(lx, ly + 9, 10, 1);
      ctx.fillStyle = '#ffb060'; ctx.fillRect(lx + 3, ly + 3, 4, 8);
      ctx.fillStyle = '#2a1410'; ctx.fillRect(lx + 1, ly - 3, 8, 3); ctx.fillRect(lx + 1, ly + 14, 8, 2);
    });
  },

  sakura(ctx, el, t) {
    ctx.save();
    for (let i = 0; i < el.count; i++) {
      const sp = 16 + hash(i + 7) * 24;
      const x = mod(hash(i) * (W + 80) + t * sp, W + 80) - 40 + Math.sin(t * 1.8 + i) * 8;
      const y = mod(hash(i + 3) * (H + 30) + t * (12 + hash(i + 5) * 12), H + 30) - 15;
      const flip = Math.sin(t * 4 + i * 2) > 0;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.22; ctx.fillStyle = '#ff6ab0';
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 6, 5);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.95; ctx.fillStyle = flip ? '#ffb3dc' : '#ff7ec0';
      ctx.fillRect(Math.round(x), Math.round(y), flip ? 3 : 2, flip ? 2 : 3);
    }
    ctx.restore();
  },

  buildings(ctx, el, t) {
    const gap = el.gap ?? 2;
    let x = -8, idx = 0;
    while (x < W + 10) {
      const w = Math.round(el.minW + hash(el.seed * 13 + idx) * (el.maxW - el.minW));
      const h = Math.round(el.minH + hash(el.seed * 29 + idx * 1.7) * (el.maxH - el.minH));
      const top = el.base - h;
      ctx.fillStyle = el.color;
      ctx.fillRect(x, top, w, h + 4);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(x, top, 1, h);
      if (hash(el.seed + idx * 3.3) > 0.55) ctx.fillRect(x + (w >> 1), top - 7, 1, 7);
      // jendela
      const thr = el.sparse ? 0.1 : 0.32;
      for (let wx = x + 3; wx < x + w - 3; wx += 6) {
        for (let wy = top + 5; wy < el.base - 6; wy += 8) {
          const hv = hash(el.seed * 31 + wx * 7.1 + wy * 3.3);
          if (hv > thr) continue;
          if (hv < 0.04 && Math.sin(t * 3 + wx) > 0.5) continue; // jendela berkedip
          ctx.fillStyle = el.windows[Math.floor(hv * 100) % el.windows.length];
          ctx.globalAlpha = 0.75;
          ctx.fillRect(wx, wy, 2, 3);
          ctx.globalAlpha = 1;
        }
      }
      x += w + gap;
      idx++;
    }
  },

  billboards(ctx, el, t, arena, fx) {
    const surge = fx ? fx.neonSurge : 0;
    for (const b of el.items) {
      const flick = surge > 0.1 ? (Math.floor(t * 40 + b.phase) % 2 === 0) : true;
      const on = flick && (Math.sin(t * 2.6 + b.phase * 1.7) > -0.7 || hash(Math.floor(t * 14) + b.phase) > 0.5);
      // tiang penyangga
      ctx.fillStyle = '#05050c';
      ctx.fillRect(b.x + 6, b.y + b.h, 2, 20); ctx.fillRect(b.x + b.w - 8, b.y + b.h, 2, 20);
      ctx.fillStyle = '#090614';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      if (on) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.12 + surge * 0.16; ctx.fillRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
        ctx.globalAlpha = 0.14 + surge * 0.18; ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        ctx.restore();
      }
      const col = on ? b.color : '#3a2a44';
      ctx.fillStyle = col;
      ctx.fillRect(b.x, b.y, b.w, 1); ctx.fillRect(b.x, b.y + b.h - 1, b.w, 1);
      ctx.fillRect(b.x, b.y, 1, b.h); ctx.fillRect(b.x + b.w - 1, b.y, 1, b.h);
      const sc = textWidth(b.text, 2) + 8 <= b.w && b.h >= 18 ? 2 : 1;
      drawText(ctx, b.text, b.x + b.w / 2, b.y + (b.h - 7 * sc) / 2 + 0, { color: on ? '#ffffff' : '#4a3a58', scale: sc, align: 'center', glow: on ? b.color : null });
    }
  },

  rain(ctx, el, t, arena, fx) {
    const gust = fx ? fx.stormGust : 0;
    const slant = 70 + gust * 90;
    const dxTail = gust > 0.3 ? -2 : -1;
    ctx.fillStyle = el.light ? '#b8d0ff' : '#8fb4ff';
    for (let i = 0; i < el.count; i++) {
      const sp = 260 + gust * 110 + hash(i * 1.3) * 120;
      const x = mod(hash(i * 1.7) * (W + 80) - t * slant, W + 80) - 20;
      const y = mod(hash(i * 2.3) * (H + 20) + t * sp, H + 20) - 10;
      ctx.globalAlpha = 0.25 + hash(i * 5.1) * 0.35 + gust * 0.12;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 3);
      ctx.fillRect(Math.round(x) + dxTail, Math.round(y) + 3, 1, 3);
    }
    // percikan di lantai
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 14; i++) {
      const ph = (t * 6 + i * 3.7) % 1;
      if (ph > 0.5) continue;
      const s = Math.floor(t * 6 + i * 3.7);
      const sx = hash(s * 1.31 + i) * W, sy = FLOOR_TOP + 6 + hash(s * 2.7 + i) * 22;
      ctx.fillRect(Math.round(sx) - 2, Math.round(sy), 5, 1);
      ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 1, 1); ctx.fillRect(Math.round(sx) + 1, Math.round(sy) - 1, 1, 1);
    }
    ctx.globalAlpha = 1;
  },

  lavaFalls(ctx, el, t) {
    for (const x of el.xs) {
      ctx.fillStyle = '#4a0c00';
      ctx.fillRect(x, 0, 9, 190);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff5a10';
      ctx.globalAlpha = 0.07; ctx.fillRect(x - 14, 0, 37, 190);
      ctx.restore();
      for (let j = 0; j < 9; j++) {
        const yy = mod(t * (46 + hash(x + j) * 30) + j * 24 + x, 200) - 10;
        ctx.fillStyle = '#ff7a1a'; ctx.fillRect(x + 1, yy, 7, 12);
        ctx.fillStyle = '#ffd24a'; ctx.fillRect(x + 3, yy + 2, 3, 7);
      }
      ctx.fillStyle = '#ff7a1a'; ctx.fillRect(x - 2, 0, 13, 3);
    }
  },

  lavaRiver(ctx, el, t, arena, fx) {
    const surge = fx ? fx.lavaSurge : 0;
    const { top, h } = el;
    for (let r = 0; r < h; r += 2) {
      ctx.fillStyle = mixHex('#7a1400', surge > 0.2 ? '#ffae30' : '#ff7a1a', Math.min(1, 0.25 + 0.45 * (r / h) + surge * 0.3));
      ctx.fillRect(0, top + r, W, 2);
    }
    for (let i = 0; i < 26; i++) {
      const x = mod(hash(i) * (W + 60) + t * (10 + hash(i + 1) * 14), W + 60) - 30;
      const y = top + 2 + Math.floor(hash(i + 2) * (h - 6));
      const w = 12 + hash(i + 3) * 26;
      ctx.fillStyle = hash(i + 4) > 0.5 ? '#ffd24a' : '#ff9a2a';
      ctx.fillRect(Math.round(x), y, Math.round(w), 2);
    }
    // Gelombang panas pixel art + cahaya lava yang meningkat saat Special
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 14; k++) {
      ctx.globalAlpha = (0.012 + surge * 0.022) * (14 - k) * (0.85 + 0.15 * Math.sin(t * 2));
      ctx.fillStyle = '#ff6a00';
      const waveX = Math.round(Math.sin(t * 4 + k * 0.9) * (3 + surge * 4));
      ctx.fillRect(waveX, top - k * 3, W, 2);
    }
    ctx.restore();
    ctx.fillStyle = '#200806';
    ctx.fillRect(0, top - 2, W, 2);
  },

  ruins(ctx, el, t) {
    const pillars = [[10, 18, 128], [78, 14, 84], [388, 16, 112], [452, 20, 156], [190, 14, 132], [276, 14, 128]];
    const jag = (x, w, topY, seed) => {
      for (let cx = 0; cx < w; cx += 2) {
        const off = Math.floor(hash(seed + cx * 0.7) * 9);
        ctx.fillRect(x + cx, topY + off, 2, FLOOR_TOP - topY - off + 2);
      }
    };
    ctx.fillStyle = el.color;
    pillars.forEach(([x, w, h], i) => jag(x, w, FLOOR_TOP - h, i * 11));
    // balok lengkung di tengah
    jag(184, 108, 80, 77);
    ctx.fillRect(184, 90, 108, 10);
    // pecahan batu melayang
    for (let i = 0; i < 5; i++) {
      const fx = 100 + i * 62 + Math.sin(t * 0.6 + i) * 4, fy = 110 + Math.sin(t * 0.8 + i * 2) * 6 + (i % 2) * 20;
      ctx.fillRect(Math.round(fx), Math.round(fy), 6 + (i % 3) * 2, 4);
    }
    // sisi pilar yang terkena cahaya lava + retakan menyala
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ff6a00';
    ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 2);
    pillars.forEach(([x, w, h]) => ctx.fillRect(x, FLOOR_TOP - h + 10, 1, h - 10));
    ctx.fillRect(184, 90, 108, 1);
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 3);
    for (let i = 0; i < 6; i++) ctx.fillRect(195 + i * 16, 94 + (i % 2) * 2, 2, 5);
    ctx.restore();
  },

  embers(ctx, el, t) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < el.count; i++) {
      const sp = 12 + hash(i + 4) * 22;
      const y = H - mod(t * sp + hash(i + 1) * 300, 300);
      if (y < -4) continue;
      const x = hash(i) * W + Math.sin(t * 0.8 + i * 1.7) * 12;
      const fade = Math.min(1, y / 120) * (0.5 + 0.5 * Math.sin(t * 6 + i));
      const big = i % 4 === 0 ? 2 : 1;
      ctx.fillStyle = i % 3 ? '#ff7a1a' : '#ffd24a';
      ctx.globalAlpha = 0.2 * fade; ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, big + 2, big + 2);
      ctx.globalAlpha = Math.min(1, fade * 1.5); ctx.fillRect(Math.round(x), Math.round(y), big, big);
    }
    ctx.restore();
  },

  clouds(ctx, el, t) {
    const lt = lightningLevel(t).l;
    ctx.fillStyle = mixHex(el.color, '#8aa0d0', Math.min(1, lt * 0.7));
    ctx.globalAlpha = el.layer === 1 ? 0.88 : 1;
    for (let i = 0; i < el.count; i++) {
      const w = 60 + hash(i * 4.1 + el.layer * 9) * 60, h = 12 + hash(i * 2.2 + el.layer) * 10;
      const x = mod(hash(i * 5.3 + el.layer * 11) * (W + 260) + t * el.speed, W + 260) - 130;
      const y = el.y + hash(i * 3.1 + el.layer * 5) * 34;
      blob(ctx, x, y, w * 0.6, h);
      blob(ctx, x + w * 0.3, y - h * 0.4, w * 0.45, h * 0.9);
      blob(ctx, x - w * 0.3, y - h * 0.2, w * 0.4, h * 0.8);
    }
    ctx.globalAlpha = 1;
  },

  lightning(ctx, el, t, arena, fx) {
    const base = lightningLevel(t);
    const koFlash = fx ? fx.stormLightning : 0;
    const l = Math.max(base.l, koFlash);
    const b = koFlash > 0.05 ? 99 : base.b;
    const d = koFlash > 0.05 ? 0.1 : base.d;
    if (l <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#8fb0ff';
    ctx.globalAlpha = l * 0.48;
    ctx.fillRect(0, 0, W, FLOOR_TOP);
    if (d < 0.28) { // garis sambaran petir bergerigi (termasuk sambaran K.O.!)
      let x = hash(b * 5.5) * 320 + 80, y = 0, i = 0;
      ctx.globalAlpha = 1;
      while (y < 190) {
        const nx = x + (hash(b * 7 + i) - 0.5) * 30, ny = y + 11;
        ctx.fillStyle = '#ffffff';
        const n = 12;
        for (let k = 0; k < n; k++) ctx.fillRect(Math.round(x + (nx - x) * k / n), Math.round(y + (ny - y) * k / n), 2, 2);
        ctx.fillStyle = '#6aa8ff'; ctx.globalAlpha = 0.4;
        ctx.fillRect(Math.round(nx) - 2, Math.round(ny) - 2, 6, 6);
        ctx.globalAlpha = 1;
        x = nx; y = ny; i++;
      }
    }
    ctx.restore();
  },

  towerLights(ctx, el, t) {
    el.xs.forEach((x, i) => {
      const y = el.y[i];
      ctx.fillStyle = '#04060c';
      ctx.fillRect(x, y, 2, 214 - y);
      ctx.fillRect(x - 3, y + 14, 8, 1); ctx.fillRect(x - 5, y + 30, 12, 1);
      const on = ((t * 1.1 + i * 0.37) % 1) < 0.35;
      if (on) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#ff2a2a';
        ctx.globalAlpha = 0.25; circle(ctx, x + 1, y, 8);
        ctx.globalAlpha = 0.5; circle(ctx, x + 1, y, 4);
        ctx.restore();
        ctx.fillStyle = '#ff6a6a'; ctx.fillRect(x, y - 1, 3, 3);
      }
    });
  },

  beacon(ctx, el, t) {
    ctx.fillStyle = '#04060c';
    ctx.fillRect(el.x - 1, el.y, 3, 214 - el.y);
    ctx.fillRect(el.x - 6, el.y + 18, 13, 2);
    const a = t * 1.3, L = 230;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const dx = Math.cos(a), dy = Math.sin(a) * 0.25;
    const front = dx; // sinar tampak terang saat mengarah ke penonton
    ctx.globalAlpha = 0.05 + 0.1 * Math.max(0, front);
    ctx.fillStyle = '#ffe9a0';
    ctx.beginPath();
    ctx.moveTo(el.x, el.y);
    ctx.lineTo(el.x + dx * L - 4, el.y + dy * L - 26 * Math.abs(dx) - 8);
    ctx.lineTo(el.x + dx * L - 4, el.y + dy * L + 26 * Math.abs(dx) + 8);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.6; circle(ctx, el.x, el.y, 3);
    ctx.restore();
    ctx.fillStyle = '#fff0b0'; ctx.fillRect(el.x - 1, el.y - 1, 3, 3);
  },

  railing(ctx) {
    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 186, W, 3);
    ctx.fillRect(0, 200, W, 2);
    for (let x = 4; x < W; x += 26) ctx.fillRect(x, 186, 3, 28);
    ctx.fillStyle = 'rgba(106,168,255,0.25)';
    ctx.fillRect(0, 186, W, 1);
  },
};

const FOREGROUND = new Set(['sakura', 'rain', 'embers']);

/* =====================================================================
 * KELAS RENDERER
 * ===================================================================== */
export class Renderer {
  constructor() {
    this.vignette = null;
  }

  /* ---------------- ARENA ---------------- */
  drawArena(ctx, arena, t, arenaFx = null) {
    // Langit berpita-pita (tampilan pixel art)
    const BANDS = 30;
    for (let i = 0; i < BANDS; i++) {
      const y0 = Math.floor(i * FLOOR_TOP / BANDS), y1 = Math.floor((i + 1) * FLOOR_TOP / BANDS);
      ctx.fillStyle = sampleStops(arena.sky, i / (BANDS - 1));
      ctx.fillRect(0, y0, W, y1 - y0 + 1);
    }
    ctx.globalAlpha = 1;
    for (const el of arena.elements) if (!FOREGROUND.has(el.type)) ELEMENTS[el.type]?.(ctx, el, t, arena, arenaFx);
    this.drawFloor(ctx, arena, t, arenaFx);
    for (const el of arena.elements) if (FOREGROUND.has(el.type)) ELEMENTS[el.type]?.(ctx, el, t, arena, arenaFx);
    ctx.globalAlpha = 1;
  }

  drawFloor(ctx, arena, t, arenaFx = null) {
    const f = arena.floor;
    ctx.fillStyle = f.color;
    ctx.fillRect(0, FLOOR_TOP, W, H - FLOOR_TOP);
    ctx.fillStyle = f.top;
    ctx.fillRect(0, FLOOR_TOP, W, 4);
    // cahaya arena di tepi lantai
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = arena.light;
    for (let i = 0; i < 12; i++) { ctx.globalAlpha = 0.06 * (1 - i / 12); ctx.fillRect(0, FLOOR_TOP + i, W, 1); }
    ctx.globalAlpha = 0.5; ctx.fillRect(0, FLOOR_TOP, W, 1);
    ctx.restore();

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    const persp = (n, spread) => { // garis perspektif menuju titik hilang di tengah
      for (let i = -n; i <= n; i++) {
        for (let y = FLOOR_TOP + 2; y < H; y++) {
          const k = (y - FLOOR_TOP) / (H - FLOOR_TOP);
          ctx.fillRect(Math.round(W / 2 + i * (spread * 0.4 + spread * k * 1.3)), y, 1, 1);
        }
      }
    };
    if (f.type === 'planks') {
      persp(9, 26);
      ctx.fillRect(0, FLOOR_TOP + 10, W, 1); ctx.fillRect(0, FLOOR_TOP + 22, W, 1); ctx.fillRect(0, FLOOR_TOP + 38, W, 1);
    } else if (f.type === 'wet') {
      const surge = arenaFx ? arenaFx.neonSurge : 0;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // pantulan neon di lantai basah (bergetar halus & menguat saat impact besar)
      const items = (arena.elements.find((e) => e.type === 'billboards') || { items: [] }).items;
      for (const b of items) {
        for (let r = 0; r < 44; r += 2) {
          const sh = Math.sin(t * 3 + r * 0.7 + b.phase) * 2;
          ctx.globalAlpha = (0.13 + surge * 0.14) * (1 - r / 44);
          ctx.fillStyle = b.color;
          ctx.fillRect(Math.round(b.x + sh), FLOOR_TOP + 3 + r, b.w, 2);
        }
      }
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      persp(7, 34);
    } else if (f.type === 'stone') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff6a00';
      for (let i = 0; i < 7; i++) {
        ctx.globalAlpha = 0.3 + 0.2 * Math.sin(t * 2 + i);
        let x = hash(i * 2.3) * W, y = FLOOR_TOP + 6;
        for (let s = 0; s < 6; s++) {
          const nx = x + (hash(i * 9 + s) - 0.4) * 26, ny = y + 6 + hash(i * 5 + s) * 4;
          const n = 8;
          for (let k = 0; k < n; k++) ctx.fillRect(Math.round(x + (nx - x) * k / n), Math.round(y + (ny - y) * k / n), 1, 1);
          x = nx; y = ny;
        }
      }
      ctx.restore();
      ctx.fillRect(0, FLOOR_TOP + 14, W, 1); ctx.fillRect(0, FLOOR_TOP + 30, W, 1);
      persp(8, 30);
    } else { // concrete
      persp(10, 24);
      ctx.fillRect(0, FLOOR_TOP + 12, W, 1); ctx.fillRect(0, FLOOR_TOP + 26, W, 1); ctx.fillRect(0, FLOOR_TOP + 42, W, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = f.line; ctx.globalAlpha = 0.08;
      ctx.fillRect(0, FLOOR_TOP + 5, W, 2);
      ctx.restore();
    }
  }

  /** Overlay arena setelah karakter: kilat memantul + vignette gelap di tepi layar. */
  drawArenaOverlay(ctx, arena, t) {
    if (arena.elements.some((e) => e.type === 'lightning')) {
      const { l } = lightningLevel(t);
      if (l > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = l * 0.14; ctx.fillStyle = '#6aa8ff';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
    if (!this.vignette) {
      const g = ctx.createRadialGradient(W / 2, H / 2, 90, W / 2, H / 2, 290);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.5)');
      this.vignette = g;
    }
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------------- KARAKTER ---------------- */
  drawFighter(ctx, f) {
    const data = f.data;
    const pal = f.colors || data.colors;
    const acc = pal.accent;
    const lift = STAGE.floorY - f.y;
    // bayangan di lantai (mengecil saat melompat tinggi)
    const sw = Math.max(8, Math.round((data.body.width + 10) * (1 - Math.min(lift, 90) / 160)));
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(Math.round(f.x - sw / 2), STAGE.floorY - 1, sw, 3);
    ctx.fillRect(Math.round(f.x - sw / 2 + 2), STAGE.floorY - 2, sw - 4, 1);
    ctx.fillRect(Math.round(f.x - sw / 2 + 2), STAGE.floorY + 2, sw - 4, 1);

    // Afterimage (bayangan sisa saat dash / jurus cepat)
    if (f.afterimages.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const a of f.afterimages) {
        drawFighterSprite(ctx, data, a, { palette: pal, tint: acc, alpha: (a.life / a.maxLife) * 0.45, x: a.x, y: a.y, facing: a.facing });
      }
      ctx.restore();
    }

    const chargingUnblock = f.isAttacking() && f.moveKey === 'unblock' && f.phase() === 'startup';

    // Aura saat energi penuh (jurus spesial siap)
    if (f.energy >= BALANCE.maxEnergy && f.state !== STATE.KO && !(f.isAttacking() && f.moveKey === 'special')) {
      const t = f.tick;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = acc;
      const rr = 15 + Math.sin(t * 0.2) * 2;
      ctx.globalAlpha = 0.4;
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        ctx.fillRect(Math.round(f.x + Math.cos(a) * rr), Math.round(STAGE.floorY + Math.sin(a) * rr * 0.28), 2, 1);
      }
      for (let i = 0; i < 5; i++) {
        const k = ((t * 0.02 + i / 5) % 1);
        ctx.globalAlpha = 0.7 * (1 - k);
        ctx.fillRect(Math.round(f.x - 12 + i * 6 + Math.sin(t * 0.3 + i) * 2), Math.round(f.y - k * 58), 2, 2);
      }
      ctx.restore();
    }

    // Aura charge Unblockable berwarna khas karakter (Kaze Cyan, Volt Yellow, Sora Magenta, Titan-X Red)
    const ubColor = (f.move && f.move.color) || acc;
    if (chargingUnblock) {
      const t = f.tick;
      const prog = f.atkFrame / Math.max(1, f.move.startupFrames);
      const cy = f.y - data.body.height * 0.55;
      const pulse = 0.65 + 0.35 * Math.sin(t * 0.65);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (0.16 + prog * 0.2) * pulse;
      ctx.fillStyle = ubColor;
      circle(ctx, f.x, cy, 18 + prog * 8 + Math.sin(t * 0.5) * 2);
      ctx.globalAlpha = (0.18 + prog * 0.22) * pulse;
      ctx.fillStyle = data.colors.accent2 || '#ffffff';
      circle(ctx, f.x, cy, 11 + prog * 5);
      // Cincin lantai berdenyut sesuai warna karakter
      const rr = 19 + (1 - prog) * 11;
      ctx.globalAlpha = 0.72 * pulse;
      ctx.fillStyle = ubColor;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2 + t * 0.08;
        ctx.fillRect(Math.round(f.x + Math.cos(a) * rr), Math.round(STAGE.floorY + Math.sin(a) * rr * 0.3), 2, 2);
      }
      ctx.restore();
    }

    // Indikator Super Armor terbatas (Titan-X akhir startup Overload Crusher / Reactor Mode)
    if (f.hasSuperArmor()) {
      const hb = f.getHurtbox();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(f.tick * 0.9);
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(hb.x) - 2, Math.round(hb.y) - 2, Math.round(hb.w) + 4, Math.round(hb.h) + 4);
      ctx.restore();
    }

    // Cincin aura lantai proporsional saat Character Mode aktif (tanpa mengganggu visibilitas)
    if (f.modeActive && f.state !== STATE.KO) {
      const mc = f.modeCfg?.color || acc;
      const t = f.tick;
      const rr = 17 + Math.sin(t * 0.25) * 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = mc;
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2 + t * 0.06;
        ctx.fillRect(Math.round(f.x + Math.cos(ang) * rr), Math.round(STAGE.floorY + Math.sin(ang) * rr * 0.26), 2, 1);
      }
      ctx.restore();
    }

    drawFighterSprite(ctx, data, f.getAnim(), { palette: pal, flash: f.hitFlash > 0 || f.armorFlash > 0, x: f.x, y: f.y, facing: f.facing });

    // Penanda jendela Unique Defense Reversal (input manual terbuka!)
    if (f.reversalWindow > 0 && f.state !== STATE.KO && f.state !== STATE.FINISHER) {
      drawText(ctx, 'REV!', Math.round(f.x), Math.round(f.y - data.body.height - 14), {
        color: f.modeCfg?.color || '#ffe14a', scale: 1, align: 'center', shadow: '#000',
      });
    }

    // Kilau peringatan (glint star) di tubuh karakter selama charge Unblockable
    if (chargingUnblock) {
      const t = f.tick;
      const prog = f.atkFrame / Math.max(1, f.move.startupFrames);
      const gx = Math.round(f.x - f.facing * 4);
      const gy = Math.round(f.y - data.body.height * 0.62);
      const arm = Math.round(6 + prog * 9 + Math.sin(t * 0.8) * 2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = ubColor;
      ctx.fillRect(gx - arm, gy - 1, arm * 2 + 1, 3);
      ctx.fillRect(gx - 1, gy - arm, 3, arm * 2 + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(gx - Math.round(arm * 0.55), gy, Math.round(arm * 1.1) + 1, 1);
      ctx.fillRect(gx, gy - Math.round(arm * 0.55), 1, Math.round(arm * 1.1) + 1);
      ctx.fillRect(gx - 1, gy - 1, 3, 3);
      ctx.restore();
    }

    // Indikator singkat jendela Throw Break (tekan J!)
    if (f.state === STATE.THROW_BREAK_WINDOW) {
      drawText(ctx, 'J!', Math.round(f.x), Math.round(f.y - data.body.height - 12), { color: '#00f0ff', scale: 1, align: 'center', shadow: '#000' });
    }

    // Efek perisai cyan berkilau di depan karakter saat PERFECT PARRY berhasil
    if (f.parryFlash > 0) {
      const k = f.parryFlash / 14;
      const sx = Math.round(f.x + f.facing * (data.body.width * 0.65));
      const sy = Math.round(f.y - data.body.height * 0.52);
      const r = Math.round(18 + (1 - k) * 6);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let a = -1.15; a <= 1.15; a += 0.1) {
        const px = Math.round(sx + f.facing * Math.cos(a) * (r * 0.45));
        const py = Math.round(sy + Math.sin(a) * r);
        ctx.globalAlpha = k * 0.35; ctx.fillStyle = '#00f0ff';
        ctx.fillRect(px - 2, py - 2, 5, 5);
        ctx.globalAlpha = k * 0.95; ctx.fillStyle = '#b6fbff';
        ctx.fillRect(px - 1, py - 1, 3, 3);
        ctx.globalAlpha = k; ctx.fillStyle = '#ffffff';
        ctx.fillRect(px, py, 1, 1);
      }
      ctx.restore();
    }

    // Kilatan aksen emas/merah tipis saat terkena Counter Hit
    if (f.counterFlash > 0) {
      const hb = f.getHurtbox();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (f.counterFlash / 10) * 0.45;
      ctx.strokeStyle = '#ffe14a';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(hb.x) - 1, Math.round(hb.y) - 1, Math.round(hb.w) + 2, Math.round(hb.h) + 2);
      ctx.restore();
    }
  }

  drawProjectile(ctx, p, t) {
    const pal = p.owner.colors || p.owner.data.colors;
    const dir = p.dir, col = pal.accent, col2 = pal.accent2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // jejak energi di belakang
    for (let k = 4; k >= 0; k--) {
      ctx.globalAlpha = 0.14 * (5 - k) / 5;
      ctx.fillStyle = col;
      const ox = p.x - dir * k * 7;
      for (let a = -1.15; a <= 1.15; a += 0.12) {
        ctx.fillRect(Math.round(ox + dir * Math.cos(a) * 10 - dir * 3), Math.round(p.y + Math.sin(a) * p.h * 0.5), 3, 2);
      }
    }
    // bulan sabit energi
    const R = 11;
    for (let a = -1.2; a <= 1.2; a += 0.05) {
      const w = Math.max(1, Math.round(5 * Math.cos(a * 0.9)));
      const px = p.x + dir * (Math.cos(a) * R - 4), py = p.y + Math.sin(a) * p.h * 0.5;
      ctx.globalAlpha = 0.35; ctx.fillStyle = col;
      ctx.fillRect(Math.round(px - dir * w) - 1, Math.round(py) - 1, w + 3, 4);
      ctx.globalAlpha = 1; ctx.fillStyle = col2;
      ctx.fillRect(dir > 0 ? Math.round(px - w) : Math.round(px), Math.round(py), w, 2);
    }
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff';
    for (let a = -0.7; a <= 0.7; a += 0.1) {
      ctx.fillRect(Math.round(p.x + dir * (Math.cos(a) * R - 4)) - (dir > 0 ? 2 : 0), Math.round(p.y + Math.sin(a) * p.h * 0.5), 2, 2);
    }
    ctx.restore();
  }

  /* ---------------- HUD ---------------- */
  drawHUD(ctx, match) {
    const [p1, p2] = match.fighters;
    const t = match.frameCount;
    this.drawHpBar(ctx, p1, 14, 10, 186, 11, 1, t);
    this.drawHpBar(ctx, p2, 280, 10, 186, 11, -1, t);
    this.drawEnergyBar(ctx, p1, 14, 33, 112, 5, 1, t);
    this.drawEnergyBar(ctx, p2, 354, 33, 112, 5, -1, t);
    // Bar Mode Karakter (Meter / Durasi aktif) tepat di bawah bar Energi
    this.drawModeBar(ctx, p1, 14, 41, 92, 4, 1, t);
    this.drawModeBar(ctx, p2, 374, 41, 92, 4, -1, t);

    drawText(ctx, p1.name, 14, 24, { color: p1.colors.accent, shadow: '#000' });
    drawText(ctx, 'P1', 14 + textWidth(p1.name) + 6, 24, { color: '#8a8aa8', shadow: '#000' });
    drawText(ctx, p2.name, 466, 24, { color: p2.colors.accent, shadow: '#000', align: 'right' });
    const p2Tag = match.pvp ? 'P2' : (match.cfg.isBoss ? 'BOSS' : 'CPU');
    drawText(ctx, p2Tag, 466 - textWidth(p2.name) - 6, 24, { color: match.cfg.isBoss ? '#ff5a66' : '#8a8aa8', shadow: '#000', align: 'right' });

    // Timer (atau badge TRAINING di Training Mode)
    const sec = Math.max(0, Math.ceil(match.timer / 60));
    const low = !match.training && sec <= 10 && match.phase === 'fight';
    ctx.fillStyle = '#05050f'; ctx.fillRect(212, 6, 56, 26);
    ctx.fillStyle = match.training ? '#00f0ff' : (low && (t >> 3) % 2 ? '#ff3b4a' : '#3a3a66');
    ctx.fillRect(212, 6, 56, 1); ctx.fillRect(212, 31, 56, 1); ctx.fillRect(212, 6, 1, 26); ctx.fillRect(267, 6, 1, 26);
    if (match.training) {
      drawText(ctx, 'TRAIN', 240, 15, { color: '#00f0ff', scale: 1, align: 'center', glow: '#00f0ff' });
    } else {
      drawText(ctx, String(sec).padStart(2, '0'), 240, 11, { color: low ? '#ff5a66' : '#ffffff', scale: 3, align: 'center', glow: low ? '#ff3b4a' : '#6a6aff' });
    }

    // Indikator ronde (Best of 3 / Survival 1 ronde) + label Arcade / Survival / Training
    if (!match.training) {
      const need = match.roundsToWin || BALANCE.roundsToWin;
      for (let i = 0; i < need; i++) {
        this.drawPip(ctx, 220 - i * 11, 36, p1.colors.accent, i < match.wins[0]);
        this.drawPip(ctx, 260 + i * 11, 36, p2.colors.accent, i < match.wins[1]);
      }
      if (match.cfg.mode === 'arcade') {
        const stTxt = match.cfg.isBoss ? 'FINAL BOSS' : `STG ${match.cfg.arcadeStage}/${match.cfg.arcadeTotal}`;
        drawText(ctx, stTxt, 240, 45, { color: match.cfg.isBoss ? '#ff5a66' : '#ffe14a', align: 'center', shadow: '#000' });
      } else if (match.cfg.mode === 'survival') {
        drawText(ctx, `STREAK ${match.cfg.survivalStreak || 0}`, 240, 45, { color: '#39ff88', align: 'center', shadow: '#000' });
      } else {
        drawText(ctx, 'ROUND ' + match.round, 240, 45, { color: '#7a7a9a', align: 'center', shadow: '#000' });
      }
    } else {
      const slow = match.trainingCtrl && match.trainingCtrl.opts.slowScale < 1 ? ` ${match.trainingCtrl.opts.slowScale}X` : '';
      drawText(ctx, 'TRAIN' + slow, 240, 38, { color: '#6ad8ff', align: 'center', shadow: '#000' });
    }

    // Indikator Defense Break: ikon perisai retak + timer kecil di bawah Mode bar
    this.drawDefBreakBadge(ctx, p1, 14, 49, 1);
    this.drawDefBreakBadge(ctx, p2, 466, 49, -1);

    // Combo counter
    for (const [f, side] of [[p1, 1], [p2, -1]]) {
      if (f.comboHits >= 2) {
        const sc = f.comboTimer > 70 ? 3 : 2;
        drawText(ctx, f.comboHits + ' HIT', side > 0 ? 16 : 464, 62, { color: '#ffe14a', scale: sc, align: side > 0 ? 'left' : 'right', shadow: '#000', glow: '#ff8a00' });
      }
    }

    // Banner nama Signature Combo saat berhasil
    if (match.lastSigCombo) {
      const sc = match.lastSigCombo;
      const alpha = Math.min(1, sc.timer / 20);
      ctx.save();
      ctx.globalAlpha = alpha;
      drawText(ctx, sc.name + '!', W / 2, 56, { color: sc.color, scale: 2, align: 'center', shadow: '#000', glow: sc.color });
      drawText(ctx, sc.notation, W / 2, 73, { color: '#e6e8ff', scale: 1, align: 'center', shadow: '#000' });
      ctx.restore();
    }

    // Panel Training Mode 2.0: Input History (kiri), Frame Data & Combo Scaling + Mode (kanan)
    // Disembunyikan sesaat saat Super Freeze agar Cut-In Special tampil 100% bersih
    if (match.training && match.trainingCtrl && !match.superFreeze?.active) {
      const tc = match.trainingCtrl;
      const ds = tc.dmgStats;
      // 1. Input History P1 (strip tipis pojok kiri, tidak menghalangi karakter)
      const hist = tc.inputHistory;
      ctx.fillStyle = 'rgba(5,5,15,0.62)';
      ctx.fillRect(6, 58, 54, 14 + Math.max(1, hist.length) * 9);
      drawText(ctx, 'INPUTS', 10, 61, { color: p1.colors.accent, shadow: '#000' });
      if (!hist.length) drawText(ctx, '-', 10, 71, { color: '#6a6f94', shadow: '#000' });
      for (let i = 0; i < hist.length; i++) {
        drawText(ctx, hist[i], 10, 71 + i * 9, { color: i === 0 ? '#ffe14a' : '#b8c0e6', shadow: '#000' });
      }

      // 2. Panel Kanan: Mode, Combo/Scaling, Frame Data & Dummy Mode
      const modeStatus = p1.modeActive
        ? `${p1.modeCfg.shortName} ${(p1.modeTimer / 60).toFixed(1)}S`
        : (p1.modeDisabled ? 'MODE OFF' : `${Math.floor(p1.modeMeter)}%${p1.modeMeter >= 100 ? ' RDY' : ''}`);
      const fd = p1.lastFrameData;
      const fdLine1 = fd ? fd.name.slice(0, 18) : 'FRAME DATA';
      const fdLine2 = fd ? `S${fd.startup} A${fd.active} R${fd.recovery} H${fd.onHit >= 0 ? '+' : ''}${fd.onHit}` : 'S- A- R- H-';
      ctx.fillStyle = 'rgba(5,5,15,0.68)';
      ctx.fillRect(334, 58, 140, 68);
      drawText(ctx, 'MODE:' + modeStatus, 338, 61, { color: p1.modeActive ? p1.modeCfg.color : '#b8c0ff', shadow: '#000' });
      drawText(ctx, `DMG:${ds.lastHit} CMB:${ds.comboTotal}`, 338, 71, { color: '#ffe14a', shadow: '#000' });
      drawText(ctx, `SCL:${ds.scalingPct}% N:${ds.normalHit} M:${ds.modeHit}`, 338, 81, { color: '#39ff88', shadow: '#000' });
      drawText(ctx, fdLine1, 338, 92, { color: '#00f0ff', shadow: '#000' });
      drawText(ctx, fdLine2, 338, 102, { color: '#e6e8ff', shadow: '#000' });
      drawText(ctx, `DUM:${tc.opts.dummyMode.toUpperCase().slice(0, 7)} ${tc.opts.frameStepPaused ? 'STEP' : ''}`, 338, 114, { color: '#9aa0d8', shadow: '#000' });
    }
  }

  /** Overlay Super Freeze & Cut-In saat Special (L) diaktifkan (FASE 4). */
  drawSuperFreeze(ctx, sf) {
    if (!sf || !sf.active || !sf.fighter) return;
    const f = sf.fighter;
    const pal = f.colors || f.data.colors;
    const prog = 1 - sf.frames / Math.max(1, sf.total);
    const slide = Math.min(1, prog * 3.5);
    const side = f.slot === 0 ? 1 : -1;

    // Latar belakang gelap dramatis
    ctx.fillStyle = 'rgba(3, 3, 12, 0.74)';
    ctx.fillRect(0, 0, W, H);

    // Pita diagonal / horizontal energi bercahaya di tengah layar
    const bandY = 76;
    const bandH = 82;
    ctx.fillStyle = '#09091a';
    ctx.fillRect(0, bandY, W, bandH);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, bandY, W, 2);
    ctx.fillRect(0, bandY + bandH - 2, W, 2);

    // Garis kecepatan sinematik
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const ly = bandY + 6 + ((i * 19) % (bandH - 12));
      const lx = mod(i * 73 + prog * 380 * side, W + 120) - 60;
      ctx.globalAlpha = 0.25 + (i % 3) * 0.12;
      ctx.fillStyle = i % 2 ? pal.accent : pal.accent2;
      ctx.fillRect(Math.round(lx), ly, 46 + (i % 4) * 18, 2);
    }
    ctx.restore();

    // Siluet besar karakter meluncur masuk di sisi caster
    const sx = side > 0 ? Math.round(-20 + slide * 124) : Math.round(W + 20 - slide * 124);
    const sy = bandY + bandH + 26;
    const anim = f.getAnim();
    drawFighterSprite(ctx, f.data, anim, { palette: pal, tint: pal.accent, alpha: 0.35, x: sx - side * 6, y: sy, facing: side, scaleMul: 1.72 });
    drawFighterSprite(ctx, f.data, anim, { palette: pal, tint: '#090918', alpha: 0.95, x: sx, y: sy, facing: side, scaleMul: 1.66 });
    drawFighterSprite(ctx, f.data, anim, { palette: pal, alpha: 0.85, x: sx + side * 2, y: sy, facing: side, scaleMul: 1.66 });

    // Nama karakter + Nama Jurus Spesial mencolok
    const tx = side > 0 ? 292 : 188;
    drawText(ctx, f.name + ' SPECIAL', tx, bandY + 14, { color: pal.accent2, scale: 1, align: 'center', shadow: '#000' });
    drawText(ctx, sf.moveName + '!', tx, bandY + 32, { color: '#ffffff', scale: 2, align: 'center', shadow: '#000', glow: pal.accent });
  }

  /** Bar Mode Karakter (Meter pengisian -> berubah menjadi timer durasi saat Mode aktif). */
  drawModeBar(ctx, f, x, y, w, h, side, t) {
    const mc = f.modeCfg || { color: f.colors.accent, shortName: 'MODE', duration: 360 };
    const col = f.colors?.accent || mc.color;
    ctx.fillStyle = '#000'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#0f1020'; ctx.fillRect(x, y, w, h);
    if (f.modeActive) {
      const ratio = Math.max(0, Math.min(1, f.modeTimer / Math.max(1, mc.duration)));
      const bw = Math.round(w * ratio);
      const pulse = (t >> 2) % 2;
      ctx.fillStyle = pulse ? '#ffffff' : col;
      ctx.fillRect(side > 0 ? x : x + w - bw, y, bw, h);
      const sec = (f.modeTimer / 60).toFixed(1) + 'S';
      drawText(ctx, mc.shortName + ' ' + sec, side > 0 ? x + w + 5 : x - 5, y - 1, {
        color: pulse ? '#ffffff' : col, align: side > 0 ? 'left' : 'right', shadow: '#000',
      });
    } else {
      const ratio = Math.max(0, Math.min(1, f.modeMeter / MODE_BALANCE.maxMeter));
      const bw = Math.round(w * ratio);
      const ready = ratio >= 1 && !f.modeDisabled;
      ctx.fillStyle = ready && (t >> 3) % 2 ? '#ffffff' : col;
      ctx.fillRect(side > 0 ? x : x + w - bw, y, bw, h);
      if (ready) {
        drawText(ctx, 'T:' + mc.shortName, side > 0 ? x + w + 5 : x - 5, y - 1, {
          color: (t >> 3) % 2 ? '#ffffff' : col, align: side > 0 ? 'left' : 'right', shadow: '#000',
        });
      }
    }
  }

  /** Pita sinematik & nama Finisher di pita atas layar (bebas dari toolbar bawah & tanpa menggeser HUD). */
  drawFinisherOverlay(ctx, fin) {
    if (!fin || !fin.active || !fin.cfg) return;
    ctx.fillStyle = 'rgba(2,2,10,0.86)';
    ctx.fillRect(0, 0, W, 20);
    ctx.fillRect(0, H - 16, W, 16);
    ctx.fillStyle = fin.cfg.color;
    ctx.fillRect(0, 20, W, 1);
    ctx.fillRect(0, H - 17, W, 1);
    drawText(ctx, fin.cfg.name, W / 2, 6, {
      color: '#ffffff', scale: 1, align: 'center', shadow: '#000', glow: fin.cfg.color,
    });
  }

  /** Ikon perisai retak pixel-art + timer Defense Break. */
  drawDefBreakBadge(ctx, f, x, y, side) {
    if (f.defBreakTimer <= 0) return;
    const sec = (f.defBreakTimer / 60).toFixed(1) + 'S';
    const label = `DEF -${f.defBreakAmount} ${sec}`;
    const ix = side > 0 ? x : x - 9;
    // Ikon perisai retak (pixel art 7x8)
    ctx.fillStyle = '#000'; ctx.fillRect(ix - 1, y - 1, 9, 10);
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(ix, y, 7, 5); ctx.fillRect(ix + 1, y + 5, 5, 2); ctx.fillRect(ix + 2, y + 7, 3, 1);
    // Garis retak di tengah perisai
    ctx.fillStyle = '#05050f';
    ctx.fillRect(ix + 3, y, 1, 3); ctx.fillRect(ix + 2, y + 3, 1, 2); ctx.fillRect(ix + 3, y + 5, 1, 2);
    const tx = side > 0 ? x + 11 : x - 12;
    drawText(ctx, label, tx, y, { color: '#ff7066', align: side > 0 ? 'left' : 'right', shadow: '#000' });
  }

  drawPip(ctx, x, y, color, filled) {
    ctx.fillStyle = '#000'; ctx.fillRect(x - 1, y - 1, 9, 9);
    ctx.fillStyle = filled ? color : '#1a1a2e';
    ctx.fillRect(x, y, 7, 7);
    if (filled) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 1, y + 1, 2, 2); }
  }

  drawHpBar(ctx, f, x, y, w, h, side, t) {
    ctx.fillStyle = '#000'; ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = '#16162a'; ctx.fillRect(x, y, w, h);
    const ratio = f.hp / f.maxHp, ghost = f.hpGhost / f.maxHp;
    const gw = Math.round(w * ghost), hw = Math.round(w * ratio);
    const bx = (bw) => (side > 0 ? x : x + w - bw);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(bx(gw), y, gw, h);        // efek kuning yang menyusut
    const low = ratio < 0.25;
    const col = low && (t >> 3) % 2 ? '#ff3b4a' : (f.colors?.accent || f.data.colors.accent);
    ctx.fillStyle = col; ctx.fillRect(bx(hw), y, hw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx(hw), y, hw, 2);   // highlight
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx(hw), y + h - 2, hw, 2);
    // garis pembagi tiap 25%
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let i = 1; i < 4; i++) ctx.fillRect(x + Math.round(w * i / 4), y, 1, h);
  }

  drawEnergyBar(ctx, f, x, y, w, h, side, t) {
    ctx.fillStyle = '#000'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#12121f'; ctx.fillRect(x, y, w, h);
    const ratio = f.energy / BALANCE.maxEnergy;
    const ew = Math.round(w * ratio);
    const full = ratio >= 1;
    const pal = f.colors || f.data.colors;
    ctx.fillStyle = full && (t >> 2) % 2 ? '#ffffff' : pal.accent2;
    ctx.fillRect(side > 0 ? x : x + w - ew, y, ew, h);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let i = 1; i < 5; i++) ctx.fillRect(x + Math.round(w * i / 5), y, 1, h);
    if (full) {
      drawText(ctx, 'SPECIAL!', side > 0 ? x + w + 5 : x - 5, y - 1, { color: (t >> 3) % 2 ? '#ffffff' : pal.accent, align: side > 0 ? 'left' : 'right', shadow: '#000' });
    }
  }

  /** Banner besar di tengah layar: ROUND 1, FIGHT!, K.O., dst. */
  drawBanner(ctx, b) {
    if (!b) return;
    const pop = b.age < 6 ? 1 : 0;
    const sc = (b.scale || 5) + pop;
    const y = 96 - pop * 4;
    // pita gelap di belakang teks
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, y - 10, W, 7 * sc + 20 + (b.sub ? 14 : 0));
    drawText(ctx, b.text, W / 2, y, { color: b.color || '#ffffff', scale: sc, align: 'center', shadow: '#000', glow: b.glow || b.color });
    if (b.sub) drawText(ctx, b.sub, W / 2, y + 7 * sc + 8, { color: '#cfd0ff', scale: 1, align: 'center', shadow: '#000' });
  }

  /* ---------------- DEBUG OVERLAY ---------------- */
  drawDebug(ctx, match) {
    const box = (r, color, fill) => {
      ctx.fillStyle = fill; ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
    };
    for (const f of match.fighters) {
      box(f.getHurtbox(), '#39ff6a', 'rgba(57,255,106,0.15)');   // HURTBOX hijau
      const hb = f.getHitbox();
      if (hb) box(hb, '#ff2030', 'rgba(255,32,48,0.4)');          // HITBOX merah menyala
      // titik pusat badan & arah hadap
      ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(f.x), Math.round(f.y) - 1, 1, 1);
      ctx.fillStyle = '#ffe14a'; ctx.fillRect(Math.round(f.x + f.facing * 4), Math.round(f.y) - 1, 2, 1);
      // Tampilkan label state detail (mis. CROUCH_KICK, AIR_PUNCH, UNBLOCKABLE_CHARGE, GUARD_BREAK)
      const label = `${f.stateLabel()} ${f.framesLeft()}`;
      const hbx = f.getHurtbox();
      drawText(ctx, label, f.x, hbx.y - 14, { color: '#ffffff', align: 'center', shadow: '#000' });
    }
    for (const p of match.world.projectiles) box(p.getBox(), '#ff2030', 'rgba(255,32,48,0.4)');
    drawText(ctx, 'DEBUG  H=OFF', 6, H - 10, { color: '#39ff6a', shadow: '#000' });
  }

  /* ---------------- PREVIEW (menu) ---------------- */
  /** Preview karakter animasi di canvas kecil (mendukung Palette Swap). */
  drawCharPreview(ctx, charId, tFrames, w, h, paletteIdx = 0) {
    const data = CHARACTERS[charId];
    const pal = getCharPalette(data, paletteIdx);
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h * 0.6, 4, w / 2, h * 0.6, w * 0.7);
    g.addColorStop(0, pal.accent + '55');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(w / 2 - 22, h - 14, 44, 3);
    ctx.fillStyle = pal.accent; ctx.globalAlpha = 0.5; ctx.fillRect(10, h - 12, w - 20, 1); ctx.globalAlpha = 1;
    const a = previewAnim(data, tFrames);
    drawFighterSprite(ctx, data, a, { palette: pal, x: w / 2 - 6, y: h - 12, facing: 1, scaleMul: 0.78 });
  }

  /** Layar judul: arena neon + logo bercahaya + dua petarung. */
  drawTitle(ctx, t) {
    const arena = ARENAS.neon;
    this.drawArena(ctx, arena, t);
    const fr = Math.floor(t * 60);
    // Petarung kiri & kanan digeser keluar zona logo agar kepala Titan-X tidak menimpa huruf H
    const L = CHARACTERS.kaze, R = CHARACTERS.titan;
    const aL = previewAnim(L, fr + 20), aR = previewAnim(R, fr + 140);
    drawFighterSprite(ctx, L, aL, { x: 72, y: STAGE.floorY, facing: 1, scaleMul: 0.86 });
    drawFighterSprite(ctx, R, aR, { x: 408, y: STAGE.floorY, facing: -1, scaleMul: 0.86 });
    this.drawArenaOverlay(ctx, arena, t);

    // Logo NEON / CLASH bergaya neon (posisi sedikit lebih tinggi & rapat)
    const flick = hash(Math.floor(t * 9)) > 0.93 ? 0.55 : 1;
    ctx.save();
    ctx.globalAlpha = flick;
    drawText(ctx, 'NEON', W / 2, 24, { color: '#e6ffff', scale: 8, align: 'center', glow: '#00f0ff', shadow: '#0a6e86' });
    drawText(ctx, 'CLASH', W / 2, 86, { color: '#ffe6fb', scale: 8, align: 'center', glow: '#ff2bd6', shadow: '#8a1a78' });
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.1 + 0.05 * Math.sin(t * 3);
    ctx.fillStyle = '#00f0ff'; ctx.fillRect(W / 2 - 140, 74, 280, 2);
    ctx.fillStyle = '#ff2bd6'; ctx.fillRect(W / 2 - 140, 82, 280, 2);
    ctx.restore();
    drawText(ctx, 'PIXEL FIGHTING ARCADE 3.0', W / 2, 152, { color: '#9aa0d8', scale: 1, align: 'center', shadow: '#000' });
  }
}

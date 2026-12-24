/* =====================================================================
 * NEON CLASH — src/data/arenas.js
 * ---------------------------------------------------------------------
 * Konfigurasi 4 arena. Tiap arena = tema warna + daftar `elements`
 * (lapisan latar) yang digambar berurutan dari BELAKANG ke DEPAN oleh
 * renderer.js. Semua elemen bergerak dihitung dari waktu (stateless),
 * jadi cukup ubah angka di sini untuk menambah/mengurangi efek.
 *
 * Contoh: ingin hujan lebih deras di Gang Kota Neon?
 *   -> naikkan `count` pada elemen { type: 'rain' }.
 * ===================================================================== */

export const ARENAS = {
  /* ----- 1. DOJO GERHANA ----- */
  dojo: {
    id: 'dojo',
    name: 'DOJO GERHANA',
    desc: 'Dojo tradisional di bawah bulan merah gerhana. Kelopak sakura bercahaya melayang.',
    light: '#ff3050',                                   // warna cahaya dominan (glow lantai, dll.)
    sky: ['#06030d', '#12061c', '#2a0a22', '#4a0e26'],  // gradasi langit (atas -> horizon)
    floor: { type: 'planks', color: '#140812', top: '#2c1222', line: '#ff3050' },
    music: { bpm: 126, root: 0 },
    elements: [
      { type: 'stars', count: 46 },
      { type: 'moon', x: 350, y: 74, r: 42, color: '#ff2a3a' },
      { type: 'mountains', color: '#10050f', base: 200 },
      { type: 'dojo', x: 120, color: '#0b040c' },
      { type: 'lanterns', xs: [34, 196, 292, 452], y: 0, len: [40, 62, 34, 52] },
      { type: 'sakura', count: 38 },
    ],
  },

  /* ----- 2. GANG KOTA NEON ----- */
  neon: {
    id: 'neon',
    name: 'GANG KOTA NEON',
    desc: 'Gang cyberpunk berhujan. Papan iklan neon berkedip memantul di lantai basah.',
    light: '#ff2bd6',
    sky: ['#04050d', '#0a0a22', '#1a0c34', '#2a1048'],
    floor: { type: 'wet', color: '#0a0a16', top: '#14142a', line: '#2bd0ff' },
    music: { bpm: 140, root: 2 },
    reflect: ['#ff2bd6', '#2bd0ff'],
    elements: [
      { type: 'stars', count: 18 },
      { type: 'buildings', seed: 3, color: '#070712', minH: 90, maxH: 170, minW: 26, maxW: 50, windows: ['#2bd0ff', '#ff2bd6', '#ffe14a'], base: 214 },
      { type: 'buildings', seed: 9, color: '#0c0c1e', minH: 60, maxH: 120, minW: 30, maxW: 56, windows: ['#ff2bd6', '#2bd0ff'], base: 214, gap: 6 },
      {
        type: 'billboards', items: [
          { x: 40, y: 80, w: 62, h: 18, color: '#ff2bd6', text: 'RAMEN', phase: 0 },
          { x: 318, y: 62, w: 54, h: 18, color: '#2bd0ff', text: 'NEON', phase: 2 },
          { x: 396, y: 110, w: 56, h: 18, color: '#ff2bd6', text: 'CYBER', phase: 4 },
          { x: 176, y: 104, w: 40, h: 16, color: '#2bd0ff', text: 'BAR', phase: 1 },
        ],
      },
      { type: 'rain', count: 110 },
    ],
  },

  /* ----- 3. KUIL MAGMA ----- */
  magma: {
    id: 'magma',
    name: 'KUIL MAGMA',
    desc: 'Reruntuhan batu kuno di atas sungai lava. Bara api melayang naik perlahan.',
    light: '#ff6a00',
    sky: ['#0a0305', '#1c0606', '#3a0d06', '#5a1806'],
    floor: { type: 'stone', color: '#120706', top: '#24100c', line: '#ff6a00' },
    music: { bpm: 118, root: -2 },
    elements: [
      { type: 'stars', count: 10 },
      { type: 'lavaFalls', xs: [60, 168, 330, 424] },
      { type: 'lavaRiver', top: 178, h: 32 },
      { type: 'ruins', color: '#0d0506' },
      { type: 'embers', count: 46 },
    ],
  },

  /* ----- 4. ATAP BADAI ----- */
  storm: {
    id: 'storm',
    name: 'ATAP BADAI',
    desc: 'Puncak gedung saat badai malam. Petir sesekali menyambar menerangi siluet kota.',
    light: '#6aa8ff',
    sky: ['#03050c', '#08101f', '#101c34', '#1a2a48'],
    floor: { type: 'concrete', color: '#0a0e18', top: '#161e30', line: '#6aa8ff' },
    music: { bpm: 150, root: -4 },
    elements: [
      { type: 'clouds', layer: 0, count: 7, speed: 10, color: '#0b1222', y: 40 },
      { type: 'lightning' },                         // kilat menerangi langit di belakang siluet
      { type: 'buildings', seed: 21, color: '#050813', minH: 80, maxH: 160, minW: 24, maxW: 46, windows: ['#ffe9a0'], base: 214, sparse: true },
      { type: 'towerLights', xs: [60, 150, 288, 412], y: [96, 70, 88, 64] },
      { type: 'beacon', x: 440, y: 52 },
      { type: 'clouds', layer: 1, count: 6, speed: 26, color: '#141e36', y: 70 },
      { type: 'railing' },
      { type: 'rain', count: 70, light: true },
    ],
  },
};

export const ARENA_LIST = ['dojo', 'neon', 'magma', 'storm'].map((id) => ARENAS[id]);

/* =====================================================================
 * NEON CLASH 3.0 — src/data/arenas.js
 * ---------------------------------------------------------------------
 * Konfigurasi 10 arena beragam suasana (4 Malam/Gelap + 2 Terang +
 * 2 Senja + 2 Arena Spesial). Tiap arena = tema warna + daftar `elements`
 * (lapisan latar) yang digambar berurutan dari BELAKANG ke DEPAN oleh
 * renderer.js. Semua elemen bergerak dihitung dari waktu (stateless).
 * ===================================================================== */

export const ARENAS = {
  /* ----- 1. DOJO GERHANA (Malam) ----- */
  dojo: {
    id: 'dojo',
    name: 'DOJO GERHANA',
    mood: 'MALAM',
    desc: 'Dojo tradisional di bawah bulan merah gerhana. Kelopak sakura bercahaya melayang.',
    light: '#ff3050',
    sky: ['#06030d', '#12061c', '#2a0a22', '#4a0e26'],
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

  /* ----- 2. GANG KOTA NEON (Malam) ----- */
  neon: {
    id: 'neon',
    name: 'GANG KOTA NEON',
    mood: 'MALAM',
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

  /* ----- 3. KUIL MAGMA (Malam / Gelap) ----- */
  magma: {
    id: 'magma',
    name: 'KUIL MAGMA',
    mood: 'MALAM',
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

  /* ----- 4. ATAP BADAI (Malam) ----- */
  storm: {
    id: 'storm',
    name: 'ATAP BADAI',
    mood: 'MALAM',
    desc: 'Puncak gedung saat badai malam. Petir sesekali menyambar menerangi siluet kota.',
    light: '#6aa8ff',
    sky: ['#03050c', '#08101f', '#101c34', '#1a2a48'],
    floor: { type: 'concrete', color: '#0a0e18', top: '#161e30', line: '#6aa8ff' },
    music: { bpm: 150, root: -4 },
    elements: [
      { type: 'clouds', layer: 0, count: 7, speed: 10, color: '#0b1222', y: 40 },
      { type: 'lightning' },
      { type: 'buildings', seed: 21, color: '#050813', minH: 80, maxH: 160, minW: 24, maxW: 46, windows: ['#ffe9a0'], base: 214, sparse: true },
      { type: 'towerLights', xs: [60, 150, 288, 412], y: [96, 70, 88, 64] },
      { type: 'beacon', x: 440, y: 52 },
      { type: 'clouds', layer: 1, count: 6, speed: 26, color: '#141e36', y: 70 },
      { type: 'railing' },
      { type: 'rain', count: 70, light: true },
    ],
  },

  /* ----- 5. KUIL AWAN (TERANG 1 — Siang Cerah) ----- */
  sky_citadel: {
    id: 'sky_citadel',
    name: 'KUIL AWAN',
    mood: 'TERANG',
    bright: true,
    desc: 'Benteng langit di atas lautan awan siang cerah dengan pilar marmer & sinar matahari.',
    light: '#ffd84d',
    sky: ['#1e6fd9', '#49a6f5', '#8bd6ff', '#d4f3ff'],
    floor: { type: 'marble', color: '#39465c', top: '#7f93b0', line: '#ffe066' },
    music: { bpm: 132, root: 5 },
    elements: [
      { type: 'sun', x: 376, y: 54, r: 28, color: '#fff4a8', glowColor: '#ffd447', rays: true },
      { type: 'dayClouds', layer: 0, count: 7, speed: 9, color: '#eef9ff', shade: '#b7dff7', y: 58 },
      { type: 'skyTemple', color: '#d2deee', shade: '#8d9fb8', gold: '#f5c242' },
      { type: 'dayClouds', layer: 1, count: 6, speed: 18, color: '#ffffff', shade: '#cbe9ff', y: 174 },
      { type: 'birds', count: 6, color: '#2b4d78' },
      { type: 'sunMotes', count: 24, color: '#fff3a1' },
    ],
  },

  /* ----- 6. TAMAN SAKURA SIANG (TERANG 2 — Pagi Cerah) ----- */
  cherry_plaza: {
    id: 'cherry_plaza',
    name: 'TAMAN SAKURA',
    mood: 'TERANG',
    bright: true,
    desc: 'Taman musim semi cerah berlatar gunung salju, gerbang torii, dan bunga sakura berguguran.',
    light: '#ff78b8',
    sky: ['#3596e8', '#70c4ff', '#bae7ff', '#ffe6f2'],
    floor: { type: 'dayPlanks', color: '#47302a', top: '#7d5244', line: '#ff94c8' },
    music: { bpm: 128, root: 3 },
    elements: [
      { type: 'sun', x: 108, y: 56, r: 22, color: '#fff7c2', glowColor: '#ffcf70', rays: false },
      { type: 'dayClouds', layer: 0, count: 5, speed: 7, color: '#fff7fb', shade: '#d4e9fa', y: 50 },
      { type: 'fuji', x: 256, base: 196, color: '#4d678f', snow: '#f4f8ff' },
      { type: 'sakuraTrees', color: '#ff8cc6', hi: '#ffd4ea', trunk: '#4a2a24' },
      { type: 'dayTorii', x: 240, color: '#c82834', dark: '#26141a' },
      { type: 'sakura', count: 44, bright: true },
    ],
  },

  /* ----- 7. DERMAGA SENJA (SENJA 1 — Golden Sunset) ----- */
  sunset_pier: {
    id: 'sunset_pier',
    name: 'DERMAGA SENJA',
    mood: 'SENJA',
    twilight: true,
    desc: 'Dermaga kayu di tepi laut saat matahari terbenam dengan pantulan cahaya emas di ombak.',
    light: '#ff9642',
    sky: ['#26143f', '#6d234d', '#c94c38', '#ffad4d'],
    floor: { type: 'pier', color: '#2b1b1c', top: '#59332c', line: '#ffb357' },
    music: { bpm: 130, root: -1 },
    elements: [
      { type: 'sun', x: 240, y: 146, r: 38, color: '#ffe37a', glowColor: '#ff6e30', rays: false },
      { type: 'dayClouds', layer: 0, count: 6, speed: 11, color: '#ff9e5e', shade: '#8c3148', y: 66 },
      { type: 'oceanHorizon', top: 158, h: 56, color: '#4a1d3e', sparkle: '#ffd26a' },
      { type: 'harborSil', color: '#1b0d1e', light: '#ffcf66' },
      { type: 'birds', count: 7, color: '#240f24' },
    ],
  },

  /* ----- 8. NGARAI SENJA (SENJA 2 — Desert Twilight) ----- */
  canyon_bridge: {
    id: 'canyon_bridge',
    name: 'NGARAI SENJA',
    mood: 'SENJA',
    twilight: true,
    desc: 'Jembatan batu kuno di atas tebing ngarai merah yang bermandikan cahaya lembayung senja.',
    light: '#ff7043',
    sky: ['#1e1036', '#5a1e47', '#b54534', '#f29544'],
    floor: { type: 'canyon', color: '#2e1818', top: '#613229', line: '#ff9b54' },
    music: { bpm: 134, root: 1 },
    elements: [
      { type: 'sun', x: 356, y: 112, r: 28, color: '#ffd978', glowColor: '#ff5f2e', rays: false },
      { type: 'dayClouds', layer: 0, count: 5, speed: 13, color: '#e67c50', shade: '#6e2845', y: 54 },
      { type: 'canyonMesa', far: '#5c233a', near: '#381524', rim: '#ff914d' },
      { type: 'canyonBanners', xs: [46, 152, 328, 434], color: '#d93829', gold: '#ffd24a' },
      { type: 'sunMotes', count: 28, color: '#ffbe6b' },
    ],
  },

  /* ----- 9. LABIRIN DATA CYBER (SPESIAL 1 — Synthwave Holo-Grid) ----- */
  cyber_grid: {
    id: 'cyber_grid',
    name: 'LABIRIN CYBER',
    mood: 'SPESIAL',
    desc: 'Arena hologram synthwave berlatar matahari digital retrowave dan aliran data futuristik.',
    light: '#00f0ff',
    sky: ['#090421', '#1a0b45', '#3c1066', '#691878'],
    floor: { type: 'holoGrid', color: '#0b061f', top: '#24104d', line: '#00f0ff', line2: '#ff2bd6' },
    music: { bpm: 146, root: 4 },
    elements: [
      { type: 'stars', count: 40 },
      { type: 'retroSun', x: 240, y: 118, r: 46 },
      { type: 'holoMountains', color: '#130730', wire: '#ff2bd6' },
      { type: 'dataStreams', count: 22, color: '#00f0ff' },
    ],
  },

  /* ----- 10. PUNCAK AURORA ES (SPESIAL 2 — Polar Aurora Summit) ----- */
  glacier_aurora: {
    id: 'glacier_aurora',
    name: 'PUNCAK AURORA',
    mood: 'SPESIAL',
    desc: 'Puncak gletser kristal di bawah tirai Aurora Borealis hijau-ungu yang menari di langit arktik.',
    light: '#39ffb8',
    sky: ['#050d24', '#0b1e3f', '#123359', '#1e4e73'],
    floor: { type: 'ice', color: '#16304a', top: '#4a88b5', line: '#5efce8' },
    music: { bpm: 124, root: -3 },
    elements: [
      { type: 'stars', count: 55 },
      { type: 'aurora' },
      { type: 'icePeaks', far: '#1b3e61', near: '#275982', rim: '#8ceaff' },
      { type: 'snow', count: 56 },
    ],
  },
};

export const ARENA_LIST = [
  'dojo', 'neon', 'magma', 'storm',
  'sky_citadel', 'cherry_plaza',
  'sunset_pier', 'canyon_bridge',
  'cyber_grid', 'glacier_aurora',
].map((id) => ARENAS[id]);

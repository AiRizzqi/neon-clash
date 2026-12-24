/* =====================================================================
 * NEON CLASH — src/engine/sprites.js
 * ---------------------------------------------------------------------
 * Pixel art PROSEDURAL untuk keempat karakter (tanpa gambar eksternal).
 *
 * Cara kerjanya (rangka / skeleton):
 *   1. Tiap pose = sekumpulan titik: pinggul (hip), dada (chest), kepala
 *      (head), tangan depan/belakang (hf/hb), kaki depan/belakang (ff/fb).
 *   2. Siku & lutut dihitung otomatis dengan IK 2-tulang (solveLimb).
 *   3. Anggota badan digambar sebagai deretan kotak piksel bulat (dot)
 *      dengan outline gelap -> tampilan sprite pixel art yang tegas.
 *   4. Animasi = interpolasi antar pose berdasarkan state & frame data:
 *      startup (bersiap)  -> active (menyerang) -> recovery (kembali).
 *
 * Koordinat pose (lokal): kaki di y = 0, y NEGATIF = ke atas, x positif =
 * ke arah hadap karakter. Gambar otomatis dicerminkan saat menghadap kiri.
 * ===================================================================== */

import { STATE } from './fighter.js';

const OUT = '#05040a'; // warna outline sprite

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => 1 - (1 - t) * (1 - t);
const PT = ['hip', 'chest', 'head', 'hf', 'hb', 'ff', 'fb'];

/* ------------------------------------------------------------------
 * Utilitas pose
 * ------------------------------------------------------------------ */
function copyPose(p) {
  const o = {};
  for (const k of PT) o[k] = [p[k][0], p[k][1]];
  o.wa = p.wa || 0; o.rot = p.rot || 0; o.stretch = !!p.stretch;
  return o;
}
/** Menimpa sebagian titik pose (partial) di atas pose dasar. */
function over(base, part) {
  const o = copyPose(base);
  if (!part) return o;
  for (const k in part) o[k] = PT.includes(k) ? [part[k][0], part[k][1]] : part[k];
  return o;
}
function mix(a, b, t) {
  const o = {};
  for (const k of PT) o[k] = [lerp(a[k][0], b[k][0], t), lerp(a[k][1], b[k][1], t)];
  o.wa = lerp(a.wa, b.wa, t);
  o.rot = lerp(a.rot, b.rot, t);
  o.stretch = t < 0.5 ? a.stretch : b.stretch;
  return o;
}

/** Pose generik (dipakai semua karakter, lalu ditimpa per karakter). */
const POSE = {
  idle:     { hip: [0, -21], chest: [1, -34], head: [2, -42], hf: [10, -28], hb: [5, -27], ff: [8, 0], fb: [-7, 0], wa: 0 },
  crouch:   { hip: [-1, -13], chest: [3, -24], head: [5, -31], hf: [12, -26], hb: [8, -24], ff: [11, 0], fb: [-9, 0] },
  jumpUp:   { hip: [0, -24], chest: [2, -36], head: [3, -44], hf: [11, -36], hb: [6, -33], ff: [9, -11], fb: [-4, -5] },
  jumpDown: { hip: [0, -24], chest: [1, -36], head: [2, -44], hf: [10, -40], hb: [4, -38], ff: [7, -3], fb: [-5, -8] },
  dashF:    { hip: [3, -19], chest: [12, -29], head: [16, -35], hf: [-2, -27], hb: [-7, -30], ff: [15, -1], fb: [-9, -6] },
  dashB:    { hip: [-2, -21], chest: [-7, -33], head: [-9, -41], hf: [6, -30], hb: [2, -29], ff: [3, -5], fb: [-12, 0] },
  block:    { hip: [-1, -21], chest: [0, -34], head: [0, -42], hf: [12, -39], hb: [9, -35], ff: [10, 0], fb: [-8, 0] },
  hit:      { hip: [-2, -21], chest: [-6, -33], head: [-9, -40], hf: [4, -23], hb: [-1, -27], ff: [6, 0], fb: [-8, 0] },
  ko:       { hip: [-7, -5], chest: [-18, -7], head: [-27, -5], hf: [-14, -13], hb: [-22, -1], ff: [7, -7], fb: [10, -1] },
};

/**
 * POSE GERAKAN UNIVERSAL (dipakai semua karakter, bisa ditimpa per karakter
 * lewat `attacks`). Setiap gerakan punya pose utama + variasi `alt` (dipakai
 * bergantian tiap serangan agar tidak monoton) dengan KEDUA tangan & kaki
 * aktif bergerak mengimbangi torsi tubuh.
 */
const UNIVERSAL_POSES = {
  // Berdiri — Tinju: bergantian Jab tangan depan (hf) & Cross tangan belakang (hb)
  sPunch: {
    wind: { hf: [4, -36], hb: [10, -33], chest: [-1, -34], head: [0, -42] },
    strike: { hf: [24, -37], hb: [-4, -30], chest: [6, -34], head: [8, -42], hip: [2, -21], ff: [12, 0], fb: [-8, 0] },
    alt: {
      limb: 'hb',
      wind: { hb: [-4, -34], hf: [12, -35], chest: [-2, -34], head: [0, -42] },
      strike: { hb: [24, -36], hf: [-2, -31], chest: [7, -34], head: [9, -42], hip: [2, -21], ff: [12, 0], fb: [-8, 0] },
    },
  },
  // Berdiri — Tendang: bergantian kaki depan (ff) & tendangan kaki belakang (fb), kedua tangan mengayun
  sKick: {
    wind: { ff: [6, -15], fb: [-7, 0], hip: [-1, -22], chest: [-3, -35], head: [-3, -43], hf: [12, -34], hb: [-3, -32] },
    strike: { ff: [28, -22], fb: [-6, 0], hip: [2, -22], chest: [-5, -35], head: [-7, -42], hf: [-5, -26], hb: [11, -34] },
    alt: {
      limb: 'fb',
      wind: { fb: [-2, -16], ff: [7, 0], hip: [0, -22], chest: [-2, -35], head: [-2, -43], hf: [-3, -31], hb: [12, -36] },
      strike: { fb: [28, -26], ff: [5, 0], hip: [3, -22], chest: [-5, -34], head: [-7, -41], hf: [10, -35], hb: [-7, -27] },
    },
  },
  // Jongkok — Tinju: bergantian sodokan tangan depan & tangan belakang
  cPunch: {
    wind: { hf: [6, -22], hb: [11, -23], chest: [1, -24] },
    strike: { hf: [24, -21], hb: [-2, -20], chest: [7, -24], head: [9, -31] },
    alt: {
      limb: 'hb',
      wind: { hb: [2, -22], hf: [12, -24], chest: [1, -24] },
      strike: { hb: [24, -21], hf: [0, -22], chest: [7, -24], head: [9, -31] },
    },
  },
  // Jongkok — Tendang: bergantian sapuan kaki depan & sapuan kaki belakang, kedua tangan menyeimbangkan
  cKick: {
    wind: { ff: [6, -6], fb: [-9, 0], chest: [0, -24], hf: [11, -22], hb: [-3, -18] },
    strike: { hip: [-2, -11], chest: [-6, -22], head: [-7, -29], ff: [30, -2], fb: [-9, 0], hf: [10, -19], hb: [-10, -6] },
    alt: {
      limb: 'fb',
      wind: { fb: [-3, -6], ff: [9, 0], chest: [1, -24], hf: [-2, -18], hb: [11, -22] },
      strike: { hip: [0, -11], chest: [-6, -22], head: [-7, -29], fb: [30, -2], ff: [4, 0], hf: [-8, -6], hb: [11, -20] },
    },
  },
  // Udara — Tinju: bergantian hantaman miring ke bawah tangan depan & belakang
  aPunch: {
    wind: { hf: [0, -45], hb: [10, -32], chest: [-1, -36] },
    strike: { hf: [21, -18], hb: [-6, -42], chest: [6, -35], head: [7, -43] },
    alt: {
      limb: 'hb',
      wind: { hb: [-3, -44], hf: [10, -33], chest: [-1, -36] },
      strike: { hb: [21, -18], hf: [-6, -42], chest: [6, -35], head: [7, -43] },
    },
  },
  // Udara — Tendang: bergantian tendangan terbang kaki depan & kaki belakang, kedua tangan terbuka
  aKick: {
    wind: { ff: [4, -17], fb: [-4, -10], hf: [11, -36], hb: [2, -32] },
    strike: { ff: [26, -8], fb: [-6, -17], hip: [0, -24], chest: [-5, -36], head: [-6, -44], hf: [-7, -41], hb: [10, -38] },
    alt: {
      limb: 'fb',
      wind: { fb: [-2, -17], ff: [5, -10], hf: [2, -34], hb: [11, -37] },
      strike: { fb: [26, -9], ff: [-4, -18], hip: [0, -24], chest: [-5, -36], head: [-6, -44], hf: [10, -39], hb: [-8, -41] },
    },
  },
  // Unblockable default & Grab reach
  unblock: {
    wind: { hip: [-3, -19], chest: [-8, -31], head: [-9, -39], hf: [-12, -31], hb: [6, -34], ff: [9, 0], fb: [-11, 0] },
    strike: { hip: [5, -20], chest: [13, -30], head: [16, -37], hf: [28, -32], hb: [-7, -28], ff: [17, 0], fb: [-10, 0] },
  },
  grab: {
    wind: { hip: [-1, -20], chest: [2, -33], head: [3, -41], hf: [8, -33], hb: [5, -31] },
    strike: { hip: [3, -20], chest: [8, -33], head: [10, -41], hf: [21, -33], hb: [18, -30], ff: [13, 0], fb: [-8, 0] },
  },
};

/** Membuat definisi seni (art) satu karakter dari override pose + fungsi gambar. */
function makeArt(o) {
  const idle = over(POSE.idle, o.idle);
  if (o.idle && o.idle.wa === undefined) idle.wa = 0;
  const dw = idle.wa;
  const gen = (name) => { const p = over(POSE[name], o[name]); if (!o[name] || o[name].wa === undefined) p.wa = dw; return p; };
  return {
    id: o.id, s: o.s || 1, lift: o.lift || 0, bob: o.bob || 0.8, bobSpeed: o.bobSpeed || 0.1,
    arm: o.arm || [8, 8], leg: o.leg || [12, 12],
    idle,
    crouch: gen('crouch'), jumpUp: gen('jumpUp'), jumpDown: gen('jumpDown'),
    dashF: gen('dashF'), dashB: gen('dashB'), block: gen('block'), hit: gen('hit'), ko: gen('ko'),
    win: over(idle, { hf: [9, -60], hb: [-1, -30], ...(o.win || {}) }),
    attacks: o.attacks, draw: o.draw,
  };
}

/* ------------------------------------------------------------------
 * Menghitung pose akhir dari state animasi
 * ------------------------------------------------------------------ */
function idlePose(art, a) {
  const p = copyPose(art.idle);
  // KAZE PHANTOM STANCE: posisi tubuh lebih rendah & pedang diarahkan lurus ke depan
  if (art.id === 'kaze' && a.modeActive) {
    p.hip[1] += 4; p.chest[0] += 3; p.chest[1] += 4; p.head[0] += 4; p.head[1] += 4;
    p.hf = [14, -26]; p.hb = [5, -24]; p.ff = [12, 0]; p.fb = [-10, 0]; p.wa = -0.05;
  }
  const bob = Math.sin(a.tick * art.bobSpeed * (a.modeActive && art.id === 'kaze' ? 1.35 : 1)) * art.bob;
  for (const k of ['chest', 'head', 'hf', 'hb']) p[k][1] += bob;
  p.hip[1] += bob * 0.4;
  return p;
}

function walkPose(art, a) {
  const o = copyPose(art.idle);
  if (art.id === 'kaze' && a.modeActive) {
    o.hip[1] += 4; o.chest[0] += 4; o.chest[1] += 4; o.head[0] += 5; o.head[1] += 4;
    o.hf = [14, -26]; o.hb = [4, -24]; o.wa = -0.06;
  }
  const ph = a.tick * 0.3 * (a.walkDir || 1);
  const sw = Math.sin(ph), cw = Math.cos(ph);
  o.ff = [art.idle.ff[0] + 7 * sw, -Math.max(0, cw) * 4];
  o.fb = [art.idle.fb[0] - 7 * sw, -Math.max(0, -cw) * 4];
  const bob = -Math.abs(cw) * 1.2;
  for (const k of ['hip', 'chest', 'head', 'hf', 'hb']) o[k][1] += bob;
  o.hf[0] -= sw * 1.5; o.hb[0] += sw * 1.5;
  return o;
}

function attackPose(art, a) {
  const m = a.move;
  if (!m) return copyPose(art.idle);
  // Pose khusus karakter (bila ada) atau pose universal
  const baseSp = (art.attacks && art.attacks[a.moveKey]) || UNIVERSAL_POSES[a.moveKey];
  // Pilih variasi `alt` secara bergantian agar gerakan tangan/kaki tidak monoton
  const sp = (a.attackAlt && baseSp && baseSp.alt) ? baseSp.alt : baseSp;
  // Basis pose menyesuaikan posisi: berdiri / jongkok / udara
  const bs = m.stance === 'crouch' ? copyPose(art.crouch)
    : m.stance === 'air' ? mix(art.jumpUp, art.jumpDown, clamp((a.vy + 3) / 6, 0, 1))
    : copyPose(art.idle);
  if (!sp) return bs;
  const f = a.atkFrame, su = m.startupFrames, ac = m.activeFrames, re = m.recoveryFrames;
  const wind = over(bs, sp.wind), strike = over(bs, sp.strike);
  let p;
  if (f < su) p = mix(bs, wind, ease(clamp(f / Math.max(1, Math.min(su - 1, 10)), 0, 1)));
  else if (f < su + ac) p = mix(wind, strike, clamp((f - su + 1) / 2, 0, 1));
  else p = mix(strike, bs, ease(clamp((f - su - ac) / Math.max(1, re * 0.85), 0, 1)));
  if (sp.limb) p.activeLimb = sp.limb;
  // Getaran saat charge Unblockable (badan bergetar menahan tenaga)
  if (a.moveKey === 'unblock' && f < su) {
    const j = (a.tick % 4 < 2 ? 0.6 : -0.6);
    for (const k of ['chest', 'head', 'hf', 'hb']) p[k][0] += j;
  }
  const dyn = sp.dyn || (baseSp && baseSp.dyn);
  if (dyn) dyn(p, a, f, su, ac);
  return p;
}

export function computePose(art, a) {
  let p;
  switch (a.state) {
    case STATE.WALK: p = walkPose(art, a); break;
    case STATE.CROUCH: p = copyPose(art.crouch); break;
    case STATE.JUMP: p = mix(art.jumpUp, art.jumpDown, clamp((a.vy + 3) / 6, 0, 1)); break;
    case STATE.DASH: p = copyPose(a.dashRel > 0 ? art.dashF : art.dashB); break;
    case STATE.BLOCK:
    case STATE.BLOCKSTUN: {
      p = copyPose(art.block);
      if (a.crouch) p = over(art.crouch, { hf: art.block.hf, hb: art.block.hb, wa: art.block.wa });
      if (a.state === STATE.BLOCKSTUN && a.frame < 5) p.chest[0] -= 2 - a.frame * 0.3; // goyang saat menahan
      break;
    }
    case STATE.ATTACK: p = attackPose(art, a); break;
    case STATE.LANDING: p = mix(art.idle, art.crouch, 0.6); break;
    case STATE.PHANTOM_FEINT: p = mix(art.dashB, art.idle, clamp(a.frame / 12, 0, 1)); break;
    case STATE.MODE_ACTIVATE: {
      // Animasi aktivasi Character Mode singkat & berwibawa tiap karakter
      const k = ease(clamp(a.frame / 10, 0, 1));
      const drawP = art.id === 'kaze'
        ? over(art.crouch, { hip: [0, -17], chest: [4, -29], head: [6, -37], hf: [15, -26], hb: [5, -25], wa: -0.05 })
        : art.id === 'volt'
        ? over(art.idle, { hip: [0, -18], chest: [0, -31], head: [1, -39], hf: [12, -46], hb: [-8, -44], ff: [12, 0], fb: [-10, 0] })
        : art.id === 'sora'
        ? over(art.idle, { hip: [0, -23], chest: [-2, -36], head: [-1, -44], hf: [14, -44], hb: [-10, -40], ff: [10, -3], fb: [-9, 0] })
        : over(art.idle, { hip: [0, -19], chest: [-2, -33], head: [-1, -41], hf: [-8, -42], hb: [14, -40], ff: [12, 0], fb: [-11, 0] });
      p = mix(art.idle, drawP, k);
      break;
    }
    case STATE.MODE_EXIT: {
      p = mix(art.crouch, art.idle, ease(clamp(a.frame / 10, 0, 1)));
      break;
    }
    case STATE.PHANTOM_STEP: {
      // Kaze melesat rendah dengan pedang ditarik ke belakang meninggalkan afterimage
      p = over(art.dashF, { hip: [4, -15], chest: [14, -23], head: [19, -29], hf: [-6, -24], hb: [9, -26], ff: [15, -1], fb: [-11, -5], wa: 2.75 });
      break;
    }
    case STATE.AIR_DASH: {
      // Sora Air Dash horizontal ramping di udara
      p = over(art.jumpUp, { hip: [2, -24], chest: [12, -30], head: [17, -33], hf: [17, -28], hb: [-9, -32], ff: [-8, -16], fb: [-14, -12] });
      break;
    }
    case STATE.FINISHER: {
      // Koreografi animasi Cinematic Finisher unik tiap karakter
      const f = a.finisherFrame || 0;
      const fid = a.finisherId || art.id;
      const base = copyPose(art.idle);
      if (fid === 'kaze') {
        const drawBack = over(base, { hip: [-2, -16], chest: [2, -28], head: [4, -36], hf: [-10, -24], hb: [6, -28], wa: 2.85 });
        const blitz = over(art.dashF, { hip: [5, -15], chest: [16, -22], head: [21, -28], hf: [-8, -24], hb: [12, -26], wa: 2.9 });
        const sheathe = over(base, { hip: [0, -20], chest: [-2, -34], head: [-3, -42], hf: [4, -26], hb: [-4, -26], wa: -2.4 });
        const snap = over(base, { hip: [2, -21], chest: [6, -34], head: [8, -42], hf: [22, -36], hb: [-6, -28], wa: -0.45 });
        p = f < 18 ? mix(base, drawBack, ease(f / 17))
          : f < 32 ? blitz
          : f < 46 ? sheathe
          : mix(snap, base, ease(clamp((f - 46) / 24, 0, 1)));
      } else if (fid === 'volt') {
        const clench = over(base, { hip: [-3, -16], chest: [-6, -28], head: [-5, -36], hf: [-12, -28], hb: [10, -34], ff: [12, 0], fb: [-11, 0] });
        const godPunch = over(base, { hip: [6, -19], chest: [15, -30], head: [18, -37], hf: [31, -33], hb: [-8, -28], ff: [18, 0], fb: [-11, 0], stretch: true });
        p = f < 26 ? mix(base, clench, ease(f / 25))
          : f < 40 ? mix(clench, godPunch, clamp((f - 26) / 14, 0, 1))
          : mix(godPunch, base, ease(clamp((f - 48) / 24, 0, 1)));
        if (f < 26) { const j = (f % 4 < 2) ? 0.8 : -0.8; p.chest[0] += j; p.hf[0] += j; }
      } else if (fid === 'sora') {
        const ascend = over(art.jumpUp, { hip: [0, -24], chest: [4, -36], head: [5, -44], hf: [-8, -44], hb: [10, -40], ff: [14, -12], fb: [-8, -6] });
        const spin = over(base, { hip: [0, -22], chest: [0, -34], head: [0, -42], ff: [24, -22], fb: [-20, -26], hf: [8, -36], hb: [-8, -34], rot: (f - 22) * 0.65 });
        const moonfall = over(base, { hip: [4, -20], chest: [-7, -30], head: [-10, -37], ff: [30, -38], fb: [-8, 0], hf: [-8, -28], hb: [12, -34] });
        p = f < 22 ? ascend : f < 46 ? spin : mix(moonfall, base, ease(clamp((f - 52) / 22, 0, 1)));
      } else {
        // TITAN-X REACTOR ANNIHILATION
        const lock = over(base, { hip: [-2, -19], chest: [-7, -33], head: [-7, -41], hf: [-8, -50], hb: [8, -42], ff: [10, 0], fb: [-12, 0] });
        const smash = over(base, { hip: [7, -18], chest: [15, -28], head: [17, -36], hf: [48, -30], hb: [20, -32], ff: [18, 0], fb: [-11, 0], stretch: true });
        p = f < 34 ? mix(base, lock, ease(f / 33))
          : f < 48 ? mix(lock, smash, clamp((f - 34) / 14, 0, 1))
          : mix(smash, base, ease(clamp((f - 56) / 24, 0, 1)));
        if (f < 34) { const j = (f % 4 < 2) ? 0.7 : -0.7; p.chest[0] += j; }
      }
      break;
    }
    case STATE.THROW_HOLD: {
      // Pose bantingan unik per karakter tersinkron dengan throwProg (0..1)
      const tp = clamp(a.throwProg || 0, 0, 1);
      const tt = a.throwType;
      const base = copyPose(art.idle);
      if (a.throwPhase !== 'slam') {
        // Fase menangkap / merangkul selama jendela Throw Break (0.20s)
        if (tt === 'thunder_suplex') {
          p = over(base, { hip: [2, -19], chest: [7, -31], head: [9, -39], hf: [19, -28], hb: [16, -24], ff: [12, 0], fb: [-9, 0] });
        } else if (tt === 'titan_crush') {
          p = over(base, { hip: [2, -20], chest: [8, -32], head: [10, -40], hf: [22, -34], hb: [17, -28], ff: [13, 0], fb: [-9, 0] });
        } else {
          p = over(base, { hip: [1, -20], chest: [5, -33], head: [7, -41], hf: [18, -34], hb: [14, -30], ff: [11, 0], fb: [-8, 0] });
        }
        break;
      }
      if (tt === 'phantom_reversal') {
        // KAZE: tangkap lengan -> melesat melewati lawan -> tebasan penutup cyan
        const grip = over(base, { hip: [2, -18], chest: [9, -29], head: [12, -36], hf: [20, -30], hb: [10, -28], ff: [12, 0], fb: [-10, 0] });
        const dash = over(base, { hip: [5, -18], chest: [14, -27], head: [18, -33], hf: [-4, -28], hb: [12, -32], ff: [15, -2], fb: [-10, -4] });
        const slash = over(base, { hip: [1, -20], chest: [8, -31], head: [10, -39], hf: [24, -24], hb: [-6, -26], ff: [14, 0], fb: [-9, 0] });
        p = tp < 0.35 ? mix(grip, dash, tp / 0.35) : mix(dash, slash, ease((tp - 0.35) / 0.65));
      } else if (tt === 'thunder_suplex') {
        // VOLT: rangkul -> angkat tinggi -> busur suplex ke belakang
        const hold = over(base, { hip: [2, -18], chest: [6, -30], head: [8, -38], hf: [18, -26], hb: [15, -23], ff: [12, 0], fb: [-9, 0] });
        const arch = over(base, { hip: [-2, -22], chest: [-9, -32], head: [-13, -38], hf: [2, -46], hb: [-5, -43], ff: [10, 0], fb: [-10, -3], rot: -0.45 });
        const slam = over(base, { hip: [-3, -16], chest: [-11, -22], head: [-16, -26], hf: [-18, -14], hb: [-14, -18], ff: [11, 0], fb: [-11, 0], rot: -0.6 });
        p = tp < 0.35 ? mix(hold, arch, tp / 0.35) : tp < 0.72 ? mix(arch, slam, (tp - 0.35) / 0.37) : mix(slam, base, ease((tp - 0.72) / 0.28));
      } else if (tt === 'celestial_spin') {
        // SORA: tarik -> putaran akrobatik -> tendangan penutup magenta
        const pull = over(base, { hip: [0, -18], chest: [5, -30], head: [7, -38], hf: [17, -32], hb: [12, -28] });
        const spin = over(base, { hip: [0, -24], chest: [4, -36], head: [5, -44], hf: [-8, -42], hb: [14, -36], ff: [16, -12], fb: [-6, -10], rot: tp * Math.PI * 2 });
        const kick = over(base, { hip: [2, -21], chest: [-4, -34], head: [-6, -42], ff: [26, -18], fb: [-6, 0], hf: [6, -32], hb: [-5, -28] });
        p = tp < 0.25 ? mix(pull, spin, tp / 0.25) : tp < 0.72 ? spin : mix(spin, kick, ease((tp - 0.72) / 0.28));
      } else {
        // TITAN-X: cengkeram lengan robot -> angkat tinggi -> hantam lurus ke lantai
        const clampP = over(base, { hip: [2, -20], chest: [8, -32], head: [10, -40], hf: [22, -34], hb: [17, -29], ff: [13, 0], fb: [-9, 0] });
        const lift = over(base, { hip: [1, -22], chest: [-2, -37], head: [-3, -46], hf: [10, -56], hb: [4, -52], ff: [11, 0], fb: [-10, 0] });
        const crush = over(base, { hip: [3, -17], chest: [12, -25], head: [15, -32], hf: [24, -10], hb: [18, -14], ff: [15, 0], fb: [-10, 0] });
        p = tp < 0.35 ? mix(clampP, lift, ease(tp / 0.35)) : tp < 0.66 ? lift : mix(lift, crush, ease((tp - 0.66) / 0.34));
      }
      break;
    }
    case STATE.THROW_BREAK_WINDOW: {
      // Korban meronta selama jendela Throw Break (0.20s)
      const jitter = (a.tick % 4 < 2) ? 1 : -1;
      p = copyPose(art.hit);
      p.chest[0] += jitter * 1.2;
      p.hf = [13, -34 + jitter]; p.hb = [8, -31 - jitter];
      break;
    }
    case STATE.THROWN: {
      // Pose korban tersinkron penuh dengan putaran/busur lemparan penyerang
      const tp = clamp(a.throwProg || 0, 0, 1);
      const tt = a.throwType;
      p = copyPose(art.hit);
      if (tt === 'phantom_reversal') {
        p.rot = tp < 0.65 ? -tp * 3.8 : -2.47 + (tp - 0.65) * 2.5;
        p.hf = [-6, -42]; p.hb = [10, -24];
      } else if (tt === 'thunder_suplex') {
        p.rot = -tp * Math.PI * 1.15;
        p.ff = [6, -12]; p.fb = [-4, -10];
      } else if (tt === 'celestial_spin') {
        p.rot = tp * Math.PI * 2.3;
        p.hf = [10, -40]; p.hb = [-8, -28];
      } else {
        // TITAN-X crush: terangkat kaku lalu terhempas telentang
        p.rot = tp < 0.66 ? -1.1 - tp * 0.4 : -1.4 - (tp - 0.66) * 0.5;
        p.hf = [6, -44]; p.hb = [-8, -36];
      }
      break;
    }
    case STATE.KNOCKDOWN: {
      if (!a.onGround) {
        // Jatuh melayang secara natural sesuai kecepatan jatuh (vy)
        const fallK = clamp((a.vy + 4) / 10, 0.25, 0.95);
        p = mix(art.hit, art.ko, fallK);
      } else if (a.kdTimer > 0 && a.kdTimer <= 10) {
        // Transisi bangkit halus pada 10 frame terakhir knockdown
        p = mix(art.ko, art.crouch, ease(1 - a.kdTimer / 10));
      } else {
        p = copyPose(art.ko);
      }
      break;
    }
    case STATE.TECH_ROLL: {
      // Animasi berguling 24 frame (4 startup / 14 roll / 6 recovery) dengan gaya unik per karakter
      const f = a.techRollFrame || 0;
      const sign = (a.techRollDir || 1) * (a.facing || 1); // +1 gulung ke depan, -1 gulung ke belakang
      const su = 4, ac = 14, re = 6;
      const tuckBase = {
        kaze:  { hip: [0, -11], chest: [5, -18], head: [8, -21], hf: [4, -14], hb: [-4, -15], ff: [7, -4], fb: [-7, -5], wa: 2.3 }, // Quick Roll rendah
        volt:  { hip: [0, -12], chest: [7, -18], head: [9, -20], hf: [5, -16], hb: [2, -14], ff: [6, -4], fb: [-6, -5] },           // Shoulder Roll
        sora:  { hip: [0, -15], chest: [4, -22], head: [7, -25], hf: [8, -20], hb: [-6, -21], ff: [8, -7], fb: [-8, -8] },          // Acrobat Roll lincah
        titan: { hip: [0, -13], chest: [4, -19], head: [6, -22], hf: [7, -15], hb: [-5, -15], ff: [7, -5], fb: [-7, -5] },          // Mechanical Roll rapat
      }[art.id] || { hip: [0, -12], chest: [5, -19], head: [8, -22], hf: [5, -15], hb: [-4, -15], ff: [7, -4], fb: [-7, -5] };
      const tuck = over(art.crouch, tuckBase);
      if (f < su) {
        // Startup (0..3): meringkuk dari posisi jatuh/rendah ke pose gulung
        p = mix(art.ko, tuck, ease(clamp((f + 1) / su, 0, 1)));
      } else if (f < su + ac) {
        // Roll (4..17): putaran 360 derajat penuh (bukan teleportasi)
        const prog = (f - su) / Math.max(1, ac - 1);
        p = copyPose(tuck);
        // Sora sedikit memantul akrobatik di tengah gulungan
        if (art.id === 'sora') {
          const hop = Math.sin(prog * Math.PI) * 5;
          for (const k of PT) p[k][1] -= hop;
        }
        p.rot = sign * prog * Math.PI * 2;
      } else {
        // Recovery (18..23): bangkit mulus dari jongkok ke pose siap
        const prog = (f - su - ac) / Math.max(1, re - 1);
        p = mix(art.crouch, art.idle, ease(clamp(prog, 0, 1)));
      }
      break;
    }
    case STATE.AIR_JUGGLE: {
      // Korban melayang akibat Launcher: variasi reaksi tubuh tiap hit udara agar tidak kaku
      const fall = clamp((a.vy + 7) / 14, 0, 1);
      const variant = (a.juggleHitSeq || 0) % 3;
      p = copyPose(art.hit);
      if (variant === 1) {
        // Hit udara ke-2: tubuh terpelintir mundur dengan tangan terlempar ke atas
        p.hip = [-1, -23];
        p.chest = [-9 - fall * 2, -31 + fall * 2];
        p.head = [-14 - fall * 3, -36 + fall * 4];
        p.hf = [-4, -48 + fall * 6]; p.hb = [9, -42 + fall * 5];
        p.ff = [12, -14]; p.fb = [2, -4];
        p.rot = -0.58 - fall * 0.42;
      } else if (variant === 2) {
        // Hit udara ke-3: tubuh meringkuk melayang tinggi
        p.hip = [0, -21];
        p.chest = [-4 - fall * 3, -30 + fall * 3];
        p.head = [-8 - fall * 4, -37 + fall * 5];
        p.hf = [10, -40 + fall * 6]; p.hb = [-8, -36 + fall * 5];
        p.ff = [6, -15]; p.fb = [-6, -9];
        p.rot = -0.22 - fall * 0.55;
      } else {
        p.hip = [-2, -22];
        p.chest = [-7 - fall * 3, -32 + fall * 3];
        p.head = [-12 - fall * 4, -38 + fall * 5];
        p.hf = [4, -44 + fall * 8];
        p.hb = [-10, -40 + fall * 6];
        p.ff = [10, -10 - (1 - fall) * 5];
        p.fb = [-2, -6 - (1 - fall) * 4];
        p.rot = -0.35 - fall * 0.45;
      }
      break;
    }
    case STATE.GUARD_BREAK: {
      // terhuyung: badan terdorong jauh, kedua tangan terlempar ke atas
      p = copyPose(art.hit);
      p.chest[0] -= 4; p.head[0] -= 6; p.head[1] += 1;
      p.hf = [2, -48]; p.hb = [-8, -45];
      if (!a.onGround) { p.ff = [5, -8]; p.fb = [-6, -3]; }
      break;
    }
    case STATE.HITSTUN: {
      p = copyPose(art.hit);
      if (!a.onGround) { p.ff = [3, -9]; p.fb = [-6, -4]; }
      if (a.lastHitHeavy) {
        // Reaksi pukulan berat / counter: tubuh terdorong jauh ke belakang
        const recoil = a.frame < 9 ? 1 - a.frame / 9 : 0.25;
        p.chest[0] -= 5 * recoil;
        p.head[0] -= 8 * recoil;
        p.head[1] += 1.5 * recoil;
        p.hf = [1, -40]; p.hb = [-8, -34];
        p.rot = -0.18 * recoil;
      } else if (a.frame < 5) {
        // Reaksi pukulan ringan: cepat & tajam
        p.chest[0] -= 2; p.head[0] -= 3;
      }
      break;
    }
    case STATE.KO: p = mix(art.hit, art.ko, ease(clamp(a.koFrame / 18, 0, 1))); break;
    case STATE.DEFEAT: {
      // Animasi kekalahan unik tiap karakter (berlutut / melemah)
      if (art.id === 'kaze') {
        p = over(art.crouch, { hip: [-2, -11], chest: [2, -21], head: [5, -28], hf: [11, -18], hb: [2, -16], ff: [9, 0], fb: [-9, 0], wa: 1.52 });
      } else if (art.id === 'volt') {
        p = over(art.crouch, { hip: [-2, -12], chest: [4, -22], head: [7, -29], hf: [6, -20], hb: [-4, -18], ff: [10, 0], fb: [-9, 0] });
      } else if (art.id === 'sora') {
        p = over(art.crouch, { hip: [-1, -13], chest: [4, -23], head: [6, -30], hf: [11, -8], hb: [-5, -18], ff: [11, 0], fb: [-9, 0] });
      } else {
        p = over(art.crouch, { hip: [0, -16], chest: [5, -27], head: [8, -33], hf: [8, -14], hb: [-6, -15], ff: [10, 0], fb: [-10, 0] });
      }
      break;
    }
    case STATE.WALL_SPLAT: {
      // Menempel sejenak di dinding akibat bantingan serangan berat
      p = copyPose(art.hit);
      p.hip = [-4, -24]; p.chest = [-6, -37]; p.head = [-7, -45];
      p.hf = [6, -46]; p.hb = [-12, -42]; p.ff = [5, -6]; p.fb = [-7, -4];
      break;
    }
    case STATE.BURST: {
      // Burst Escape: dada membusung & kedua tangan terbentang melepaskan ledakan energi
      p = over(art.idle, { hip: [0, -22], chest: [3, -36], head: [2, -45], hf: [20, -40], hb: [-16, -38], ff: [12, -2], fb: [-12, -2] });
      break;
    }
    case STATE.CLASH_RECOIL: {
      // Terdorong mundur sambil menjaga keseimbangan saat Clash
      p = over(art.block, { hip: [-3, -19], chest: [-5, -31], head: [-5, -39], hf: [13, -35], hb: [-6, -28], ff: [12, 0], fb: [-11, 0] });
      break;
    }
    case STATE.INTRO: {
      // FASE 5: Animasi Intro unik setiap karakter
      const f = a.introFrame || 0;
      const base = copyPose(art.idle);
      if (art.id === 'kaze') {
        // Menarik pedang cyan dari sarung rendah -> ayunan siap bertarung
        const low = over(art.crouch, { hip: [-2, -16], chest: [1, -28], head: [2, -36], hf: [-4, -22], hb: [4, -22], wa: 2.8 });
        const draw = over(base, { hf: [18, -42], hb: [-4, -28], chest: [5, -35], wa: -0.9 });
        p = f < 22 ? low : f < 46 ? mix(low, draw, ease((f - 22) / 24)) : mix(draw, base, ease(clamp((f - 46) / 20, 0, 1)));
      } else if (art.id === 'volt') {
        // Memukulkan kedua kepalan tangan dua kali memicu percikan listrik
        const wide = over(base, { hf: [18, -35], hb: [-8, -35], chest: [0, -34] });
        const clap = over(base, { hf: [11, -34], hb: [9, -34], chest: [4, -33], head: [5, -41] });
        const cyc = Math.sin(clamp(f / 46, 0, 1) * Math.PI * 4);
        p = f < 48 ? mix(wide, clap, cyc > 0 ? 1 : 0.15) : mix(clap, base, ease(clamp((f - 48) / 18, 0, 1)));
      } else if (art.id === 'sora') {
        // Putaran akrobatik singkat -> mendarat ke posisi tendangan siap
        const leap = over(art.jumpUp, { hip: [0, -34], chest: [2, -46], head: [3, -54], ff: [14, -24], fb: [-10, -18], rot: clamp(f / 32, 0, 1) * Math.PI * 2 });
        const ready = over(base, { hip: [2, -20], chest: [-4, -33], head: [-5, -41], ff: [20, -16], fb: [-8, 0], hf: [12, -36], hb: [-6, -32] });
        p = f < 32 ? leap : f < 52 ? mix(art.crouch, ready, ease((f - 32) / 20)) : mix(ready, base, ease(clamp((f - 52) / 16, 0, 1)));
      } else {
        // TITAN-X: sistem menyala -> mengangkat & mengunci kedua lengan piston hidrolik
        const boot = over(art.crouch, { hip: [0, -17], chest: [3, -29], head: [5, -36], hf: [6, -18], hb: [-4, -18] });
        const flex = over(base, { hip: [0, -21], chest: [-2, -35], head: [-1, -43], hf: [22, -44], hb: [-12, -42], stretch: true });
        p = f < 24 ? mix(boot, base, ease(f / 24)) : f < 48 ? mix(base, flex, ease((f - 24) / 24)) : mix(flex, base, ease(clamp((f - 48) / 18, 0, 1)));
      }
      break;
    }
    case STATE.WIN: {
      // FASE 6: Animasi Kemenangan unik tiap karakter (bukan generik!)
      const f = a.winFrame || a.frame || 0;
      const base = copyPose(art.idle);
      if (art.id === 'kaze') {
        // Membersihkan bilah pedang (chiburi) lalu menyarungkannya dengan tenang
        const flick = over(base, { hf: [20, -24], hb: [-5, -28], chest: [5, -34], wa: 0.45 });
        const sheathe = over(base, { hf: [-3, -23], hb: [3, -22], chest: [-1, -34], head: [-1, -42], wa: 2.75 });
        p = f < 22 ? mix(base, flick, ease(f / 22)) : mix(flick, sheathe, ease(clamp((f - 22) / 26, 0, 1)));
      } else if (art.id === 'volt') {
        // Mengangkat tinju tinggi ke langit dengan percikan listrik + pompa semangat
        const pump = Math.sin(a.tick * 0.2) * 2.2;
        p = over(base, { hip: [1, -22], chest: [3, -36], head: [4, -44], hf: [11, -60 + pump], hb: [-8, -32], ff: [12, 0], fb: [-9, 0] });
      } else if (art.id === 'sora') {
        // Putaran akrobatik di udara lalu mendarat dalam pose akhir elegan
        if (f < 26) {
          const k = f / 26;
          p = over(art.jumpUp, { hip: [0, -24 - Math.sin(k * Math.PI) * 16], chest: [0, -36 - Math.sin(k * Math.PI) * 16], head: [0, -44 - Math.sin(k * Math.PI) * 16], ff: [16, -24], fb: [-14, -20], rot: k * Math.PI * 2 });
        } else {
          const finale = over(base, { hip: [2, -21], chest: [-2, -35], head: [1, -43], hf: [12, -54], hb: [-11, -30], ff: [14, -2], fb: [-9, 0] });
          p = mix(art.crouch, finale, ease(clamp((f - 26) / 16, 0, 1)));
        }
      } else {
        // TITAN-X: mengangkat lengan hidrolik ke atas sambil menyalakan reaktor dada
        const lift = over(base, { hip: [0, -21], chest: [-1, -35], head: [0, -43], hf: [14, -64], hb: [-10, -34], ff: [12, 0], fb: [-10, 0], stretch: f > 18 });
        p = mix(base, lift, ease(clamp(f / 24, 0, 1)));
      }
      break;
    }
    default: p = idlePose(art, a);
  }
  // Angkat badan untuk karakter berkaki panjang (Sora) — kecuali saat jongkok/K.O.
  if (art.lift) {
    const k = clamp((-p.hip[1] - 10) / 11, 0, 1) * art.lift;
    for (const n of ['hip', 'chest', 'head', 'hf', 'hb']) p[n][1] -= k;
  }
  // Rotasi seluruh tubuh di sekitar pinggul (untuk tendangan berputar)
  if (p.rot) {
    const [cx, cy] = p.hip, c = Math.cos(p.rot), s = Math.sin(p.rot);
    for (const n of ['chest', 'head', 'hf', 'hb', 'ff', 'fb']) {
      const dx = p[n][0] - cx, dy = p[n][1] - cy;
      p[n] = [cx + dx * c - dy * s, cy + dx * s + dy * c];
    }
  }
  return p;
}

/** IK 2-tulang: mencari titik siku/lutut. bend = +1 / -1 menentukan arah tekukan. */
function solveLimb(root, target, l1, l2, bend, stretch) {
  let dx = target[0] - root[0], dy = target[1] - root[1];
  let d = Math.hypot(dx, dy) || 0.001;
  if (stretch) return { joint: [root[0] + dx / 2, root[1] + dy / 2], end: [target[0], target[1]] };
  const maxd = l1 + l2 - 0.05;
  if (d > maxd) { dx *= maxd / d; dy *= maxd / d; d = maxd; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mx = root[0] + dx * a / d, my = root[1] + dy * a / d;
  return {
    joint: [mx + bend * (-dy / d) * h, my + bend * (dx / d) * h],
    end: [root[0] + dx, root[1] + dy],
  };
}

function solve(art, pose) {
  const [u1, u2] = art.arm, [t1, t2] = art.leg;
  const hip = pose.hip, chest = pose.chest;
  const shF = [chest[0] + 1.5, chest[1] + 1.5], shB = [chest[0] - 1.5, chest[1] + 1.5];
  const hpF = [hip[0] + 1, hip[1]], hpB = [hip[0] - 1, hip[1]];
  const aF = solveLimb(shF, pose.hf, u1, u2, 1, pose.stretch);
  const aB = solveLimb(shB, pose.hb, u1, u2, 1, false);
  const lF = solveLimb(hpF, pose.ff, t1, t2, -1, false);
  const lB = solveLimb(hpB, pose.fb, t1, t2, -1, false);
  return {
    hip, chest, head: pose.head, shF, shB, hpF, hpB,
    elF: aF.joint, hF: aF.end, elB: aB.joint, hB: aB.end,
    knF: lF.joint, fF: lF.end, knB: lB.joint, fB: lB.end,
  };
}

/* ------------------------------------------------------------------
 * RIG: alat gambar piksel (semua koordinat lokal, otomatis diskalakan
 * dan dicerminkan sesuai arah hadap).
 * ------------------------------------------------------------------ */
class Rig {
  constructor(ctx, x, y, facing, s, flash, tint) {
    this.c = ctx; this.ox = Math.round(x); this.oy = Math.round(y);
    this.f = facing; this.s = s; this.flash = flash; this.tint = tint;
  }
  col(c) { return this.tint || (this.flash ? '#ffffff' : c); }
  sx(lx) { return this.ox + this.f * lx * this.s; }
  sy(ly) { return this.oy + ly * this.s; }
  px(p) { return [Math.round(this.sx(p[0])), Math.round(this.sy(p[1]))]; }
  sz(v) { return Math.max(1, Math.round(v * this.s)); }

  dot(p, size, color) {
    const t = this.sz(size);
    const [x, y] = this.px(p);
    this.c.fillStyle = this.col(color);
    this.c.fillRect(Math.round(x - t / 2), Math.round(y - t / 2), t, t);
  }

  /** pass: 'o' = outline, 'f' = isi, 'b' = keduanya */
  line(p, q, th, color, pass = 'b') {
    const [x0, y0] = this.px(p), [x1, y1] = this.px(q);
    const t = this.sz(th);
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    const run = (size, col) => {
      this.c.fillStyle = col;
      for (let i = 0; i <= n; i++) {
        this.c.fillRect(Math.round(x0 + (x1 - x0) * i / n - size / 2), Math.round(y0 + (y1 - y0) * i / n - size / 2), size, size);
      }
    };
    if ((pass === 'o' || pass === 'b') && !this.tint) run(t + 2, this.flash ? '#ffffff' : OUT);
    if (pass === 'f' || pass === 'b') run(t, this.col(color));
  }

  /** Lengan/kaki 2 ruas: outline dulu semua, baru isi (tanpa garis sambungan). */
  limb2(a, b, c, th, color) {
    this.line(a, b, th, color, 'o'); this.line(b, c, th, color, 'o');
    this.line(a, b, th, color, 'f'); this.line(b, c, th, color, 'f');
  }

  disc(p, r, color, outline = true) {
    const [cx, cy] = this.px(p);
    const R = Math.max(1, Math.round(r * this.s));
    const fill = (rad, col) => {
      this.c.fillStyle = col;
      for (let dy = -rad; dy <= rad; dy++) {
        const half = Math.floor(Math.sqrt(rad * rad - dy * dy) + 0.4);
        this.c.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
      }
    };
    if (outline && !this.tint) fill(R + 1, this.flash ? '#ffffff' : OUT);
    fill(R, this.col(color));
  }

  box(lx, ly, w, h, color, outline = true) {
    const x0 = this.sx(lx), x1 = this.sx(lx + w), y0 = this.sy(ly), y1 = this.sy(ly + h);
    const l = Math.round(Math.min(x0, x1)), t = Math.round(Math.min(y0, y1));
    const W = Math.max(1, Math.round(Math.abs(x1 - x0))), H = Math.max(1, Math.round(Math.abs(y1 - y0)));
    if (outline && !this.tint) { this.c.fillStyle = this.flash ? '#fff' : OUT; this.c.fillRect(l - 1, t - 1, W + 2, H + 2); }
    this.c.fillStyle = this.col(color);
    this.c.fillRect(l, t, W, H);
  }

  /** Cahaya aditif (glow) — tidak digambar untuk bayangan/afterimage. */
  glow(p, r, color, alpha) {
    if (this.tint) return;
    const c = this.c;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha *= alpha;
    this.disc(p, r, color, false);
    c.restore();
  }
  glowLine(p, q, th, color, alpha) {
    if (this.tint) return;
    const c = this.c;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha *= alpha;
    this.line(p, q, th, color, 'f');
    c.restore();
  }
}

/* ------------------------------------------------------------------
 * ART TIAP KARAKTER
 * ------------------------------------------------------------------ */

/* ======================= KAZE — Cyber-Ronin ======================= */
const KAZE = makeArt({
  id: 'kaze', s: 1.22, bob: 0.8,
  idle: { hf: [11, -30], hb: [5, -27], wa: -0.6 },
  attacks: {
    // J Berdiri Kaze: Tebasan Cepat Pedang (bergantian tebasan atas-bawah & tebasan balik bawah-atas)
    sPunch: {
      wind: { hf: [2, -42], hb: [9, -31], wa: -2.1, chest: [-2, -34], head: [-1, -42], ff: [7, 0], fb: [-9, 0] },
      strike: { hf: [18, -30], hb: [-6, -28], wa: 0.25, chest: [6, -34], head: [8, -42], hip: [2, -21], ff: [13, 0], fb: [-8, 0] },
      alt: {
        wind: { hf: [0, -24], hb: [-5, -31], wa: 1.4, chest: [-2, -33], head: [-2, -41], ff: [7, 0], fb: [-9, 0] },
        strike: { hf: [19, -40], hb: [12, -34], wa: -0.7, chest: [6, -35], head: [8, -43], hip: [2, -21], ff: [13, 0], fb: [-8, 0] },
      },
    },
    // S+J Jongkok Kaze: Tebasan Rendah Pedang (bergantian menyapu ke depan & tebasan balik)
    cPunch: {
      wind: { hf: [2, -28], hb: [11, -22], wa: -1.4, chest: [0, -24] },
      strike: { hf: [19, -20], hb: [-6, -21], wa: 0.15, chest: [7, -24], head: [9, -31] },
      alt: {
        wind: { hf: [0, -16], hb: [-4, -22], wa: 1.1, chest: [0, -24] },
        strike: { hf: [18, -26], hb: [10, -24], wa: -0.45, chest: [7, -24], head: [9, -31] },
      },
    },
    // Udara+J Kaze: Tebasan Udara Pedang (bergantian tebasan menurun & menanjak)
    aPunch: {
      wind: { hf: [-1, -48], hb: [9, -33], wa: -2.2, chest: [-2, -36] },
      strike: { hf: [19, -24], hb: [-7, -40], wa: 0.55, chest: [6, -35], head: [8, -43] },
      alt: {
        wind: { hf: [1, -24], hb: [-5, -38], wa: 1.3, chest: [-1, -36] },
        strike: { hf: [18, -42], hb: [11, -34], wa: -0.85, chest: [6, -35], head: [8, -43] },
      },
    },
    // KAZE — PHANTOM STANCE: Quick Slash (J) & Phantom Thrust (K) & Blade Reversal
    phantomQuick: {
      wind: { hip: [0, -17], chest: [2, -29], head: [4, -37], hf: [4, -27], hb: [-4, -25], wa: -1.3 },
      strike: { hip: [4, -17], chest: [10, -28], head: [12, -36], hf: [22, -27], hb: [-7, -25], ff: [15, 0], fb: [-9, 0], wa: 0.1 },
    },
    phantomThrust: {
      wind: { hip: [-2, -16], chest: [-2, -28], head: [0, -36], hf: [-4, -26], hb: [8, -28], wa: 0.02 },
      strike: { hip: [6, -16], chest: [15, -26], head: [18, -33], hf: [26, -26], hb: [-8, -25], ff: [18, 0], fb: [-10, 0], wa: 0.0 },
    },
    reversal: {
      wind: { hip: [-2, -19], chest: [-5, -32], head: [-5, -40], hf: [-4, -46], hb: [6, -34], wa: -2.0 },
      strike: { hip: [5, -20], chest: [11, -31], head: [14, -38], hf: [24, -26], hb: [-8, -28], ff: [16, 0], fb: [-9, 0], wa: 0.4 },
    },
    // KAZE — RISING CRESCENT (S+U): merendah lalu tebasan pedang vertikal penuh ke atas
    launcher: {
      wind: { hip: [-2, -14], chest: [0, -25], head: [2, -33], hf: [4, -14], hb: [-4, -22], ff: [10, 0], fb: [-10, 0], wa: 1.65 },
      strike: { hip: [3, -23], chest: [7, -38], head: [8, -46], hf: [16, -50], hb: [-8, -28], ff: [14, 0], fb: [-9, 0], wa: -1.45 },
    },
    unblock: { // PHANTOM PIERCE: kedua tangan siaga lalu tusukan lurus super cepat
      wind: { hip: [-3, -18], chest: [-4, -30], head: [-3, -38], hf: [-6, -28], hb: [8, -32], ff: [10, 0], fb: [-11, 0], wa: 0.05 },
      strike: { hip: [6, -18], chest: [15, -28], head: [18, -35], hf: [24, -29], hb: [-8, -28], ff: [18, 0], fb: [-10, 0], wa: 0.0 },
    },
    style: {
      wind: { hf: [0, -56], wa: -1.7, hb: [-3, -48], chest: [-5, -33], head: [-5, -41], hip: [-2, -21], ff: [4, 0], fb: [-12, 0] },
      strike: { hf: [20, -24], wa: 0.55, hb: [14, -27], chest: [9, -30], head: [12, -37], hip: [4, -19], ff: [16, 0], fb: [-9, 0] },
      alt: { // tebasan menyilang dari bawah ke atas dengan kedua tangan
        wind: { hf: [-4, -20], wa: 1.9, hb: [-7, -24], chest: [-4, -31], head: [-4, -39], hip: [-2, -19], ff: [5, 0], fb: [-12, 0] },
        strike: { hf: [18, -46], wa: -1.1, hb: [12, -40], chest: [8, -36], head: [10, -44], hip: [3, -21], ff: [15, 0], fb: [-8, 0] },
      },
    },
    special: {
      wind: { hf: [-6, -26], wa: 2.4, hb: [-8, -28], chest: [-4, -33], head: [-4, -41], ff: [6, 0], fb: [-11, 0] },
      strike: { hf: [18, -38], wa: -0.6, hb: [12, -34], chest: [6, -35], head: [8, -43], hip: [2, -21], ff: [14, 0], fb: [-8, 0] },
    },
  },
  draw(r, J, pose, a, pal) {
    const t = a.tick;
    const skin = '#e9b996', cloth = pal.cloth || '#1d2a4f', cloth2 = pal.cloth2 || '#2c3d73', pants = pal.pants || '#121a33', hair = pal.hair || '#0b0e1a';
    // Syal cyan panjang yang berkibar (ciri khas siluet Kaze)
    const neck = [J.head[0] - 1.5, J.head[1] + 4.5];
    const fast = a.state === STATE.DASH ? 1.8 : 1;
    for (let i = 0; i < 12; i++) {
      const k = i / 11;
      r.dot([neck[0] - 2 - i * 2.2 * fast, neck[1] + 1 + i * 0.45 + Math.sin(t * 0.22 - i * 0.7) * (1 + k * 2.2)],
        i < 8 ? 3 : 2, i % 3 === 2 ? '#0a8da0' : pal.accent);
    }
    // lengan belakang
    r.limb2(J.shB, J.elB, J.hB, 3, cloth);
    r.dot(J.hB, 3, '#10182e');
    // kaki belakang
    r.limb2(J.hpB, J.knB, J.fB, 4, pants);
    r.box(J.fB[0] - 2, J.fB[1] - 3, 7, 3, '#0b1020');
    // badan
    r.line(J.hip, J.chest, 8, cloth);
    r.line([J.chest[0] - 2.5, J.chest[1] + 3], [J.hip[0] + 2.5, J.hip[1] - 3], 2, pal.accent, 'f'); // selempang cyan
    r.line([J.hip[0] - 4, J.hip[1] - 2.5], [J.hip[0] + 4, J.hip[1] - 2.5], 3, '#2a6f86', 'f');      // obi
    r.dot([J.chest[0], J.chest[1] - 3], 8, cloth2);                                                  // bahu
    // kepala
    r.line([J.head[0] - 3.5, J.head[1] - 1.5], [J.head[0] - 11, J.head[1] + 2 + Math.sin(t * 0.2) * 1.5], 2, hair); // kuncir
    r.disc(J.head, 5.5, hair);
    r.disc([J.head[0] + 1.8, J.head[1] + 1.4], 3.6, skin, false);
    r.dot([J.head[0] + 4, J.head[1] + 0.8], 2, pal.accent);             // visor menyala
    r.glow([J.head[0] + 4, J.head[1] + 0.8], 4, pal.accent, 0.35);
    // kaki depan
    r.limb2(J.hpF, J.knF, J.fF, 4, pants);
    r.line(J.knF, J.fF, 2, pal.accent, 'f');                           // pelindung kaki bercahaya
    r.box(J.fF[0] - 2, J.fF[1] - 3, 7, 3, '#0b1020');
    // lengan depan + pedang
    r.limb2(J.shF, J.elF, J.hF, 3, cloth);
    const dir = [Math.cos(pose.wa), Math.sin(pose.wa)];
    const tip = [J.hF[0] + dir[0] * 30, J.hF[1] + dir[1] * 30];
    const pommel = [J.hF[0] - dir[0] * 4, J.hF[1] - dir[1] * 4];
    r.line(pommel, J.hF, 3, '#10182e');                                // gagang
    r.line(J.hF, tip, 2, '#e6ffff');                                   // bilah
    r.glowLine(J.hF, tip, a.modeActive ? 8 : 6, pal.accent, a.modeActive ? 0.55 : 0.3);
    const gp = [J.hF[0] + dir[0] * 3, J.hF[1] + dir[1] * 3];
    r.line([gp[0] - dir[1] * 3, gp[1] + dir[0] * 3], [gp[0] + dir[1] * 3, gp[1] - dir[0] * 3], 1, pal.accent, 'f'); // tsuba
    r.dot(J.hF, 3, '#10182e');
    if (a.modeActive) r.glow(tip, 4, '#b6fbff', 0.45);
    if (a.activeNow && (a.move?.limb === 'sword' || a.moveKey === 'style' || a.moveKey === 'special' || a.moveKey === 'unblock')) r.glow(tip, 5, '#ffffff', 0.6);
  },
});

/* ======================= VOLT — Street Brawler ======================= */
const VOLT = makeArt({
  id: 'volt', s: 1.22, bob: 1.4, bobSpeed: 0.17,
  idle: { hf: [13, -37], hb: [9, -34], chest: [2, -34], head: [4, -42], ff: [9, 0], fb: [-7, 0] },
  attacks: {
    // VOLT — ELECTRIC REVERSAL (counter setelah Perfect Parry)
    reversal: {
      wind: { hip: [-2, -19], chest: [-5, -31], head: [-5, -39], hf: [-8, -30], hb: [10, -34] },
      strike: { hip: [6, -20], chest: [14, -32], head: [17, -40], hf: [28, -34], hb: [-6, -28], ff: [16, 0], fb: [-9, 0] },
    },
    // VOLT — THUNDER UPPERCUT (S+U): merendah dalam lalu uppercut listrik melesat tinggi ke atas
    launcher: {
      wind: { hip: [-3, -13], chest: [-1, -24], head: [1, -31], hf: [-4, -14], hb: [10, -28], ff: [11, 0], fb: [-10, 0] },
      strike: { hip: [4, -24], chest: [8, -39], head: [9, -48], hf: [18, -60], hb: [-8, -26], ff: [14, -2], fb: [-9, 0] },
    },
    unblock: { // THUNDER KNUCKLE: kuda-kuda rendah mengumpulkan petir lalu tinju lurus eksplosif
      wind: { hip: [-4, -17], chest: [-7, -29], head: [-6, -37], hf: [-11, -28], hb: [8, -33], ff: [11, 0], fb: [-11, 0] },
      strike: { hip: [6, -19], chest: [14, -30], head: [17, -38], hf: [29, -32], hb: [-4, -28], ff: [17, 0], fb: [-10, 0] },
    },
    style: { // UPPERCUT PETIR: bergantian tangan depan & belakang sambil tangan satunya menarik keras
      wind: { hf: [-3, -20], hb: [12, -36], chest: [-4, -32], head: [-4, -40], hip: [-2, -19], ff: [7, 0], fb: [-10, 0] },
      strike: { hf: [21, -52], hb: [-5, -28], chest: [6, -36], head: [8, -45], hip: [2, -22], ff: [13, 0], fb: [-8, 0] },
      alt: {
        limb: 'hb',
        wind: { hb: [-4, -20], hf: [12, -37], chest: [-4, -32], head: [-4, -40], hip: [-2, -19], ff: [7, 0], fb: [-10, 0] },
        strike: { hb: [22, -52], hf: [-4, -29], chest: [7, -36], head: [9, -45], hip: [2, -22], ff: [13, 0], fb: [-8, 0] },
      },
    },
    special: {
      wind: { hf: [3, -26], hb: [-1, -25], chest: [-3, -28], head: [-2, -35], hip: [-2, -16], ff: [10, 0], fb: [-9, 0] },
      strike: { hip: [4, -19], chest: [14, -29], head: [19, -35], hf: [24, -33], hb: [6, -27], ff: [14, -1], fb: [-9, -5] },
      dyn(p, a, f, su, ac) { // pukulan bergantian cepat
        if (f >= su && f < su + ac) {
          if (((f - su) >> 2) & 1) { p.hf = [25, -33]; p.hb = [6, -26]; } else { p.hf = [8, -27]; p.hb = [25, -31]; }
        }
      },
    },
  },
  draw(r, J, pose, a, pal) {
    const t = a.tick;
    const skin = '#d9946b', shirt = pal.cloth || '#26263a', pants = pal.pants || '#1f2f66', hairCol = pal.hair || '#ffd23a', glove = pal.accent, hl = pal.accent2;
    const zap = (p) => { // percikan listrik di sekitar kepalan
      if (r.tint) return;
      const c = r.c;
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = hl;
      let x = r.px(p)[0], y = r.px(p)[1];
      for (let i = 0; i < 5; i++) {
        const ang = ((t * 7 + i * 71) % 360) * Math.PI / 180;
        c.globalAlpha = 0.9;
        c.fillRect(x + Math.round(Math.cos(ang) * (5 + (i % 3) * 2)), y + Math.round(Math.sin(ang) * (5 + (i % 2) * 3)), 2, 2);
      }
      c.restore();
    };
    const electrified = a.energyFull || a.moveKey === 'special' || a.modeActive || a.state === STATE.FINISHER || a.state === STATE.WIN || (a.state === STATE.INTRO && (a.introFrame || 0) >= 16);
    // lengan belakang
    r.limb2(J.shB, J.elB, J.hB, 4, skin);
    r.disc(J.hB, 3.4, glove); r.dot([J.hB[0] + 1, J.hB[1] - 1], 2, hl);
    // kaki belakang
    r.limb2(J.hpB, J.knB, J.fB, 5, pants);
    r.box(J.fB[0] - 2, J.fB[1] - 3, 8, 3, glove);
    // badan
    r.line(J.hip, J.chest, 9, shirt);
    r.line([J.hip[0] - 4.5, J.hip[1] - 2], [J.hip[0] + 4.5, J.hip[1] - 2], 2, glove, 'f'); // ikat pinggang
    const cx = J.chest[0], cy = J.chest[1];
    r.dot([cx + 1.5, cy + 1], 2, hl); r.dot([cx - 0.5, cy + 3.5], 2, hl); r.dot([cx + 1.5, cy + 6], 2, hl); // petir di dada
    // kepala: rambut jabrik (mengikuti palet aktif)
    for (const [dx, dy] of [[-4, -6], [-1, -8.5], [2.5, -8.5], [5.5, -6]]) r.dot([J.head[0] + dx, J.head[1] + dy], 3, hairCol);
    r.disc(J.head, 5.5, hairCol);
    r.disc([J.head[0] + 2, J.head[1] + 1.8], 3.8, skin, false);
    r.line([J.head[0] - 5.5, J.head[1] - 1], [J.head[0] + 5.5, J.head[1] - 1], 2, glove, 'f'); // ikat kepala
    for (let i = 0; i < 6; i++) r.dot([J.head[0] - 6 - i * 2, J.head[1] - 1 + i * 0.7 + Math.sin(t * 0.3 - i) * 1.2], 2, glove);
    r.dot([J.head[0] + 4, J.head[1] + 1], 1, '#111');
    // kaki depan
    r.limb2(J.hpF, J.knF, J.fF, 5, pants);
    r.box(J.fF[0] - 2, J.fF[1] - 3, 8, 3, glove);
    // lengan depan
    r.limb2(J.shF, J.elF, J.hF, 4, skin);
    r.line(J.elF, J.hF, 4, glove, 'f');
    r.disc(J.hF, 3.8, glove); r.dot([J.hF[0] + 1.5, J.hF[1] - 1.5], 2, hl);
    if (electrified) { zap(J.hF); zap(J.hB); r.glow(J.hF, 7, pal.accent, 0.25); r.glow(J.hB, 6, pal.accent, 0.2); }
  },
});

/* ======================= SORA — Shadow Striker ======================= */
const SORA = makeArt({
  id: 'sora', s: 1.22, lift: 5, bob: 1.3, bobSpeed: 0.16,
  arm: [7.5, 7.5], leg: [14, 14],
  idle: { hf: [11, -34], hb: [6, -32], ff: [9, 0], fb: [-8, 0] },
  attacks: {
    // SORA — MOONSTEP COUNTER (tendangan balasan setelah Dodge/Parry)
    reversal: {
      wind: { hip: [-1, -21], chest: [-4, -34], head: [-5, -42], ff: [4, -18], fb: [-8, 0], hf: [10, -34], hb: [-6, -32] },
      strike: { hip: [5, -22], chest: [-7, -33], head: [-10, -40], ff: [30, -36], fb: [-8, 0], hf: [-8, -28], hb: [12, -36] },
    },
    // SORA — SKY REAPER (S+U): merendah lalu tendangan berputar vertikal ke atas dengan dorongan maju
    launcher: {
      wind: { hip: [-2, -13], chest: [2, -24], head: [4, -31], hf: [10, -22], hb: [-6, -20], ff: [8, 0], fb: [-10, 0] },
      strike: { hip: [5, -25], chest: [-4, -37], head: [-7, -44], ff: [25, -52], fb: [-6, -2], hf: [-8, -32], hb: [12, -36] },
      dyn(p, a, f, su, ac) {
        // Sedikit putaran akrobatik pada puncak tendangan Sky Reaper
        if (f >= su && f < su + ac) {
          const k = (f - su) / Math.max(1, ac - 1);
          p.rot = -0.25 + Math.sin(k * Math.PI) * 0.4;
        }
      },
    },
    unblock: { // CRESCENT SWEEP: merendah lalu tendangan sapuan lantai jarak jauh
      wind: { hip: [-3, -12], chest: [-5, -22], head: [-4, -29], hf: [6, -20], hb: [-6, -18], ff: [4, -6], fb: [-10, 0] },
      strike: { hip: [2, -10], chest: [-7, -20], head: [-9, -27], hf: [3, -14], hb: [-10, -10], ff: [35, -3], fb: [-10, 0] },
    },
    style: { // TENDANGAN TINGGI: bergantian kaki depan & kaki belakang dengan ayunan kedua tangan
      wind: { ff: [3, -20], fb: [-8, 0], chest: [-6, -33], head: [-8, -40], hip: [-1, -21], hf: [11, -38], hb: [-5, -34] },
      strike: { ff: [28, -43], fb: [-10, 0], hip: [3, -21], chest: [-8, -30], head: [-12, -36], hf: [-6, -26], hb: [11, -34] },
      alt: {
        limb: 'fb',
        wind: { fb: [-2, -22], ff: [7, 0], chest: [-5, -33], head: [-7, -40], hip: [0, -21], hf: [-5, -35], hb: [12, -39] },
        strike: { fb: [28, -44], ff: [4, 0], hip: [3, -21], chest: [-8, -30], head: [-11, -36], hf: [11, -34], hb: [-8, -26] },
      },
    },
    special: {
      wind: { hip: [-2, -12], chest: [-4, -23], head: [-3, -30], ff: [10, 0], fb: [-10, 0], hf: [8, -24], hb: [3, -22] },
      strike: { hip: [0, -20], chest: [0, -32], head: [0, -39], ff: [22, -22], fb: [-22, -26], hf: [6, -34], hb: [-6, -34] },
      dyn(p, a, f, su, ac) { // seluruh tubuh berputar saat melayang
        if (f >= su && f < su + ac) p.rot = (f - su) * 0.55;
        else if (f >= su + ac) p.rot = p.rot * 0.0;
      },
    },
  },
  draw(r, J, pose, a, pal) {
    const t = a.tick;
    const skin = '#f0c8a8', suit = pal.cloth || '#1b1233', suit2 = pal.cloth2 || '#2a1c4f', mask = pal.mask || '#140c26', hair = pal.hair || pal.accent;
    const isSpecial = a.moveKey === 'special';
    const kicking = a.activeNow && !isSpecial;
    // kuncir magenta panjang
    for (let i = 0; i < 11; i++) {
      const k = i / 10;
      r.dot([J.head[0] - 4 - i * 2.1 - (a.state === STATE.DASH ? i * 0.8 : 0), J.head[1] - 2 + i * 0.5 + Math.sin(t * 0.25 - i * 0.6) * (1 + k * 2.4)],
        i < 7 ? 3 : 2, i % 4 === 3 ? '#9b1d86' : hair);
    }
    // lengan belakang
    r.limb2(J.shB, J.elB, J.hB, 3, suit);
    r.dot(J.hB, 3, pal.accent);
    // kaki belakang (pelindung kaki bercahaya)
    r.limb2(J.hpB, J.knB, J.fB, 4, suit);
    r.line(J.knB, J.fB, 2, pal.accent2, 'f');
    r.box(J.fB[0] - 2, J.fB[1] - 3, 7, 3, pal.accent);
    // badan ramping
    r.line(J.hip, J.chest, 6, suit);
    r.line([J.chest[0] - 2, J.chest[1] + 2], [J.hip[0] + 2, J.hip[1] - 2], 1, pal.accent, 'f');
    r.line([J.hip[0] - 3.5, J.hip[1] - 2], [J.hip[0] + 3.5, J.hip[1] - 2], 2, suit2, 'f');
    // syal pinggang pendek
    r.dot([J.hip[0] - 5, J.hip[1] + Math.sin(t * 0.3) * 1], 3, pal.accent2);
    // kepala + masker
    r.disc(J.head, 5.5, hair);
    r.disc([J.head[0] + 1.8, J.head[1] + 1.5], 3.6, skin, false);
    r.box(J.head[0] + 1, J.head[1] + 1.8, 6, 3, mask, false);          // masker menutup wajah bawah
    r.dot([J.head[0] + 4, J.head[1] + 0.2], 2, '#ffffff');
    r.glow([J.head[0] + 4, J.head[1] + 0.2], 4, pal.accent, 0.4);
    // kaki depan
    r.limb2(J.hpF, J.knF, J.fF, 4, suit);
    r.line(J.knF, J.fF, 2, pal.accent2, 'f');
    r.box(J.fF[0] - 2, J.fF[1] - 3, 7, 3, pal.accent);
    if (kicking || (isSpecial && a.activeNow) || a.modeActive) { r.glow(J.fF, a.modeActive ? 6 : 7, pal.accent, a.modeActive ? 0.35 : 0.55); if (isSpecial || a.modeActive) r.glow(J.fB, 6, pal.accent2, 0.35); }
    // lengan depan
    r.limb2(J.shF, J.elF, J.hF, 3, suit);
    r.dot(J.hF, 3, pal.accent);
  },
});

/* ======================= TITAN-X — Heavy Mecha ======================= */
const TITAN = makeArt({
  id: 'titan', s: 1.42, bob: 0.5, bobSpeed: 0.08,
  arm: [10, 10], leg: [12, 12],
  idle: { hip: [0, -20], chest: [1, -33], head: [2, -41], hf: [10, -28], hb: [4, -27], ff: [9, 0], fb: [-8, 0] },
  attacks: {
    // TITAN-X — IRON COUNTER (balasan setelah Super Armor / Parry)
    reversal: {
      wind: { hip: [-3, -20], chest: [-6, -33], head: [-6, -41], hf: [-6, -46], hb: [8, -38] },
      strike: { hip: [6, -19], chest: [13, -30], head: [15, -38], hf: [42, -32], hb: [-6, -28], ff: [16, 0], fb: [-10, 0], stretch: true },
    },
    // TITAN-X — HYDRAULIC UPLIFT (S+U): membungkuk mengumpulkan tekanan lalu piston hidrolik menghantam ke atas
    launcher: {
      wind: { hip: [-3, -15], chest: [1, -26], head: [3, -34], hf: [-2, -14], hb: [8, -26], ff: [10, 0], fb: [-11, 0] },
      strike: { hip: [5, -22], chest: [10, -36], head: [11, -44], hf: [30, -58], hb: [-8, -28], ff: [16, 0], fb: [-10, 0], stretch: true },
    },
    unblock: { // OVERLOAD CRUSHER: angkat lengan robot tinggi lalu hantam ke depan
      wind: { hip: [-3, -20], chest: [-6, -33], head: [-6, -41], hf: [-4, -56], hb: [4, -44], ff: [8, 0], fb: [-12, 0] },
      strike: { hip: [6, -18], chest: [13, -29], head: [15, -37], hf: [44, -28], hb: [18, -30], ff: [17, 0], fb: [-10, 0], stretch: true },
    },
    style: { // PISTON HIDROLIK: bergantian piston 1 lengan + counter-arm & hantaman 2 lengan berat
      wind: { hf: [-4, -54], hb: [8, -42], chest: [-5, -32], head: [-5, -40], hip: [-2, -20], ff: [5, 0], fb: [-12, 0] },
      strike: { hf: [42, -33], hb: [-6, -28], stretch: true, chest: [9, -29], head: [11, -36], hip: [3, -18], ff: [15, 0], fb: [-10, 0] },
      alt: {
        wind: { hf: [-3, -52], hb: [-6, -50], chest: [-6, -32], head: [-6, -40], hip: [-2, -20], ff: [5, 0], fb: [-12, 0] },
        strike: { hf: [40, -32], hb: [28, -30], stretch: true, chest: [10, -28], head: [12, -35], hip: [4, -18], ff: [16, 0], fb: [-10, 0] },
      },
    },
    special: {
      wind: { hf: [14, -34], hb: [8, -30], chest: [-2, -33], hip: [-1, -19], ff: [10, 0], fb: [-11, 0] },
      strike: { hf: [19, -34], hb: [8, -30], chest: [3, -33], head: [4, -41], hip: [0, -19], ff: [12, 0], fb: [-11, 0] },
    },
  },
  draw(r, J, pose, a, pal) {
    const t = a.tick;
    const steel = pal.steel || '#59657a', steel2 = pal.steel2 || '#3a4354', dark = pal.plate || '#262c38', red = pal.accent, green = pal.accent2;
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.12);
    // lengan belakang
    r.limb2(J.shB, J.elB, J.hB, 6, steel2);
    r.line(J.elB, J.hB, 6, red, 'f'); r.dot(J.elB, 4, '#1b2029');
    r.disc(J.hB, 4.2, dark);
    // kaki belakang
    r.limb2(J.hpB, J.knB, J.fB, 7, steel2);
    r.disc(J.knB, 3, red);
    r.box(J.fB[0] - 3, J.fB[1] - 4, 10, 4, dark);
    // badan besar
    r.line(J.hip, J.chest, 13, steel);
    r.line([J.hip[0] - 6, J.hip[1] - 1], [J.hip[0] + 6, J.hip[1] - 1], 4, dark, 'f');
    r.box(J.chest[0] - 6, J.chest[1] + 0, 12, 3, steel2, false);
    // reaktor plasma di dada (menyala terang saat REACTOR MODE, FINISHER, INTRO, WIN, atau Boss Telegraph)
    const reactorHot = a.modeActive || a.state === STATE.FINISHER || a.state === STATE.WIN || (a.state === STATE.INTRO && (a.introFrame || 0) > 20) || (a.bossTelegraph > 0);
    r.disc([J.chest[0] + 1.5, J.chest[1] + 4], reactorHot ? 4 : 3, '#06260f', false);
    r.dot([J.chest[0] + 1.5, J.chest[1] + 4], reactorHot ? 4 : 3, reactorHot ? red : green);
    r.glow([J.chest[0] + 1.5, J.chest[1] + 4], (reactorHot ? 12 : 7) + pulse * 3, reactorHot ? red : green, reactorHot ? 0.55 : 0.28);
    if (reactorHot) r.glow([J.chest[0] + 1.5, J.chest[1] + 4], 6, green, 0.4);
    // knalpot punggung
    r.dot([J.chest[0] - 7, J.chest[1] + 3], 3, green); r.dot([J.chest[0] - 7, J.chest[1] + 7], 3, green);
    r.glow([J.chest[0] - 8, J.chest[1] + 5], 6, green, 0.2);
    // bahu merah
    r.disc([J.shB[0] - 1, J.shB[1] - 1], 4.6, red);
    // kepala (helm)
    r.disc(J.head, 6, steel);
    r.box(J.head[0] - 2, J.head[1] + 3, 8, 3, dark, false);               // rahang
    r.line([J.head[0] + 0.5, J.head[1] - 0.5], [J.head[0] + 6.5, J.head[1] - 0.5], 3, red, 'f'); // visor merah
    r.glow([J.head[0] + 4, J.head[1] - 0.5], 6, red, 0.4);
    r.line([J.head[0] - 2, J.head[1] - 6], [J.head[0] - 3, J.head[1] - 11], 1, steel2);          // antena
    r.dot([J.head[0] - 3, J.head[1] - 11.5], 2, ((t >> 4) & 1) ? green : red);
    // kaki depan
    r.limb2(J.hpF, J.knF, J.fF, 7, steel);
    r.disc(J.knF, 3, red);
    r.box(J.fF[0] - 3, J.fF[1] - 4, 10, 4, dark);
    // bahu depan
    r.disc([J.shF[0] + 1, J.shF[1] - 1], 5, red);
    // lengan depan
    if (pose.stretch) { // hydraulic piston: lengan memanjang lurus
      r.line(J.shF, J.hF, 4, '#9aa6bb');
      const n = 5;
      for (let i = 1; i <= n; i++) {
        const k = i / (n + 1);
        r.dot([lerp(J.shF[0], J.hF[0], k), lerp(J.shF[1], J.hF[1], k)], 6, red);
      }
    } else {
      r.limb2(J.shF, J.elF, J.hF, 6, steel);
      r.line(J.elF, J.hF, 6, red, 'f'); r.dot(J.elF, 4, '#1b2029');
    }
    if (a.moveKey === 'special' && a.move) {
      // meriam plasma di lengan depan
      const m = a.move;
      const barrelEnd = [J.hF[0] + 9, J.hF[1]];
      r.line(J.hF, barrelEnd, 5, dark);
      r.dot(barrelEnd, 3, red);
      const charge = a.atkFrame < m.startupFrames ? a.atkFrame / m.startupFrames : 1;
      r.glow(barrelEnd, 3 + charge * 7, green, 0.5);
      r.dot(barrelEnd, 2 + charge * 3, '#ffffff');
      if (a.activeNow && m.beam) {
        // SINAR LASER: dari moncong sampai ujung layar
        const c = r.c;
        const x0 = r.px(barrelEnd)[0];
        const edge = r.f > 0 ? 480 : 0;
        const left = Math.min(x0, edge), w = Math.abs(edge - x0);
        const cy = r.oy + m.hitY + m.hitH / 2;
        const flick = (t % 2) ? 1 : 0;
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.28; c.fillStyle = green; c.fillRect(left, cy - m.hitH / 2 - 5 - flick, w, m.hitH + 10 + flick * 2);
        c.globalAlpha = 0.85; c.fillStyle = green; c.fillRect(left, cy - m.hitH / 2 + 2, w, m.hitH - 4);
        c.globalAlpha = 1; c.fillStyle = '#eafff2'; c.fillRect(left, cy - 3, w, 6);
        // percikan sepanjang sinar
        c.fillStyle = '#ffffff';
        for (let i = 0; i < 14; i++) {
          const sx = left + ((i * 37 + t * 19) % Math.max(1, w));
          c.fillRect(sx, cy - 8 + ((i * 7 + t) % 17), 2, 2);
        }
        c.restore();
      }
    } else {
      r.disc(J.hF, 4.6, dark);
      r.dot([J.hF[0] + 2, J.hF[1] - 2], 2, green);
    }
  },
});

export const ART = { kaze: KAZE, volt: VOLT, sora: SORA, titan: TITAN };

/* ------------------------------------------------------------------
 * API publik
 * ------------------------------------------------------------------ */

/**
 * Menggambar satu karakter.
 * @param a    data animasi (Fighter.getAnim())
 * @param opts { x, y, facing, flash, tint, alpha, data }
 */
export function drawFighterSprite(ctx, data, a, opts = {}) {
  const art = ART[data.id];
  const pal = opts.palette || data.colors;
  const x = opts.x ?? a.x, y = opts.y ?? a.y, facing = opts.facing ?? a.facing;
  const pose = computePose(art, a);
  const J = solve(art, pose);
  const scale = art.s * (opts.scaleMul || 1);
  const rig = new Rig(ctx, x, y, facing, scale, !!opts.flash, opts.tint || null);
  ctx.save();
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  art.draw(rig, J, pose, a, pal);
  // Bagian tubuh yang menyerang menyala sesuai palet warna aktif (mengikuti variasi tangan/kaki)
  if (a.activeNow && a.move && a.move.limb && a.move.limb !== 'sword' && !opts.tint) {
    const al = pose.activeLimb;
    const pt = al === 'hb' ? J.hB : al === 'fb' ? J.fB : (a.move.limb === 'foot' ? J.fF : J.hF);
    const ub = a.moveKey === 'unblock';
    const fin = !!a.sigFinisher;
    const col = ub ? pal.accent : pal.accent;
    rig.glow(pt, (ub || fin) ? 10 : 5, col, (ub || fin) ? 0.78 : 0.45);
    rig.dot(pt, (ub || fin) ? 3 : 2, '#ffffff');
  }
  // Kilau Finisher unik pada Signature Combo (mengikuti warna palet aktif)
  if (a.sigFinisher && !opts.tint) {
    if (data.id === 'kaze') {
      const dir = [Math.cos(pose.wa), Math.sin(pose.wa)];
      const tip = [J.hF[0] + dir[0] * 30, J.hF[1] + dir[1] * 30];
      rig.glowLine(J.hF, tip, 9, pal.accent, 0.65);
      rig.glow(tip, 8, '#ffffff', 0.7);
    } else if (data.id === 'volt') {
      rig.glow(J.hF, 9, pal.accent2, 0.6);
      rig.glow(J.hB, 8, pal.accent, 0.5);
    } else if (data.id === 'sora') {
      rig.glow(J.fF, 9, pal.accent, 0.65);
      rig.glow(J.fB, 7, pal.accent2, 0.5);
    } else if (data.id === 'titan') {
      rig.glow(J.hF, 11, pal.accent, 0.65);
      rig.glow(J.chest, 9, pal.accent2, 0.4);
    }
  }
  ctx.restore();
  return { pose, J };
}

/** Animasi demo untuk menu: idle -> tinju -> tendang -> sapuan -> serangan khas -> spesial. */
export function previewAnim(data, tFrames) {
  const m = data.moves;
  const total = (k) => m[k].startupFrames + m[k].activeFrames + m[k].recoveryFrames;
  const seq = [
    { k: null, len: 60 },
    { k: 'sPunch', alt: 0, len: total('sPunch') + 8 }, { k: 'sPunch', alt: 1, len: total('sPunch') + 10 },
    { k: 'sKick', alt: 0, len: total('sKick') + 10 }, { k: 'sKick', alt: 1, len: total('sKick') + 12 },
    { k: null, len: 20 }, { k: 'cKick', alt: 0, len: total('cKick') + 14 }, { k: null, len: 20 },
    { k: 'style', alt: 0, len: total('style') + 12 }, { k: null, len: 30 },
    { k: 'special', alt: 0, len: total('special') + 12 }, { k: null, len: 50 },
  ];
  const cycle = seq.reduce((s, e) => s + e.len, 0);
  let t = tFrames % cycle;
  let cur = seq[0];
  for (const e of seq) { if (t < e.len) { cur = e; break; } t -= e.len; }
  const base = {
    state: STATE.IDLE, frame: t, tick: Math.floor(tFrames), atkFrame: 0, move: null, moveKey: null, activeNow: false,
    attackAlt: cur.alt || 0,
    vx: 0, vy: 0, onGround: true, crouch: false, walkDir: 1, dashRel: 1,
    koFrame: 0, facing: 1, hitFlash: 0, energyFull: false,
  };
  if (!cur.k) return base;
  const mv = m[cur.k];
  base.state = STATE.ATTACK;
  base.move = mv; base.moveKey = cur.k;
  base.atkFrame = Math.min(t, total(cur.k) - 1);
  base.activeNow = base.atkFrame >= mv.startupFrames && base.atkFrame < mv.startupFrames + mv.activeFrames;
  return base;
}

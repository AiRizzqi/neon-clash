/* =====================================================================
 * NEON CLASH 4.0 — src/engine/rng.js
 * ---------------------------------------------------------------------
 * Generator angka acak deterministik (Mulberry32) berbasis seed.
 * Dipakai oleh AIController dan sistem Replay agar pemutaran ulang
 * pertandingan (Replay Playback) menghasilkan simulasi yang konsisten.
 * ===================================================================== */

export class SeededRNG {
  constructor(seed = Date.now()) {
    this.initialSeed = (seed >>> 0) || 1;
    this.state = this.initialSeed;
  }

  reset(seed = this.initialSeed) {
    this.initialSeed = (seed >>> 0) || 1;
    this.state = this.initialSeed;
  }

  /** Menghasilkan bilangan acak deterministik dalam rentang [0, 1). */
  next() {
    let t = (this.state += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(a = 0, b = 1) {
    return a + this.next() * (b - a);
  }
}

/**
 * Menghitung checksum ringan kondisi pertandingan (posisi, HP, energi, state)
 * untuk deteksi desync selama pemutaran Replay.
 */
export function computeMatchChecksum(match) {
  let h = 2166136261 >>> 0;
  const mix = (v) => {
    h ^= (Math.round(v) & 0xffffffff);
    h = Math.imul(h, 16777619) >>> 0;
  };
  mix(match.frameCount);
  mix(match.round);
  mix(match.timer);
  mix(match.wins[0]);
  mix(match.wins[1]);
  for (const f of match.fighters) {
    mix(f.x * 10);
    mix(f.y * 10);
    mix(f.hp);
    mix(f.energy * 10);
    mix(f.facing);
    mix(f.stateFrame);
    mix(f.atkFrame);
  }
  return h >>> 0;
}

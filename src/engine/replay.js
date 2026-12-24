/* =====================================================================
 * NEON CLASH 4.0 — src/engine/replay.js
 * ---------------------------------------------------------------------
 * Sistem REPLAY MATCH berbasis perekaman input deterministik (bukan video):
 *   - Merekam bitmask input P1 & P2 hanya saat terjadi perubahan (kompresi RLE)
 *     sehingga ukuran sangat hemat memori (~2-5 KB per pertandingan penuh).
 *   - Menyimpan seed random, karakter, palet, arena, mode, & hash konfigurasi.
 *   - Memutar ulang langsung di combat engine asli dengan kontrol:
 *     Pause, Frame Step (+1F), Slow Motion (0.25x / 0.5x), Replay Speed (1x / 1.5x / 2x),
 *     Restart Replay, serta deteksi Desync otomatis lewat checksum berkala.
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';
import { EMPTY_INPUT } from './fighter.js';
import { computeMatchChecksum } from './rng.js';

const INPUT_BITS = [
  'left', 'right', 'down', 'leftPressed', 'rightPressed',
  'jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'special', 'grab', 'mode', 'burst',
];

/** Encode objek input menjadi 1 angka bitmask (15-bit) agar sangat ringan. */
export function encodeInput(inp) {
  if (!inp) return 0;
  let mask = 0;
  for (let i = 0; i < INPUT_BITS.length; i++) {
    if (inp[INPUT_BITS[i]]) mask |= (1 << i);
  }
  return mask;
}

/** Decode bitmask 15-bit kembali menjadi objek input Fighter. */
export function decodeInput(mask) {
  if (!mask) return EMPTY_INPUT;
  const out = {};
  for (let i = 0; i < INPUT_BITS.length; i++) {
    out[INPUT_BITS[i]] = Boolean(mask & (1 << i));
  }
  return out;
}

/** Hash singkat konfigurasi balancing untuk memverifikasi kecocokan versi replay. */
export function getBalanceSignature() {
  const keys = ['maxEnergy', 'chipRate', 'comboDamageDecay', 'comboMinScale', 'parryWindow', 'burstCost', 'roundTime'];
  return keys.map((k) => `${k}:${BALANCE[k] ?? 0}`).join('|');
}

/** Perekam input per frame selama pertandingan nyata. */
export class ReplayRecorder {
  constructor(cfg, seed) {
    this.seed = seed >>> 0;
    this.cfg = {
      p1: cfg.p1,
      p2: cfg.p2,
      p1Palette: cfg.p1Palette ?? 0,
      p2Palette: cfg.p2Palette ?? 0,
      arena: cfg.arena,
      difficulty: cfg.difficulty || 'normal',
      mode: cfg.mode || 'versus',
      roundsToWin: cfg.roundsToWin || BALANCE.roundsToWin,
      isBoss: !!cfg.isBoss,
      bossBattle: !!cfg.bossBattle,
      bossMaxHp: cfg.bossMaxHp || null,
      bossName: cfg.bossName || null,
      p1StartHp: cfg.p1StartHp ?? null,
      roundTitle: cfg.roundTitle || null,
      skipIntro: !!cfg.skipIntro,
    };
    this.introSkipFrame = -1;
    this.balanceSig = getBalanceSignature();
    this.frames = 0;
    // Format RLE: array [deltaFrame, maskP1, maskP2] hanya saat input != sebelumnya
    this.events = [];
    this.lastM1 = -1;
    this.lastM2 = -1;
    this.checksums = []; // [frame, hash] setiap 60 frame
    this.finalChecksum = 0;
  }

  recordFrame(frame, in1, in2, match) {
    const m1 = encodeInput(in1);
    const m2 = encodeInput(in2);
    if (m1 !== this.lastM1 || m2 !== this.lastM2) {
      this.events.push([frame, m1, m2]);
      this.lastM1 = m1;
      this.lastM2 = m2;
    }
    this.frames = frame;
    if (frame > 0 && frame % 60 === 0 && match) {
      this.checksums.push([frame, computeMatchChecksum(match)]);
    }
  }

  finalize(match, winner, wins) {
    this.finalChecksum = match ? computeMatchChecksum(match) : 0;
    return {
      id: 'rep_' + Date.now() + '_' + (this.seed & 0xffff),
      createdAt: Date.now(),
      version: 4,
      seed: this.seed,
      cfg: this.cfg,
      balanceSig: this.balanceSig,
      totalFrames: this.frames,
      events: this.events,
      checksums: this.checksums,
      finalChecksum: this.finalChecksum,
      winner,
      wins: [...wins],
    };
  }
}

/** Pemutar ulang replay dengan kontrol Pause, Frame Step, Speed, Restart & Deteksi Desync. */
export class ReplayPlayer {
  constructor(data) {
    this.data = data;
    this.reset();
  }

  reset() {
    this.cursor = 0;
    this.curM1 = 0;
    this.curM2 = 0;
    this.csCursor = 0;
    this.desyncDetected = false;
    this.desyncFrame = -1;
    this.desyncReason = '';
    this.speed = 1;            // 0.25 | 0.5 | 1 | 1.5 | 2
    this.paused = false;
    this.stepAllowance = 0;
    this.finished = false;
    // Cek kecocokan konfigurasi balancing sejak awal
    if (this.data.balanceSig && this.data.balanceSig !== getBalanceSignature()) {
      this.desyncDetected = true;
      this.desyncFrame = 0;
      this.desyncReason = 'Konfigurasi balancing berubah sejak replay direkam.';
    }
  }

  getTimeScale() {
    if (this.paused && this.stepAllowance <= 0) return 0;
    return this.speed;
  }

  togglePause() {
    this.paused = !this.paused;
    this.stepAllowance = 0;
    return this.paused;
  }

  stepOneFrame() {
    this.paused = true;
    this.stepAllowance++;
  }

  cycleSpeed() {
    const order = [1, 1.5, 2, 0.5, 0.25];
    const next = order[(order.indexOf(this.speed) + 1) % order.length];
    this.speed = next;
    return next;
  }

  /** Mengambil pasangan input [in1, in2] pada frame logika `frame`. */
  getInputs(frame) {
    const evs = this.data.events || [];
    while (this.cursor < evs.length && evs[this.cursor][0] <= frame) {
      this.curM1 = evs[this.cursor][1];
      this.curM2 = evs[this.cursor][2];
      this.cursor++;
    }
    if (frame > (this.data.totalFrames || 0) + 180) {
      this.finished = true;
    }
    return [decodeInput(this.curM1), decodeInput(this.curM2)];
  }

  /** Memverifikasi checksum deterministik terhadap rekaman asli. */
  verifyChecksum(frame, match) {
    if (this.desyncDetected) return false;
    const list = this.data.checksums || [];
    while (this.csCursor < list.length && list[this.csCursor][0] < frame) this.csCursor++;
    if (this.csCursor < list.length && list[this.csCursor][0] === frame) {
      const expected = list[this.csCursor][1];
      const actual = computeMatchChecksum(match);
      this.csCursor++;
      if (actual !== expected) {
        this.desyncDetected = true;
        this.desyncFrame = frame;
        this.desyncReason = `State checksum berbeda pada frame ${frame}.`;
        return false;
      }
    }
    return true;
  }
}

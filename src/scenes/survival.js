/* =====================================================================
 * NEON CLASH 3.0 — src/scenes/survival.js
 * ---------------------------------------------------------------------
 * Pengelola SURVIVAL MODE:
 *   - Pertarungan beruntun 1 ronde per lawan dengan HP CARRY-OVER.
 *   - Setelah menang, pemain memulihkan 30% max HP (tidak penuh 100%).
 *   - Tingkat kesulitan meningkat bertahap & tetap adil:
 *       Streak 0-1 -> Mudah | 2-4 -> Sedang | 5-7 -> Susah | 8+ -> Boss
 *   - Skor meningkat sesuai win streak, tersimpan di localStorage.
 * ===================================================================== */

import { CHARACTER_LIST, CHARACTERS } from '../data/characters.js';
import { ARENA_LIST } from '../data/arenas.js';
import { createEmptyPlayerStats, mergePlayerStats } from '../engine/stats.js';
import { storage } from '../engine/storage.js';

export const SURVIVAL_HEAL_RATIO = 0.30; // pemulihan 30% HP maksimal setiap menang

export class SurvivalRun {
  constructor(charId, palette = 0, store = storage) {
    this.store = store;
    this.charId = charId;
    this.palette = palette;
    this.maxHp = CHARACTERS[charId].stats.hp;
    this.currentHp = this.maxHp;
    this.winStreak = 0;
    this.score = 0;
    this.lastOpp = null;
    this.runStats = createEmptyPlayerStats();
    this.over = false;
  }

  /** Menentukan kesulitan lawan berikutnya secara bertahap & adil. */
  nextDifficulty() {
    if (this.winStreak <= 1) return 'easy';
    if (this.winStreak <= 4) return 'normal';
    if (this.winStreak <= 7) return 'hard';
    return 'boss';
  }

  /** Memilih lawan berikutnya (menghindari pengulangan persis bila memungkinkan). */
  pickOpponent() {
    const ids = CHARACTER_LIST.map((c) => c.id);
    const pool = ids.filter((id) => id !== this.lastOpp);
    const opp = pool[Math.floor(Math.random() * pool.length)] || ids[0];
    this.lastOpp = opp;
    return opp;
  }

  getMatchConfig() {
    const opp = this.pickOpponent();
    const arena = ARENA_LIST[this.winStreak % ARENA_LIST.length].id;
    const p2Palette = opp === this.charId ? (this.palette + 1) % 4 : (this.winStreak % 4);
    return {
      mode: 'survival',
      p1: this.charId,
      p2: opp,
      p1Palette: this.palette,
      p2Palette,
      arena,
      difficulty: this.nextDifficulty(),
      roundsToWin: 1,                  // 1 ronde per duel agar HP carry-over terasa murni
      p1StartHp: this.currentHp,
      survivalStreak: this.winStreak,
      survivalScore: this.score,
    };
  }

  /** Memproses hasil 1 duel Survival. */
  onMatchEnd(res) {
    const s1 = res.stats && res.stats[0] ? res.stats[0] : null;
    if (s1) mergePlayerStats(this.runStats, s1);

    if (res.winner === 0) {
      this.winStreak++;
      const remHp = Math.max(1, Math.round(res.p1Hp ?? this.currentHp));
      const heal = Math.round(this.maxHp * SURVIVAL_HEAL_RATIO);
      this.currentHp = Math.min(this.maxHp, remHp + heal);

      const mult = 1 + (this.winStreak - 1) * 0.25;
      const stylePts = s1 ? ((s1.perfectParries || 0) * 150 + (s1.sigCombos || 0) * 200 + (s1.counterHits || 0) * 80) : 0;
      const gained = Math.round((1000 + remHp * 4 + stylePts) * mult);
      this.score += gained;

      // Perbarui best streak & high score secara langsung agar achievement SURVIVOR langsung terpantau
      const sv = this.store.data.survival;
      if (this.winStreak > sv.bestStreak) sv.bestStreak = this.winStreak;
      if (this.score > sv.highScore) sv.highScore = this.score;
      if (this.winStreak > this.store.data.profile.survivalBestStreak) {
        this.store.data.profile.survivalBestStreak = this.winStreak;
      }
      this.store.save();

      return {
        status: 'continue',
        winStreak: this.winStreak,
        gainedScore: gained,
        totalScore: this.score,
        healed: this.currentHp - remHp,
        nextHp: this.currentHp,
        maxHp: this.maxHp,
        bestStreak: sv.bestStreak,
        highScore: sv.highScore,
      };
    }

    // Kalah -> Game Over Survival
    this.over = true;
    this.store.recordSurvivalResult(this.winStreak, this.score);
    const sv = this.store.data.survival;
    return {
      status: 'game_over',
      winStreak: this.winStreak,
      totalScore: this.score,
      bestStreak: sv.bestStreak,
      highScore: sv.highScore,
      runStats: { ...this.runStats },
    };
  }
}

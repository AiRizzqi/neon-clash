/* =====================================================================
 * NEON CLASH 3.0 — src/scenes/arcade.js
 * ---------------------------------------------------------------------
 * Pengelola ARCADE MODE (4 Stage berurutan -> FINAL BOSS -> Ending):
 *   - Stage 1: Lawan 1 (Mudah)  — Dojo Gerhana
 *   - Stage 2: Lawan 2 (Sedang) — Gang Kota Neon
 *   - Stage 3: Lawan 3 (Susah)  — Kuil Magma
 *   - Stage 4: FINAL BOSS (AI Boss adil tanpa bonus damage) — Atap Badai
 *
 * Menggunakan Match combat engine asli (tanpa duplikasi logika combat).
 * Mendukung Continue, Game Over, Ending unik tiap karakter, statistik
 * perjalanan Arcade, High Score, serta Save/Load progres di localStorage.
 * ===================================================================== */

import { CHARACTER_LIST, CHARACTERS } from '../data/characters.js';
import { createEmptyPlayerStats, mergePlayerStats } from '../engine/stats.js';
import { storage } from '../engine/storage.js';

export const ARCADE_ENDINGS = {
  kaze: {
    title: 'BLADE OF THE ECLIPSE',
    epilogue: 'Dengan tebasan terakhir di bawah badai neon, KAZE menuntaskan sumpah roninnya. Pedang siber kembali disarungkan — menjaga keseimbangan kota dari balik bayangan.',
  },
  volt: {
    title: 'KING OF THE STREETS',
    epilogue: 'Sorak-sorai gang neon menggema saat VOLT menaklukkan lawan terkuat di puncak menara. Petir di kepalannya membuktikan bahwa semangat jalanan tak pernah padam.',
  },
  sora: {
    title: 'CELESTIAL HORIZON',
    epilogue: 'Melampaui kecepatan cahaya neon, SORA mendarat anggun di atas awan badai. Tanpa jejak, ia melesat menuju cakrawala baru sebagai legenda tak tersentuh.',
  },
  titan: {
    title: 'REACTOR ASCENDANT',
    epilogue: 'Reaktor inti TITAN-X stabil pada daya puncak setelah meruntuhkan seluruh penantang. Sang raksasa baja berdiri kokoh — tak tergoyahkan sebagai puncak evolusi mekanis.',
  },
};

const STAGE_ARENAS = ['cherry_plaza', 'sunset_pier', 'cyber_grid', 'storm'];
const STAGE_DIFFS = ['easy', 'normal', 'hard', 'boss'];

/** Menyusun 4 lawan Arcade secara teratur (3 karakter lain + 1 Final Boss). */
function buildArcadeLadder(playerCharId) {
  const others = CHARACTER_LIST.map((c) => c.id).filter((id) => id !== playerCharId);
  // Final Boss: pilih TITAN-X (atau KAZE jika pemain memakai TITAN-X) dengan palet khusus Boss
  const bossId = playerCharId === 'titan' ? 'kaze' : 'titan';
  const mid = others.filter((id) => id !== bossId);
  // 3 stage reguler + 1 stage Final Boss (total 4 stage)
  const order = [...mid, bossId, bossId];
  return order.slice(0, 4).map((oppId, idx) => ({
    stage: idx + 1,
    totalStages: 4,
    opponent: oppId,
    oppPalette: idx === 3 ? 1 : (oppId === playerCharId ? 1 : 0),
    arena: STAGE_ARENAS[idx],
    difficulty: STAGE_DIFFS[idx],
    isBoss: idx === 3,
    bossTitle: idx === 3 ? `FINAL BOSS: ${CHARACTERS[oppId].name} OVERDRIVE` : `STAGE ${idx + 1}: ${CHARACTERS[oppId].name}`,
  }));
}

export class ArcadeRun {
  constructor(charId, palette = 0, store = storage) {
    this.store = store;
    this.charId = charId;
    this.palette = palette;
    this.ladder = buildArcadeLadder(charId);
    this.stageIndex = 0;       // 0..3
    this.score = 0;
    this.continuesUsed = 0;
    this.maxContinues = 3;
    this.journeyStats = createEmptyPlayerStats();
    this.finished = false;
    this.cleared = false;
  }

  /** Memulihkan perjalanan Arcade tersimpan dari localStorage (jika ada). */
  static fromSaved(store = storage) {
    const saved = store.loadArcadeRun();
    if (!saved || !CHARACTERS[saved.charId]) return null;
    const run = new ArcadeRun(saved.charId, saved.palette || 0, store);
    run.stageIndex = Math.max(0, Math.min(3, saved.stageIndex || 0));
    run.score = saved.score || 0;
    run.continuesUsed = saved.continuesUsed || 0;
    if (saved.journeyStats) run.journeyStats = { ...createEmptyPlayerStats(), ...saved.journeyStats };
    return run;
  }

  saveProgress() {
    if (this.finished) {
      this.store.saveArcadeRun(null);
      return;
    }
    this.store.saveArcadeRun({
      charId: this.charId,
      palette: this.palette,
      stageIndex: this.stageIndex,
      score: this.score,
      continuesUsed: this.continuesUsed,
      journeyStats: { ...this.journeyStats },
    });
  }

  currentStage() {
    return this.ladder[this.stageIndex];
  }

  /** Menghasilkan objek konfigurasi `Match` untuk stage saat ini. */
  getMatchConfig() {
    const st = this.currentStage();
    const p2Pal = (st.opponent === this.charId && st.oppPalette === this.palette)
      ? (this.palette + 1) % 4
      : st.oppPalette;
    return {
      mode: 'arcade',
      p1: this.charId,
      p2: st.opponent,
      p1Palette: this.palette,
      p2Palette: p2Pal,
      arena: st.arena,
      difficulty: st.difficulty,
      arcadeStage: st.stage,
      arcadeTotal: st.totalStages,
      isBoss: st.isBoss,
      arcadeScore: this.score,
    };
  }

  /** Memproses hasil 1 pertandingan Arcade (menang -> naik stage/ending, kalah -> Continue/Game Over). */
  onMatchEnd(res) {
    const s1 = res.stats && res.stats[0] ? res.stats[0] : null;
    if (s1) mergePlayerStats(this.journeyStats, s1);

    const st = this.currentStage();
    if (res.winner === 0) {
      // Skor adil berbasis performa nyata
      const base = st.isBoss ? 5000 : (1500 + st.stage * 500);
      const hpBonus = Math.round((res.p1HpRatio || 0) * 1000);
      const styleBonus = s1
        ? ((s1.perfectParries || 0) * 250 + (s1.sigCombos || 0) * 300 + (s1.counterHits || 0) * 100 + (s1.finishers || 0) * 600)
        : 0;
      const stageScore = base + hpBonus + styleBonus;
      this.score += stageScore;

      if (this.stageIndex + 1 >= this.ladder.length) {
        this.finished = true;
        this.cleared = true;
        this.store.recordArcadeClear(this.charId, this.score);
        return {
          status: 'ending',
          stageScore,
          totalScore: this.score,
          highScore: this.store.data.arcade.highScore,
          ending: ARCADE_ENDINGS[this.charId],
          journeyStats: { ...this.journeyStats },
          continuesUsed: this.continuesUsed,
        };
      }
      this.stageIndex++;
      this.saveProgress();
      return {
        status: 'next_stage',
        stageScore,
        totalScore: this.score,
        nextStage: this.currentStage(),
      };
    }

    // Kalah: tawarkan Continue jika masih tersisa, atau langsung Game Over
    const canContinue = this.continuesUsed < this.maxContinues;
    this.saveProgress();
    return {
      status: canContinue ? 'continue_prompt' : 'game_over',
      stage: st,
      totalScore: this.score,
      highScore: this.store.data.arcade.highScore,
      continuesLeft: Math.max(0, this.maxContinues - this.continuesUsed),
      journeyStats: { ...this.journeyStats },
    };
  }

  /** Menggunakan 1 Continue untuk mengulang stage saat ini (skor dikurangi penalti kecil). */
  useContinue() {
    if (this.continuesUsed >= this.maxContinues) return false;
    this.continuesUsed++;
    this.score = Math.max(0, Math.floor(this.score * 0.85));
    this.saveProgress();
    return true;
  }

  /** Mengakhiri perjalanan Arcade (Game Over). */
  giveUp() {
    this.finished = true;
    this.cleared = false;
    if (this.score > this.store.data.arcade.highScore) {
      this.store.data.arcade.highScore = this.score;
      this.store.data.arcade.bestChar = this.charId;
    }
    this.store.saveArcadeRun(null);
    this.store.save(true);
    return {
      status: 'game_over',
      totalScore: this.score,
      highScore: this.store.data.arcade.highScore,
      stageReached: this.stageIndex + 1,
      journeyStats: { ...this.journeyStats },
    };
  }
}

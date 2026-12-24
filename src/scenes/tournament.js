/* =====================================================================
 * NEON CLASH 4.0 — src/scenes/tournament.js
 * ---------------------------------------------------------------------
 * FASE 10: LOCAL TOURNAMENT MODE (Bracket 4 atau 8 peserta):
 *   - Mendukung campuran Pemain Manusia (1P / lokal multiplayer) & AI.
 *   - Melacak progres setiap ronde (Quarterfinal -> Semifinal -> Final),
 *     mengangkat pemenang secara akurat, mendukung Rematch saat seri,
 *     serta menobatkan Champion di akhir turnamen.
 * ===================================================================== */

import { CHARACTER_LIST, CHARACTERS } from '../data/characters.js';
import { ARENA_LIST } from '../data/arenas.js';

const AI_NAMES = ['ALPHA', 'BLADE', 'CYBER', 'DELTA', 'ECHO', 'NOVA', 'PULSE', 'VEX'];

export class TournamentRun {
  /**
   * @param size         4 | 8 peserta
   * @param humanEntries array [{ name, charId, palette }] (minimal 1 pemain)
   * @param difficulty   'easy' | 'normal' | 'hard'
   */
  constructor(size = 4, humanEntries = [{ name: 'PEMAIN 1', charId: 'kaze', palette: 0 }], difficulty = 'normal') {
    this.size = size === 8 ? 8 : 4;
    this.difficulty = difficulty;
    this.participants = this.buildParticipants(humanEntries);
    this.rounds = [];          // rounds[r] = [{ p1, p2, winner, score, played, arena }]
    this.curRound = 0;
    this.curMatch = 0;
    this.champion = null;
    this.buildInitialRound();
  }

  buildParticipants(humans) {
    const out = humans.slice(0, this.size).map((h, i) => ({
      id: 'h_' + i,
      name: h.name || `P${i + 1}`,
      charId: h.charId || 'kaze',
      palette: h.palette ?? 0,
      isHuman: true,
    }));
    let aiIdx = 0;
    while (out.length < this.size) {
      const c = CHARACTER_LIST[(out.length + aiIdx) % CHARACTER_LIST.length];
      out.push({
        id: 'ai_' + aiIdx,
        name: `CPU ${AI_NAMES[aiIdx % AI_NAMES.length]}`,
        charId: c.id,
        palette: aiIdx % 4,
        isHuman: false,
      });
      aiIdx++;
    }
    return out;
  }

  buildInitialRound() {
    const r0 = [];
    for (let i = 0; i < this.participants.length; i += 2) {
      r0.push({
        p1: this.participants[i],
        p2: this.participants[i + 1],
        winner: null,
        score: '',
        played: false,
        arena: ARENA_LIST[(i / 2) % ARENA_LIST.length].id,
      });
    }
    this.rounds = [r0];
    // Siapkan kerangka ronde berikutnya agar tampilan bracket langsung lengkap
    let count = r0.length / 2;
    let rIdx = 1;
    while (count >= 1) {
      const arr = [];
      for (let m = 0; m < count; m++) {
        arr.push({ p1: null, p2: null, winner: null, score: '', played: false, arena: ARENA_LIST[(rIdx * 3 + m) % ARENA_LIST.length].id });
      }
      this.rounds.push(arr);
      count /= 2;
      rIdx++;
    }
  }

  roundLabel(rIdx) {
    const rem = this.rounds.length - 1 - rIdx;
    if (rem === 0) return 'GRAND FINAL';
    if (rem === 1) return 'SEMIFINAL';
    return 'PEREMPAT FINAL';
  }

  currentSlot() {
    if (this.champion) return null;
    return this.rounds[this.curRound]?.[this.curMatch] || null;
  }

  /** Menghasilkan konfigurasi Match untuk pertandingan saat ini (mendukung PvP & 1P vs AI). */
  getMatchConfig() {
    const slot = this.currentSlot();
    if (!slot || !slot.p1 || !slot.p2) return null;
    const bothHuman = slot.p1.isHuman && slot.p2.isHuman;
    // Pastikan manusia selalu di slot P1 saat melawan AI
    const swap = !slot.p1.isHuman && slot.p2.isHuman;
    const left = swap ? slot.p2 : slot.p1;
    const right = swap ? slot.p1 : slot.p2;
    const p2Pal = (left.charId === right.charId && left.palette === right.palette)
      ? (left.palette + 1) % 4 : right.palette;
    return {
      mode: bothHuman ? 'pvp' : 'tournament',
      tournamentMode: true,
      swapped: swap,
      p1: left.charId,
      p2: right.charId,
      p1Palette: left.palette,
      p2Palette: p2Pal,
      arena: slot.arena,
      difficulty: this.difficulty,
      roundsToWin: 2,
      roundTitle: this.roundLabel(this.curRound),
    };
  }

  /** Menyelesaikan duel AI vs AI secara cepat agar turnamen mengalir lancar. */
  simulateCurrentAiMatch() {
    const slot = this.currentSlot();
    if (!slot || slot.p1.isHuman || slot.p2.isHuman) return null;
    const wIdx = Math.random() < 0.5 ? 0 : 1;
    const loseRounds = Math.random() < 0.4 ? 1 : 0;
    const wins = wIdx === 0 ? [2, loseRounds] : [loseRounds, 2];
    return this.recordMatchResult(wIdx, wins, false);
  }

  /** Mencatat hasil pertandingan (winnerIdx: 0 = P1, 1 = P2, -1 = Seri -> butuh rematch). */
  recordMatchResult(winnerIdx, wins, swapped = false) {
    const slot = this.currentSlot();
    if (!slot) return { status: 'champion', champion: this.champion };
    if (winnerIdx === -1) {
      return { status: 'rematch', slot };
    }
    const realWin = swapped ? (winnerIdx === 0 ? 1 : 0) : winnerIdx;
    const winner = realWin === 0 ? slot.p1 : slot.p2;
    slot.winner = winner;
    slot.played = true;
    slot.score = swapped ? `${wins[1]} - ${wins[0]}` : `${wins[0]} - ${wins[1]}`;

    // Majukan pemenang ke ronde berikutnya
    const nextR = this.curRound + 1;
    if (nextR < this.rounds.length) {
      const targetMatch = Math.floor(this.curMatch / 2);
      const isSecond = this.curMatch % 2 === 1;
      if (isSecond) this.rounds[nextR][targetMatch].p2 = winner;
      else this.rounds[nextR][targetMatch].p1 = winner;
    } else {
      this.champion = winner;
      return { status: 'champion', champion: winner, slot };
    }

    // Pindah pointer ke pertandingan berikutnya
    this.curMatch++;
    if (this.curMatch >= this.rounds[this.curRound].length) {
      this.curRound++;
      this.curMatch = 0;
    }
    return { status: 'advanced', winner, nextSlot: this.currentSlot(), roundLabel: this.roundLabel(this.curRound) };
  }
}

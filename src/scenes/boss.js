/* =====================================================================
 * NEON CLASH 4.0 — src/scenes/boss.js
 * ---------------------------------------------------------------------
 * FASE 9: BOSS BATTLE KHUSUS ("OMEGA CORE"):
 *   - 2 Fase pertarungan (Phase 1: TACTICAL -> Phase 2: OVERDRIVE saat HP <= 50%)
 *   - Pola serangan unik dengan VISUAL WARNING ("!") sebelum serangan besar
 *     sehingga pemain bisa mempelajari timing, menghindar/parry, & menghukum.
 *   - ADIL: Damage asli tanpa pengali curang, HP menantang namun wajar (240 HP).
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';
import { AIController } from '../engine/ai.js';
import { STATE, EMPTY_INPUT } from '../engine/fighter.js';

export const BOSS_CONFIG = {
  id: 'titan',
  name: 'OMEGA CORE',
  palette: 3,               // TITAN PRIME ungu-emas mencolok
  arena: 'cyber_grid',
  maxHp: 240,               // menantang namun adil & sangat bisa dikalahkan
  phase2Ratio: 0.50,        // transisi Phase 2 tepat di 50% HP
};

/**
 * Pengendali AI Boss 2-fase yang dapat dibaca & dipelajari pemain:
 *   - Setiap ~4-5 detik melancarkan pola serangan bertanda peringatan ("!")
 *     dengan telegraph 24-28 frame agar pemain punya ruang reaksi adil.
 *   - Setelah serangan besar selesai, Boss memiliki jeda buka celah singkat
 *     (weakness window) yang bisa dihukum pemain dengan kombo/Launcher!
 */
export class BossController {
  constructor(me, enemy, rng = null) {
    this.me = me;
    this.en = enemy;
    this.rng = rng;
    this.baseAi = new AIController(me, enemy, 'hard', rng);
    this.phase = 1;
    this.phaseTransitioned = false;
    this.patternCd = 190;
    this.telegraphFrames = 0;
    this.pendingPattern = null; // 'crusher' | 'beam' | 'uplift'
    this.weaknessWindow = 0;    // celah hukuman setelah serangan besar selesai
  }

  rnd() { return this.rng ? this.rng.next() : Math.random(); }

  reset() {
    this.baseAi.reset();
    this.phase = 1;
    this.phaseTransitioned = false;
    this.patternCd = 190;
    this.telegraphFrames = 0;
    this.pendingPattern = null;
    this.weaknessWindow = 0;
  }

  /** Cek & jalankan transisi Phase 2 saat HP Boss turun ke <= 50%. */
  checkPhaseTransition(world) {
    if (this.phaseTransitioned) return false;
    if (this.me.hp > 0 && this.me.hp / this.me.maxHp <= BOSS_CONFIG.phase2Ratio) {
      this.phaseTransitioned = true;
      this.phase = 2;
      this.telegraphFrames = 0;
      this.pendingPattern = null;
      this.me.modeMeter = 100; // Siap mengaktifkan Reactor Mode di Phase 2
      // Dorongan kejut tanpa damage agar transisi terlihat dramatis
      const pushDir = this.en.x >= this.me.x ? 1 : -1;
      if (Math.abs(this.en.x - this.me.x) < 110) {
        this.en.vx = pushDir * 5.2;
      }
      world.hitstop = Math.max(world.hitstop, 18);
      world.emit('bossPhase2', { boss: this.me, opponent: this.en });
      return true;
    }
    return false;
  }

  update(world) {
    this.checkPhaseTransition(world);
    const me = this.me, en = this.en;
    const free = me.state === STATE.IDLE || me.state === STATE.WALK || me.state === STATE.CROUCH || me.state === STATE.BLOCK;
    const dist = Math.abs(en.x - me.x);

    // Kelemahan yang bisa dipelajari: jeda pendinginan singkat setelah pola serangan besar
    if (this.weaknessWindow > 0) {
      this.weaknessWindow--;
      return EMPTY_INPUT;
    }

    // Fase peringatan visual ("!") sebelum serangan besar Boss meluncur
    if (this.telegraphFrames > 0) {
      me.bossTelegraph = this.telegraphFrames;
      if (!free) {
        // Jika pemain menyela / memukul Boss saat telegraph, pola dibatalkan (counterplay!)
        this.telegraphFrames = 0;
        this.pendingPattern = null;
        me.bossTelegraph = 0;
        return EMPTY_INPUT;
      }
      this.telegraphFrames--;
      if (this.telegraphFrames <= 0) {
        const pat = this.pendingPattern;
        this.pendingPattern = null;
        this.weaknessWindow = this.phase === 2 ? 22 : 30; // celah hukuman adil setelah serangan
        if (pat === 'beam' && me.energy >= BALANCE.maxEnergy) return { ...EMPTY_INPUT, special: true };
        if (pat === 'crusher' && me.canUnblock()) return { ...EMPTY_INPUT, unblock: true };
        if (pat === 'uplift') return { ...EMPTY_INPUT, down: true, style: true };
        return { ...EMPTY_INPUT, style: true };
      }
      return EMPTY_INPUT;
    }

    // Jadwalkan pola serangan khusus yang punya tanda peringatan jelas
    if (this.patternCd > 0) this.patternCd--;
    if (free && this.patternCd <= 0 && dist < 240) {
      this.patternCd = this.phase === 2 ? 170 : 230;
      if (this.phase === 2 && me.energy >= BALANCE.maxEnergy && dist > 90) {
        this.pendingPattern = 'beam';
      } else if (dist < 78 && me.canUnblock() && this.rnd() < 0.6) {
        this.pendingPattern = 'crusher';
      } else {
        this.pendingPattern = 'uplift';
      }
      this.telegraphFrames = this.phase === 2 ? 24 : 28; // peringatan jelas 0.40-0.46 detik
      me.bossTelegraph = this.telegraphFrames;
      world.emit('bossTelegraph', { boss: me, pattern: this.pendingPattern });
      return EMPTY_INPUT;
    }

    return this.baseAi.update(world);
  }
}

export function createBossMatchConfig(p1CharId, p1Palette = 0) {
  const p2Pal = (p1CharId === BOSS_CONFIG.id && p1Palette === BOSS_CONFIG.palette) ? 1 : BOSS_CONFIG.palette;
  return {
    mode: 'boss',
    p1: p1CharId,
    p2: BOSS_CONFIG.id,
    p1Palette,
    p2Palette: p2Pal,
    arena: BOSS_CONFIG.arena,
    difficulty: 'boss',
    isBoss: true,
    bossBattle: true,
    bossMaxHp: BOSS_CONFIG.maxHp,
    bossName: BOSS_CONFIG.name,
    roundsToWin: 2,
  };
}

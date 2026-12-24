/* =====================================================================
 * NEON CLASH 4.0 — src/scenes/trials.js
 * ---------------------------------------------------------------------
 * FASE 7: COMBO TRIALS (10 Trial per karakter = 40 Trial total):
 *   - 3 Beginner, 3 Intermediate, 3 Advanced, 1 Master per karakter.
 *   - Verifikasi KETAT berdasarkan serangan yang BENAR-BENAR MENGENAI
 *     lawan dalam rangkaian combo (input saja / meleset / diblok TIDAK sah).
 *   - Progress tersimpan lokal di localStorage melalui storage.js.
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';
import { STATE, EMPTY_INPUT } from '../engine/fighter.js';
import { storage } from '../engine/storage.js';

/** Pemetaan moveKey nyata dari combat engine -> token langkah Combo Trial. */
export const TRIAL_MOVE_TOKEN = {
  sPunch: 'J', aPunch: 'J', phantomQuick: 'J',
  sKick: 'K', aKick: 'K', phantomThrust: 'K',
  cPunch: 'SJ',
  cKick: 'SK',
  style: 'U',
  launcher: 'SU',
  special: 'L',
  unblock: 'I',
};

/** 40 Combo Trials (10 per karakter) yang 100% sesuai frame data asli. */
export const COMBO_TRIALS = {
  kaze: [
    { id: 'kaze_b1', tier: 'BEGINNER',     name: 'QUICK DOUBLE',      steps: ['J', 'J'],            labels: ['J', 'J'] },
    { id: 'kaze_b2', tier: 'BEGINNER',     name: 'SWIFT FANG',        steps: ['J', 'J', 'K'],       labels: ['J', 'J', 'K'] },
    { id: 'kaze_b3', tier: 'BEGINNER',     name: 'CRESCENT CANCEL',   steps: ['U', 'L'],            labels: ['U', 'L'], needEnergy: true },
    { id: 'kaze_i1', tier: 'INTERMEDIATE', name: 'CRESCENT RUSH',     steps: ['J', 'K', 'U'],       labels: ['J', 'K', 'U'] },
    { id: 'kaze_i2', tier: 'INTERMEDIATE', name: 'RISING PHANTOM',    steps: ['SU', 'J', 'U'],      labels: ['S+U', 'J', 'U'] },
    { id: 'kaze_i3', tier: 'INTERMEDIATE', name: 'SKY PHANTOM',       steps: ['SU', 'J', 'K'],      labels: ['S+U', 'J', 'K'] },
    { id: 'kaze_a1', tier: 'ADVANCED',     name: 'PHANTOM EXECUTION', steps: ['SU', 'J', 'K', 'U'], labels: ['S+U', 'J', 'K', 'U'] },
    { id: 'kaze_a2', tier: 'ADVANCED',     name: 'PHANTOM WAVE',      steps: ['SU', 'J', 'L'],      labels: ['S+U', 'J', 'L'], needEnergy: true },
    { id: 'kaze_a3', tier: 'ADVANCED',     name: 'PHANTOM STANCE',    steps: ['J', 'J', 'K'],       labels: ['T', 'J', 'J', 'K'], needMode: true },
    { id: 'kaze_m1', tier: 'MASTER',       name: 'GRAND CYBER-RONIN', steps: ['SU', 'J', 'K', 'L'], labels: ['S+U', 'J', 'K', 'L'], needEnergy: true },
  ],
  volt: [
    { id: 'volt_b1', tier: 'BEGINNER',     name: 'JAB COMBO',         steps: ['J', 'J'],                 labels: ['J', 'J'] },
    { id: 'volt_b2', tier: 'BEGINNER',     name: 'STREET RUSH',       steps: ['J', 'J', 'K'],            labels: ['J', 'J', 'K'] },
    { id: 'volt_b3', tier: 'BEGINNER',     name: 'THUNDER RISING',    steps: ['J', 'SU'],                labels: ['J', 'S+U'] },
    { id: 'volt_i1', tier: 'INTERMEDIATE', name: 'ELECTRIC BARRAGE',  steps: ['J', 'J', 'U'],            labels: ['J', 'J', 'U'] },
    { id: 'volt_i2', tier: 'INTERMEDIATE', name: 'THUNDER CANCEL',    steps: ['K', 'L'],                 labels: ['K', 'L'], needEnergy: true },
    { id: 'volt_i3', tier: 'INTERMEDIATE', name: 'STORM RUSH',        steps: ['U', 'L'],                 labels: ['U', 'L'], needEnergy: true },
    { id: 'volt_a1', tier: 'ADVANCED',     name: 'THUNDER BREAKER',   steps: ['J', 'J', 'SU', 'K', 'U'], labels: ['J', 'J', 'S+U', 'K', 'U'] },
    { id: 'volt_a2', tier: 'ADVANCED',     name: 'VOLT OVERDRIVE',    steps: ['J', 'J', 'SU', 'K'],      labels: ['J', 'J', 'S+U', 'K'] },
    { id: 'volt_a3', tier: 'ADVANCED',     name: 'OVERCHARGE RUSH',   steps: ['J', 'J', 'K'],            labels: ['T', 'J', 'J', 'K'], needMode: true },
    { id: 'volt_m1', tier: 'MASTER',       name: 'THUNDER GOD',       steps: ['J', 'J', 'SU', 'K', 'L'], labels: ['J', 'J', 'S+U', 'K', 'L'], needEnergy: true },
  ],
  sora: [
    { id: 'sora_b1', tier: 'BEGINNER',     name: 'SHADOW DOUBLE',     steps: ['K', 'K'],            labels: ['K', 'K'] },
    { id: 'sora_b2', tier: 'BEGINNER',     name: 'MOON KICK',         steps: ['K', 'K', 'SK'],      labels: ['K', 'K', 'S+K'] },
    { id: 'sora_b3', tier: 'BEGINNER',     name: 'CRESCENT FLOW',     steps: ['K', 'J', 'K'],       labels: ['K', 'J', 'K'] },
    { id: 'sora_i1', tier: 'INTERMEDIATE', name: 'SKY DANCE',         steps: ['SU', 'K', 'U'],      labels: ['S+U', 'K', 'U'] },
    { id: 'sora_i2', tier: 'INTERMEDIATE', name: 'TEMPEST LAUNCH',    steps: ['SU', 'K', 'K'],      labels: ['S+U', 'K', 'K'] },
    { id: 'sora_i3', tier: 'INTERMEDIATE', name: 'MOON TEMPEST',      steps: ['SU', 'L'],           labels: ['S+U', 'L'], needEnergy: true },
    { id: 'sora_a1', tier: 'ADVANCED',     name: 'CELESTIAL STORM',   steps: ['SU', 'K', 'K', 'U'], labels: ['S+U', 'K', 'K', 'U'] },
    { id: 'sora_a2', tier: 'ADVANCED',     name: 'SKY TEMPEST',       steps: ['SU', 'K', 'L'],      labels: ['S+U', 'K', 'L'], needEnergy: true },
    { id: 'sora_a3', tier: 'ADVANCED',     name: 'FLOW MOON KICK',    steps: ['K', 'K', 'SK'],      labels: ['T', 'K', 'K', 'S+K'], needMode: true },
    { id: 'sora_m1', tier: 'MASTER',       name: 'CELESTIAL TEMPEST', steps: ['SU', 'K', 'K', 'L'], labels: ['S+U', 'K', 'K', 'L'], needEnergy: true },
  ],
  titan: [
    { id: 'titan_b1', tier: 'BEGINNER',     name: 'IRON CRUSHER',          steps: ['J', 'K'],            labels: ['J', 'K'] },
    { id: 'titan_b2', tier: 'BEGINNER',     name: 'HYDRAULIC SMASH',       steps: ['J', 'SU'],           labels: ['J', 'S+U'] },
    { id: 'titan_b3', tier: 'BEGINNER',     name: 'SKY HYPER BEAM',        steps: ['SU', 'L'],           labels: ['S+U', 'L'], needEnergy: true },
    { id: 'titan_i1', tier: 'INTERMEDIATE', name: 'TITAN BARRAGE',         steps: ['SU', 'J', 'K'],      labels: ['S+U', 'J', 'K'] },
    { id: 'titan_i2', tier: 'INTERMEDIATE', name: 'REACTOR BEAM',          steps: ['SU', 'L'],           labels: ['T', 'S+U', 'L'], needEnergy: true, needMode: true },
    { id: 'titan_i3', tier: 'INTERMEDIATE', name: 'HYDRAULIC BEAM',        steps: ['J', 'SU', 'L'],      labels: ['J', 'S+U', 'L'], needEnergy: true },
    { id: 'titan_a1', tier: 'ADVANCED',     name: 'OVERDRIVE DESTRUCTION', steps: ['SU', 'J', 'K', 'U'], labels: ['S+U', 'J', 'K', 'U'] },
    { id: 'titan_a2', tier: 'ADVANCED',     name: 'TITAN PLASMA',          steps: ['SU', 'J', 'L'],      labels: ['S+U', 'J', 'L'], needEnergy: true },
    { id: 'titan_a3', tier: 'ADVANCED',     name: 'REACTOR CRUSHER',       steps: ['J', 'K'],            labels: ['T', 'J', 'K'], needMode: true },
    { id: 'titan_m1', tier: 'MASTER',       name: 'OMEGA ANNIHILATION',    steps: ['SU', 'J', 'K', 'U'], labels: ['T', 'S+U', 'J', 'K', 'U'], needMode: true },
  ],
};

export class TrialController {
  constructor(match, charId, trialIndex = 0, store = storage) {
    this.match = match;
    this.charId = charId;
    this.store = store;
    this.list = COMBO_TRIALS[charId] || COMBO_TRIALS.kaze;
    this.index = Math.max(0, Math.min(this.list.length - 1, trialIndex));
    this.stepIdx = 0;          // jumlah langkah serangan valid yang sudah mengenai beruntun
    this.clearTimer = 0;       // durasi banner TRIAL COMPLETE!
    this.comboDamage = 0;
    this.hitCount = 0;
    this.lastHitSeq = -1;      // cegah multi-hit Special (mis. 5 hit Volt) maju 5 langkah sekaligus
    this.onComplete = null;
  }

  get current() {
    return this.list[this.index];
  }

  isCompleted(trial = this.current) {
    return this.store.isTrialComplete(trial.id);
  }

  completedCount() {
    return this.list.filter((t) => this.store.isTrialComplete(t.id)).length;
  }

  selectTrial(idx) {
    this.index = ((idx % this.list.length) + this.list.length) % this.list.length;
    this.resetPosition();
  }

  nextTrial() { this.selectTrial(this.index + 1); }
  prevTrial() { this.selectTrial(this.index - 1); }

  resetPosition() {
    const [f1, f2] = this.match.fighters;
    f1.reset(204, 1);
    f2.reset(242, -1); // jarak siap kombo di tengah arena
    f1.energy = BALANCE.maxEnergy;
    f2.energy = 0;
    f1.modeMeter = this.current.needMode ? 100 : 0;
    this.match.world.projectiles.length = 0;
    this.match.world.hitstop = 0;
    this.match.superFreeze.active = false;
    this.match.superFreeze.frames = 0;
    this.match.superFreeze.fighter = null;
    this.match.vfx.clear();
    this.match.camera.reset();
    this.stepIdx = 0;
    this.comboDamage = 0;
    this.hitCount = 0;
    this.lastHitSeq = -1;
    this.clearTimer = 0;
  }

  /**
   * Dipanggil SAAT SERANGAN P1 BENAR-BENAR MENGENAI DUMMY (hit/launch).
   * Input meleset atau diblok TIDAK pernah memanggil ini.
   */
  onHit(attacker, defender, move, damage) {
    const [p1] = this.match.fighters;
    if (attacker !== p1 || !move) return;
    const trial = this.current;

    // Jika trial membutuhkan Mode aktif (mis. Phantom Stance / Overcharge / Flow / Reactor), wajib aktif!
    if (trial.needMode && !p1.modeActive) {
      this.stepIdx = 0;
      return;
    }

    const tok = TRIAL_MOVE_TOKEN[move.key];
    if (!tok) return;

    // Catat total combo damage & hit count
    if (defender.comboTaken <= 1) {
      this.comboDamage = damage || 0;
      this.hitCount = 1;
    } else {
      this.comboDamage += damage || 0;
      this.hitCount = defender.comboTaken;
    }

    // Jika multi-hit dalam 1 attackSeq (mis. Special 3-5 hit), cukup hitung 1x untuk langkah tersebut
    if (attacker.attackSeq === this.lastHitSeq) return;

    const expected = trial.steps[this.stepIdx];
    if (defender.comboTaken <= 1) {
      // Awal combo baru: harus cocok dengan langkah ke-0
      if (tok === trial.steps[0]) {
        this.stepIdx = 1;
        this.lastHitSeq = attacker.attackSeq;
      } else {
        this.stepIdx = 0;
      }
    } else if (tok === expected) {
      this.stepIdx++;
      this.lastHitSeq = attacker.attackSeq;
    } else if (tok === trial.steps[0]) {
      this.stepIdx = 1;
      this.lastHitSeq = attacker.attackSeq;
    } else {
      this.stepIdx = 0;
    }

    if (this.stepIdx >= trial.steps.length) {
      this.store.markTrialComplete(trial.id);
      this.clearTimer = 110;
      this.match.audio.play('trialClear');
      this.match.vfx.popup(p1.x, p1.y - 68, 'TRIAL COMPLETE!', '#39ff88', 70);
      if (this.onComplete) this.onComplete(trial);
    }
  }

  getDummyInput() {
    return EMPTY_INPUT;
  }

  postUpdate() {
    const [f1, f2] = this.match.fighters;
    if (this.clearTimer > 0) this.clearTimer--;

    // Reset progress langkah bila combo terputus (dummy sudah kembali idle)
    if (f2.comboTaken === 0 && f2.state === STATE.IDLE && this.clearTimer === 0) {
      this.stepIdx = 0;
      this.lastHitSeq = -1;
    }
    // Pulihkan HP, energi & mode meter secara otomatis saat idle agar latihan tanpa hambatan
    for (const f of [f1, f2]) {
      if (f.state === STATE.KO) { f.hp = f.maxHp; f.setState(STATE.IDLE); }
      if (f.hp < f.maxHp && f.state === STATE.IDLE && f.comboTaken === 0 && f.stateFrame > 32) {
        f.hp = Math.min(f.maxHp, f.hp + 8);
      }
    }
    if (this.current.needEnergy && f1.energy < BALANCE.maxEnergy && f1.state === STATE.IDLE) {
      f1.energy = BALANCE.maxEnergy;
    }
    if (this.current.needMode && !f1.modeActive && f1.modeMeter < 100) {
      f1.modeMeter = 100;
    }
    // Jaga agar dummy tidak terus mentok di dinding setelah combo
    if (f2.state === STATE.IDLE && f2.comboTaken === 0 && f2.stateFrame > 45 && (f2.x > 400 || f2.x < 80)) {
      f1.x = 204; f2.x = 242;
    }
  }
}

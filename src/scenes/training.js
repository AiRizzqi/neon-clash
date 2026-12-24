/* =====================================================================
 * NEON CLASH 3.0 — src/scenes/training.js
 * ---------------------------------------------------------------------
 * Pengendali TRAINING MODE 2.0 yang terhubung langsung ke Match combat
 * engine asli (tanpa menduplikasi aturan combat).
 *
 * Fitur lengkap:
 *   - Dummy Modes: Stand (auto-center), Block, Crouch Block, Random Block,
 *     Counter, Grab, AI Easy, AI Normal, AI Hard
 *   - Input History (10 input terakhir P1)
 *   - Combo Damage, Combo Scaling %, Frame Data, Defense Break Timer, Mode Meter
 *   - Infinite HP, Infinite Energy, Infinite Mode Meter, Mode ON/OFF
 *   - Reset Position, Frame Step (maju tepat 1 frame), Slow Motion (1x / 0.5x / 0.25x)
 *   - Finisher Preview, Camera Effects ON/OFF, VFX Intensity
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';
import { STAGE, STATE, EMPTY_INPUT } from '../engine/fighter.js';
import { AIController } from '../engine/ai.js';

export const DUMMY_MODES = [
  { id: 'stand',        label: 'STAND' },
  { id: 'block',        label: 'BLOCK' },
  { id: 'crouch_block', label: 'CR.BLK' },
  { id: 'random_block', label: 'RND BLK' },
  { id: 'counter',      label: 'COUNTER' },
  { id: 'grab',         label: 'GRAB' },
  { id: 'ai_easy',      label: 'AI EASY' },
  { id: 'ai_normal',    label: 'AI NORM' },
  { id: 'ai_hard',      label: 'AI HARD' },
];

const MAX_HISTORY = 10;

export class TrainingController {
  constructor(match) {
    this.match = match;
    this.opts = {
      dummyMode: 'stand',
      infHp: true,
      infEnergy: true,
      infMeter: false,
      modeEnabled: true,
      camEffects: true,
      vfxIntensity: 'normal',
      slowScale: 1,            // 1 | 0.5 | 0.25
      frameStepPaused: false,
    };
    this.stepAllowance = 0;    // jumlah frame yang diizinkan maju saat Frame Step
    this.dummyIdleFrames = 0;
    this.dummyReturning = false;
    this.dummyRandomBlock = false;
    this.lastAttSeq = -1;
    this.dummyCounterReady = false;
    this.dummyGrabCd = 30;
    this.dummyAi = null;
    this.dummyAiLevel = null;

    this.inputHistory = [];    // daftar string token input P1 terbaru di atas
    this.prevDir = '';
    this.dmgStats = { lastHit: 0, comboTotal: 0, normalHit: 0, modeHit: 0, scalingPct: 100 };
  }

  reset() {
    this.dummyIdleFrames = 0;
    this.dummyReturning = false;
    this.dummyCounterReady = false;
    this.dummyGrabCd = 30;
    this.lastAttSeq = -1;
    this.inputHistory.length = 0;
    this.dmgStats = { lastHit: 0, comboTotal: 0, normalHit: 0, modeHit: 0, scalingPct: 100 };
    this.stepAllowance = 0;
    this.opts.frameStepPaused = false;
    if (this.dummyAi) this.dummyAi.reset();
  }

  /** Mengembalikan skala kecepatan waktu Training (Slow Motion / Frame Step). */
  getTimeScale() {
    if (this.opts.frameStepPaused && this.stepAllowance <= 0) return 0;
    return this.opts.slowScale;
  }

  /** Memajukan pertarungan tepat 1 frame logika (Frame Step). */
  stepOneFrame() {
    this.opts.frameStepPaused = true;
    this.stepAllowance++;
  }

  resumeFromFrameStep() {
    this.opts.frameStepPaused = false;
    this.stepAllowance = 0;
  }

  cycleSlowMo() {
    const order = [1, 0.5, 0.25];
    const next = order[(order.indexOf(this.opts.slowScale) + 1) % order.length];
    this.opts.slowScale = next;
    return next;
  }

  cycleDummyMode() {
    const idx = DUMMY_MODES.findIndex((d) => d.id === this.opts.dummyMode);
    const next = DUMMY_MODES[(idx + 1) % DUMMY_MODES.length];
    this.setDummyMode(next.id);
    return next;
  }

  setDummyMode(id) {
    this.opts.dummyMode = id;
    this.dummyCounterReady = false;
    this.dummyGrabCd = 30;
    if (id.startsWith('ai_')) {
      const lv = id.slice(3);
      if (this.dummyAiLevel !== lv || !this.dummyAi) {
        this.dummyAiLevel = lv;
        this.dummyAi = new AIController(this.match.fighters[1], this.match.fighters[0], lv);
      }
      this.dummyAi.reset();
    } else {
      this.dummyAi = null;
      this.dummyAiLevel = null;
    }
  }

  /** Mengembalikan kedua karakter ke posisi tengah awal secara instan. */
  resetPositions() {
    const [f1, f2] = this.match.fighters;
    f1.reset(150, 1);
    f2.reset(330, -1);
    if (this.opts.infEnergy) { f1.energy = BALANCE.maxEnergy; f2.energy = BALANCE.maxEnergy; }
    if (this.opts.infMeter) f1.modeMeter = 100;
    this.match.world.projectiles.length = 0;
    this.match.world.hitstop = 0;
    this.match.vfx.clear();
    this.match.camera.reset();
    this.match.finisher.reset();
    this.match.world.finisherActive = false;
    this.dummyIdleFrames = 0;
    this.dummyReturning = false;
    this.dmgStats = { lastHit: 0, comboTotal: 0, normalHit: 0, modeHit: 0, scalingPct: 100 };
  }

  /** Mencatat riwayat input P1 yang baru ditekan (maks 10 baris). */
  recordInput(in1, p1) {
    const dir = (in1.down ? 'v' : '') + (in1.left ? '<' : (in1.right ? '>' : ''));
    const btns = [];
    if (in1.jump) btns.push('W');
    if (in1.dash) btns.push('SHF');
    if (in1.punch) btns.push('J');
    if (in1.kick) btns.push('K');
    if (in1.style) btns.push('U');
    if (in1.unblock) btns.push('I');
    if (in1.grab) btns.push('O');
    if (in1.special) btns.push('L');
    if (in1.mode) btns.push('T');

    if (btns.length > 0) {
      const label = (dir ? dir + '+' : '') + btns.join('+');
      this.inputHistory.unshift(label);
      if (this.inputHistory.length > MAX_HISTORY) this.inputHistory.length = MAX_HISTORY;
      this.prevDir = dir;
    } else if (dir && dir !== this.prevDir) {
      this.inputHistory.unshift(dir);
      if (this.inputHistory.length > MAX_HISTORY) this.inputHistory.length = MAX_HISTORY;
      this.prevDir = dir;
    } else if (!dir) {
      this.prevDir = '';
    }
  }

  /** Mencatat damage hit P1 + rasio combo scaling aktif. */
  recordHit(attacker, defender, damage) {
    if (attacker !== this.match.fighters[0] || !damage) return;
    const hits = Math.max(1, defender.comboTaken);
    const scale = Math.max(BALANCE.comboMinScale, 1 - (hits - 1) * BALANCE.comboDamageDecay);
    this.dmgStats.lastHit = damage;
    this.dmgStats.comboTotal = hits <= 1 ? damage : this.dmgStats.comboTotal + damage;
    this.dmgStats.scalingPct = Math.round(scale * 100);
    if (attacker.modeActive) this.dmgStats.modeHit = damage;
    else this.dmgStats.normalHit = damage;
  }

  /** Menghasilkan input dummy sesuai mode Training yang dipilih. */
  getDummyInput(p1, dummy, world) {
    const mode = this.opts.dummyMode;
    if (mode.startsWith('ai_') && this.dummyAi) {
      return this.dummyAi.update(world);
    }

    const dx = p1.x - dummy.x;
    const toward = dx >= 0 ? 1 : -1;
    const backKey = toward > 0 ? 'left' : 'right';
    const fwdKey = toward > 0 ? 'right' : 'left';
    const threatened = p1.isAttacking() || world.projectiles.length > 0;

    if (mode === 'block') {
      return threatened ? { ...EMPTY_INPUT, [backKey]: true } : EMPTY_INPUT;
    }

    if (mode === 'crouch_block') {
      return { ...EMPTY_INPUT, down: true, [backKey]: threatened };
    }

    if (mode === 'random_block') {
      if (p1.isAttacking() && p1.attackSeq !== this.lastAttSeq) {
        this.lastAttSeq = p1.attackSeq;
        this.dummyRandomBlock = Math.random() < 0.5;
      }
      if (!threatened) return EMPTY_INPUT;
      return this.dummyRandomBlock ? { ...EMPTY_INPUT, [backKey]: true } : EMPTY_INPUT;
    }

    if (mode === 'counter') {
      if (dummy.state === STATE.BLOCKSTUN || dummy.state === STATE.HITSTUN) {
        this.dummyCounterReady = true;
      }
      if (this.dummyCounterReady && (dummy.state === STATE.IDLE || dummy.state === STATE.BLOCK)) {
        this.dummyCounterReady = false;
        return { ...EMPTY_INPUT, punch: true };
      }
      return threatened ? { ...EMPTY_INPUT, [backKey]: true } : EMPTY_INPUT;
    }

    if (mode === 'grab') {
      if (this.dummyGrabCd > 0) this.dummyGrabCd--;
      const dist = Math.abs(dx);
      if (dist > 34) return { ...EMPTY_INPUT, [fwdKey]: true };
      if (this.dummyGrabCd <= 0 && (dummy.state === STATE.IDLE || dummy.state === STATE.WALK)) {
        this.dummyGrabCd = 75;
        return { ...EMPTY_INPUT, grab: true };
      }
      return EMPTY_INPUT;
    }

    // Mode 'stand': setelah kombo selesai, dummy berjalan kembali ke tengah lalu diam
    const centerX = STAGE.width / 2;
    const free = (dummy.state === STATE.IDLE || dummy.state === STATE.WALK) && dummy.comboTaken === 0;
    if (!free) {
      this.dummyIdleFrames = 0;
      this.dummyReturning = false;
      return EMPTY_INPUT;
    }
    this.dummyIdleFrames++;

    const distCenter = centerX - dummy.x;
    if (!this.dummyReturning && this.dummyIdleFrames > 40 && Math.abs(distCenter) > 32) {
      this.dummyReturning = true;
    }
    if (this.dummyReturning && Math.abs(distCenter) <= 10) {
      this.dummyReturning = false;
    }
    if (!this.dummyReturning || threatened) return EMPTY_INPUT;
    return distCenter < 0 ? { ...EMPTY_INPUT, left: true } : { ...EMPTY_INPUT, right: true };
  }

  /** Menerapkan aturan pemulihan & opsi Training 2.0 setiap frame logika. */
  postUpdate() {
    const m = this.match;
    const [f1, f2] = m.fighters;
    m.camera.enabled = this.opts.camEffects;
    m.vfx.intensity = this.opts.vfxIntensity;

    // Jika combo selesai, reset scaling tampilan ke 100%
    if (f2.comboTaken === 0 && f2.state === STATE.IDLE) {
      this.dmgStats.scalingPct = 100;
    }

    for (const f of m.fighters) {
      f.modeDisabled = !this.opts.modeEnabled;
      if (!this.opts.modeEnabled && f.modeActive) {
        f.modeActive = false;
        f.modeTimer = 0;
      }
      if (f.state === STATE.KO) {
        f.hp = f.maxHp;
        f.setState(STATE.IDLE);
      }
      const resting = f.state === STATE.IDLE || (f === f2 && f.state === STATE.WALK);
      const calm = f === f2 ? this.dummyIdleFrames > 40 : f.stateFrame > 40;
      if (this.opts.infHp && f.hp < f.maxHp && resting && f.comboTaken === 0 && calm) {
        f.hp = Math.min(f.maxHp, f.hp + 5);
      }
      if (this.opts.infEnergy && f.energy < BALANCE.maxEnergy && resting) {
        f.energy = Math.min(BALANCE.maxEnergy, f.energy + 2);
      }
    }
    if (this.opts.infMeter && !f1.modeActive) {
      f1.modeMeter = 100;
    }
  }
}

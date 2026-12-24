/* =====================================================================
 * NEON CLASH — src/engine/ai.js
 * ---------------------------------------------------------------------
 * Pengendali lawan komputer. AI menghasilkan objek input yang SAMA
 * persis dengan input pemain (left/right/down/jump/dash/punch/kick/
 * style/unblock/special) sehingga tunduk pada aturan & frame data yang sama.
 *
 * Cara kerja:
 *   - "Berpikir" tiap `think` frame -> memilih rencana (plan):
 *       approach | retreat | attack | idle | jump-in
 *   - Hit-confirm & kombo: saat serangan AI mengenai lawan (HITSTUN /
 *     GUARD_BREAK), AI langsung menyambung serangan lanjutan atau
 *     melakukan cancel ke Jurus Spesial bila energi penuh.
 *   - Reaksi bertahan: setiap serangan BARU lawan dievaluasi ulang
 *     setelah `reaction` frame -> tangkis berdiri, tangkis jongkok
 *     (lawan sapuan bawah), lompat, dash mundur, atau menyela charge
 *     Unblockable.
 *   - Tekanan tangkis (blockPressure): makin lama pemain menahan tangkis,
 *     makin besar nilainya. Bila melewati ambang, AI langsung melancarkan
 *     Unblockable untuk menghancurkan tangkisan (Guard Break).
 *
 * Mengatur tingkat kesulitan: ubah angka di objek DIFFICULTY di bawah.
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';
import { STAGE, STATE } from './fighter.js';

export const DIFFICULTY = {
  easy: {
    label: 'MUDAH',
    think: 26,           // santai mengambil keputusan
    reaction: 18,        // reaksi lambat (~300 ms), jarang sempat menangkis serangan cepat
    block: 0.18,         // jarang menangkis
    lowRead: 0.25,       // peluang memilih posisi tangkis benar (jongkok vs bawah, berdiri vs udara)
    guardIdle: 0.04,     // jarang berjaga proaktif
    aggro: 0.38,         // peluang menyerang saat jarak pas
    gap: 0.36,           // sering memberi celah untuk belajar kombo
    dash: 0.08,          // jarang memakai dash
    special: 0.30,       // sesekali memakai jurus spesial saat energi penuh
    jump: 0.03,
    crouchMix: 0.16,     // seberapa sering memilih serangan jongkok
    airAttack: 0.02,     // peluang melompat sambil menyerang (jump-in)
    punish: false,       // tidak menghukum serangan meleset secara otomatis
    punishChance: 0,
    antiProj: 0.12,      // peluang menghindari proyektil
    unblockUse: 0.08,    // jarang memakai Unblockable
    pressureLimit: 130,  // ambang "terlalu lama menangkis" (frame tertimbang)
    antiUnblock: 0.12,   // peluang menghindar/menyela saat pemain men-charge Unblockable
    comboChance: 0.10,   // peluang menyambung kombo saat lawan HITSTUN (1x cek per hitstun)
    specialCancel: 0.10, // peluang hit-confirm cancel ke Jurus Spesial (1x cek per serangan)
    throwBreak: 0.12,    // peluang mematahkan grab (Throw Break)
    grabUse: 0.08,       // peluang memakai grab saat jarak sangat dekat
    techRoll: 0.10,      // jarang melakukan Tech Roll saat bangkit dari knockdown
    parry: 0.05,         // jarang melakukan Perfect Parry
    modeUse: 0.14,       // jarang mengaktifkan Mode karakter
    reversalUse: 0.12,   // jarang memakai Unique Defense Reversal
  },
  normal: {
    label: 'SEDANG',
    think: 14,           // tempo seimbang & responsif tanpa terasa curang
    reaction: 9,         // bisa menangkis serangan berat/tendangan, tapi jab cepat tetap tembus
    block: 0.42,         // menangkis berkala + berjaga proaktif saat rapat
    lowRead: 0.48,
    guardIdle: 0.10,
    aggro: 0.54,
    gap: 0.16,           // jeda alami agar pemain tetap punya ruang membalas
    dash: 0.24,
    special: 0.62,
    jump: 0.04,
    crouchMix: 0.28,
    airAttack: 0.06,
    punish: true,
    punishChance: 0.30,  // sesekali menghukum serangan berat yang meleset
    antiProj: 0.36,
    unblockUse: 0.48,
    pressureLimit: 85,
    antiUnblock: 0.42,
    comboChance: 0.30,
    specialCancel: 0.32,
    throwBreak: 0.26,
    grabUse: 0.22,
    techRoll: 0.34,      // sesekali melakukan Tech Roll, terutama saat terpojok
    parry: 0.16,         // sesekali melakukan Perfect Parry
    modeUse: 0.48,       // mengaktifkan Mode ketika situasi cocok
    reversalUse: 0.42,   // memanfaatkan Unique Defense Reversal secara berkala
  },
  hard: {
    label: 'SUSAH',
    think: 11,           // sigap menjaga jarak & memanfaatkan celah, tidak seperti robot
    reaction: 7,         // cepat menangkis tendangan/khas, namun jab cepat & grab tetap efektif
    block: 0.54,         // tangkis responsif tapi tidak kebal (dulu 92%)
    lowRead: 0.60,
    guardIdle: 0.11,
    aggro: 0.60,
    gap: 0.11,           // tetap ada celah singkat yang bisa dihukum pemain
    dash: 0.36,
    special: 0.80,
    jump: 0.05,
    crouchMix: 0.34,
    airAttack: 0.08,
    punish: true,
    punishChance: 0.44,  // menghukum whiff secara terukur, bukan 100% instan
    antiProj: 0.55,
    unblockUse: 0.65,
    pressureLimit: 66,
    antiUnblock: 0.58,
    comboChance: 0.40,
    specialCancel: 0.46,
    throwBreak: 0.40,
    grabUse: 0.32,
    techRoll: 0.65,      // lebih sering Tech Roll, tetapi tidak selalu memilih arah sempurna
    parry: 0.34,         // lebih sering Perfect Parry, tetap lewat reaction delay & bisa gagal
    modeUse: 0.78,       // mengaktifkan Mode secara strategis & menggabungkannya dengan tekanan
    reversalUse: 0.72,   // sigap memanfaatkan peluang Unique Defense Reversal
  },
  // AI khusus Final Boss Arcade & Survival Streak tinggi (ADIL: tanpa bonus damage, tetap punya reaction delay)
  boss: {
    label: 'BOSS',
    think: 9,
    reaction: 6,
    block: 0.58,
    lowRead: 0.66,
    guardIdle: 0.12,
    aggro: 0.64,
    gap: 0.08,
    dash: 0.42,
    special: 0.86,
    jump: 0.06,
    crouchMix: 0.38,
    airAttack: 0.10,
    punish: true,
    punishChance: 0.52,
    antiProj: 0.62,
    unblockUse: 0.72,
    pressureLimit: 58,
    antiUnblock: 0.64,
    comboChance: 0.48,
    specialCancel: 0.54,
    throwBreak: 0.46,
    grabUse: 0.36,
    techRoll: 0.72,
    parry: 0.38,
    modeUse: 0.85,
    reversalUse: 0.78,
  },
};

let activeRng = null;
const rngNext = () => (activeRng ? activeRng.next() : Math['random']());
const rand = (a = 0, b = 1) => a + rngNext() * (b - a);

/** Tombol yang perlu ditekan untuk tiap jurus (+ apakah S ditahan). */
const MOVE_BUTTON = {
  sPunch: { btn: 'punch' }, sKick: { btn: 'kick' },
  cPunch: { btn: 'punch', down: true }, cKick: { btn: 'kick', down: true },
  style: { btn: 'style' }, launcher: { btn: 'style', down: true },
  special: { btn: 'special' }, unblock: { btn: 'unblock' },
  grab: { btn: 'grab' },
};

export class AIController {
  /**
   * @param me      Fighter yang dikendalikan AI
   * @param enemy   Fighter lawan (pemain)
   * @param level   'easy' | 'normal' | 'hard' | 'boss'
   * @param rng     opsional SeededRNG agar replay 100% deterministik
   */
  constructor(me, enemy, level, rng = null) {
    this.me = me;
    this.en = enemy;
    this.cfg = DIFFICULTY[level] || DIFFICULTY.normal;
    this.rng = rng;
    this.reset();
  }

  rnd() {
    return this.rng ? this.rng.next() : rngNext();
  }

  randRange(a = 0, b = 1) {
    return a + this.rnd() * (b - a);
  }

  reset() {
    this.timer = 6;
    this.plan = 'idle';
    this.planFrames = 0;
    this.pending = null;       // { btn, down, hold }
    this.airPlan = false;      // sedang melompat untuk menyerang dari udara

    this.threatActive = false;
    this.lastThreatMove = null;
    this.lastThreatAtkFrame = -1;
    this.reactTimer = 0;
    this.decision = null;      // 'block' | 'ignore' | 'jump' | 'dashback' | 'interrupt'
    this.blockLow = false;
    this.guardFrames = 0;
    this.lastThreatFrame = -99;
    this.frame = 0;
    this.blockPressure = 0;    // seberapa sering/lama pemain menangkis
    this.throwBreakDelay = -1; // hitung mundur reaksi Throw Break
    this.throwBreakTry = false;
    this.comboCd = 0;          // jeda agar comboChance tidak di-roll 60x/detik
    this.punishCd = 0;         // jeda agar whiff punish tidak di-roll 60x/detik
    this.specialCancelChecked = false; // cek hit-confirm cancel cukup 1x per serangan
    this.techRollDecided = false;      // 1x keputusan Tech Roll per knockdown
    this.parryJitter = 0;              // variasi timing parry AI agar tidak selalu tepat sempurna
    this.modeCheckCd = 0;              // cooldown cek aktivasi Mode agar AI tidak spam
    this.reversalChecked = false;      // 1x cek Unique Defense Reversal per jendela
  }

  /** Menghasilkan input untuk 1 frame logika (deterministik saat memakai SeededRNG). */
  update(world) {
    const prevRng = activeRng;
    activeRng = this.rng;
    try {
      return this._updateImpl(world);
    } finally {
      activeRng = prevRng;
    }
  }

  _updateImpl(world) {
    const me = this.me, en = this.en, cfg = this.cfg;
    this.frame++;
    const inp = { left: false, right: false, down: false, jump: false, dash: false, punch: false, kick: false, style: false, unblock: false, grab: false, special: false, mode: false, burst: false };
    const dx = en.x - me.x;
    const dist = Math.abs(dx);
    const toward = dx >= 0 ? 1 : -1;
    const hold = (worldDir) => { if (worldDir < 0) inp.left = true; else if (worldDir > 0) inp.right = true; };
    const holdBack = () => hold(-toward);
    const free = me.state === STATE.IDLE || me.state === STATE.WALK || me.state === STATE.CROUCH || me.state === STATE.BLOCK;
    const mv = me.data.moves;
    const reachOf = (m) => m.attackRange + en.data.body.width / 2 - 3;
    const energyFull = me.energy >= BALANCE.maxEnergy;

    /* ---------- 0a. Reaksi Throw Break saat tertangkap Grab ---------- */
    if (me.state === STATE.THROW_BREAK_WINDOW) {
      if (this.throwBreakDelay < 0) {
        this.throwBreakTry = rngNext() < cfg.throwBreak;
        this.throwBreakDelay = cfg.reaction <= 1 ? Math.floor(rand(3, 7)) : Math.floor(rand(4, 10));
      }
      if (this.throwBreakTry) {
        if (this.throwBreakDelay <= 0) {
          inp.punch = true; // 1 input J segar untuk Throw Break
          this.throwBreakTry = false;
        } else {
          this.throwBreakDelay--;
        }
      }
      return inp;
    } else {
      this.throwBreakDelay = -1;
      this.throwBreakTry = false;
    }

    /* ---------- 0a2. Keputusan Tech Roll saat pemulihan KNOCKDOWN ---------- */
    if (me.state === STATE.KNOCKDOWN && me.onGround && !me.techRollUsed) {
      if (!this.techRollDecided) {
        this.techRollDecided = true;
        const nearLeft = me.x < STAGE.wallLeft + 70;
        const nearRight = me.x > STAGE.wallRight - 70;
        const cornered = nearLeft || nearRight;
        // Saat terpojok di sudut, peluang Tech Roll meningkat agar bisa keluar dari tekanan
        const chance = cornered ? Math.min(0.86, cfg.techRoll * 1.45) : cfg.techRoll;
        if (rngNext() < chance) {
          // Arah ideal: keluar dari sudut (melewati lawan) atau acak di tengah arena
          let rollDir = nearLeft ? 1 : (nearRight ? -1 : (rngNext() < 0.6 ? toward : -toward));
          // Pada level Susah (dan lainnya), sesekali memilih arah kurang sempurna agar tetap manusiawi
          if (rngNext() < 0.25) rollDir = -rollDir;
          hold(rollDir);
          inp.dash = true;
          return inp;
        }
      }
      return inp;
    } else if (me.state !== STATE.KNOCKDOWN) {
      this.techRollDecided = false;
    }

    /* ---------- 0a3. Burst Escape & Push Block defensif AI (terukur & adil) ---------- */
    if ((me.state === STATE.HITSTUN || me.state === STATE.AIR_JUGGLE || me.state === STATE.WALL_SPLAT) &&
        me.comboTaken >= 3 && me.energy >= BALANCE.burstCost && me.burstCd <= 0) {
      if (this.rnd() < (cfg.aggro >= 0.6 ? 0.08 : 0.02)) {
        inp.burst = true;
        return inp;
      }
    }
    if (me.state === STATE.BLOCKSTUN && me.energy >= BALANCE.pushBlockCost && me.pushBlockCd <= 0 && dist < 56) {
      if (this.rnd() < (cfg.block * 0.06)) {
        inp.dash = true;
        return inp;
      }
    }

    /* ---------- 0b. Kaze Phantom Feint (tipuan batal Unblockable di level Susah) ---------- */
    if (me.id === 'kaze' && me.isAttacking() && me.moveKey === 'unblock' && me.phase() === 'startup' && me.atkFrame === 6) {
      if (cfg.aggro >= 0.6 && (en.state === STATE.DASH || !en.onGround || (en.isAttacking() && dist < 54)) && rngNext() < 0.25) {
        inp.dash = true;
        return inp;
      }
    }

    /* ---------- 0c. Mengukur tekanan tangkis pemain ---------- */
    if (en.state === STATE.BLOCKSTUN) this.blockPressure += 2.0;
    else if (en.state === STATE.BLOCK || (en.holdBack && en.onGround && dist < 120)) this.blockPressure += 1.0;
    else this.blockPressure *= 0.98;

    /* ---------- 0d. Hit-confirm cancel langsung ke Jurus Spesial (1x roll per serangan) ---------- */
    if (me.isAttacking() && me.moveKey !== 'special' && me.moveKey !== 'grab' && me.onGround && me.hitConnected && energyFull) {
      if (!this.specialCancelChecked) {
        this.specialCancelChecked = true;
        if (dist <= me.data.ai.specialMax && rngNext() < cfg.specialCancel) {
          inp.special = true;
          return inp;
        }
      }
    } else {
      this.specialCancelChecked = false;
    }

    /* ---------- 0e. Unique Defense Reversal (manual input setelah Parry/Dodge/Armor) ---------- */
    if (me.reversalWindow > 0) {
      if (free && !this.reversalChecked) {
        this.reversalChecked = true;
        const revMove = me.modeCfg?.reversalMove;
        if (revMove && dist <= reachOf(revMove) + 12 && rngNext() < cfg.reversalUse) {
          if (me.id === 'sora') inp.kick = true;
          else if (me.id === 'titan') inp.style = true;
          else inp.punch = true;
          return inp;
        }
      }
    } else {
      this.reversalChecked = false;
    }

    /* ---------- 0f. Aktivasi Character Mode (tombol T) secara terukur & anti-spam ---------- */
    if (this.modeCheckCd > 0) this.modeCheckCd--;
    if (free && !me.modeActive && !me.modeDisabled && me.modeMeter >= 100 && this.modeCheckCd <= 0) {
      this.modeCheckCd = 45;
      const safeToActivate = !en.isAttacking() && (dist > 34 || en.state === STATE.KNOCKDOWN || en.state === STATE.HITSTUN);
      const strategic = cfg.modeUse >= 0.7 ? (safeToActivate && dist < 195) : (cfg.modeUse >= 0.4 ? (safeToActivate && dist < 210) : true);
      if (strategic && rngNext() < cfg.modeUse) {
        inp.mode = true;
        return inp;
      }
    }

    /* ---------- 0g. Sora Flow State: Air Dash tambahan (1x per lompatan) & Kick Air-Cancel ---------- */
    if (me.id === 'sora' && me.modeActive) {
      if (me.state === STATE.JUMP && !me.airDashUsed && dist > 48 && dist < 120 && rngNext() < cfg.dash * 0.2) {
        hold(toward);
        inp.dash = true;
        return inp;
      }
      if (me.isAttacking() && me.hitConnected && (me.moveKey === 'sKick' || me.moveKey === 'style') && me.onGround && rngNext() < cfg.comboChance * 0.35) {
        this.airPlan = true;
        inp.jump = true;
        hold(toward);
        return inp;
      }
    }

    /* ---------- 1. Serangan udara saat sedang jump-in / mengejar AIR_JUGGLE ---------- */
    if (this.airPlan) {
      if (me.onGround && me.state !== STATE.JUMP) this.airPlan = false;
      else if (me.state === STATE.JUMP && (me.vy > -1.2 || (en.state === STATE.AIR_JUGGLE && Math.abs(me.y - en.y) < 36))) {
        const k = mv.aKick, p = mv.aPunch;
        if (dist < k.attackRange + en.data.body.width / 2 + 6) {
          inp[dist < p.attackRange + 4 ? 'punch' : 'kick'] = true;
          this.airPlan = false;
          return inp;
        }
      }
    }

    /* ---------- 2. REAKSI BERTAHAN (evaluasi ulang tiap serangan baru) ---------- */
    const threat = this.detectThreat(world, dist);
    if (threat) {
      this.lastThreatFrame = this.frame;
      // Deteksi apakah ini serangan BARU (move berganti atau atkFrame di-reset)
      const isNewAttack = threat.type !== 'proj' && (
        en.moveKey !== this.lastThreatMove || en.atkFrame < this.lastThreatAtkFrame
      );
      if (!this.threatActive || isNewAttack) {
        this.threatActive = true;
        this.lastThreatMove = threat.type === 'proj' ? 'proj' : en.moveKey;
        this.lastThreatAtkFrame = threat.type === 'proj' ? -1 : en.atkFrame;
        // Pada level Susah (reaction <= 1), reaksi instan 1 frame tanpa tambahan delay acak
        this.reactTimer = cfg.reaction <= 1 ? cfg.reaction : cfg.reaction + Math.floor(rand(0, cfg.reaction * 0.4));
        this.decision = null;
      } else if (threat.type !== 'proj') {
        this.lastThreatAtkFrame = en.atkFrame;
      }
      if (this.reactTimer > 0) this.reactTimer--;
      else if (!this.decision) this.decision = this.decide(threat, dist);
    } else if (this.threatActive && this.frame - this.lastThreatFrame > 5) {
      this.threatActive = false;
      this.lastThreatMove = null;
      this.lastThreatAtkFrame = -1;
      this.decision = null;
    }
    if (this.guardFrames > 0) this.guardFrames--;

    if (this.threatActive && this.decision) {
      switch (this.decision) {
        case 'parry': {
          // AI menunggu hingga serangan lawan hampir aktif (dengan sedikit jitter agar bisa gagal)
          // lalu baru menekan arah mundur (edge-trigger murni, tidak membaca input pemain)
          let readyToParry = false;
          if (threat?.type === 'proj') {
            readyToParry = (threat.dist ?? 99) < 28 + this.parryJitter * 5;
          } else if (en.isAttacking() && en.move) {
            const left = en.move.startupFrames - en.atkFrame;
            readyToParry = left <= 2 + this.parryJitter;
          }
          if (readyToParry) {
            holdBack();
            inp.down = this.blockLow;
          }
          return inp;
        }
        case 'block':
          holdBack();                       // tangkis: tahan arah menjauhi lawan
          inp.down = this.blockLow;         // jongkok bila membaca serangan bawah
          return inp;
        case 'interrupt':                   // sela charge Unblockable dengan pukulan tercepat
          if (free) { inp.punch = true; this.decision = 'ignore'; return inp; }
          break;
        case 'jump':
          if (free) { inp.jump = true; hold(threat?.type === 'proj' ? toward : -toward); this.decision = 'ignore'; return inp; }
          break;
        case 'dashback':
          if (free && me.dashCd <= 0) { holdBack(); inp.dash = true; this.decision = 'ignore'; return inp; }
          if (free) { inp.jump = true; hold(-toward); this.decision = 'ignore'; return inp; }
          break;
        default: break;
      }
    }
    if (this.guardFrames > 0) { holdBack(); return inp; }

    /* ---------- 3. HUKUMAN GUARD BREAK, PERFECT PARRY & KOMBO LANJUTAN ---------- */
    if (this.comboCd > 0) this.comboCd--;
    if (this.punishCd > 0) this.punishCd--;
    // Setelah AI berhasil Perfect Parry, segera siap memanfaatkan celah counterattack
    if (me.parryFlash > 8) this.punishCd = 0;

    if (free && en.state === STATE.GUARD_BREAK && this.comboCd <= 0) {
      // Pemain pecah tangkisan -> hukum sesuai tingkat kesulitan
      this.comboCd = 16;
      if (rngNext() < Math.max(0.35, cfg.comboChance + 0.25)) {
        if (energyFull && dist <= me.data.ai.specialMax && rngNext() < cfg.special) { inp.special = true; return inp; }
        if (dist <= reachOf(mv.style)) { inp.style = true; return inp; }
        if (dist <= reachOf(mv.sKick)) { inp.kick = true; return inp; }
        if (me.dashCd <= 0 && dist > 35 && rngNext() < cfg.dash) { hold(toward); inp.dash = true; return inp; }
        hold(toward);
        return inp;
      }
    }

    if (free && en.state === STATE.AIR_JUGGLE && this.comboCd <= 0) {
      // Lawan sedang melayang (AIR_JUGGLE) -> sambung air combo bila jarak & tinggi pas
      this.comboCd = 14;
      if (rngNext() < cfg.comboChance + 0.15) {
        const heightAbove = en.y < 185;
        if (energyFull && dist <= me.data.ai.specialMax && rngNext() < cfg.specialCancel) { inp.special = true; return inp; }
        if (heightAbove && dist < 85 && rngNext() < 0.65) {
          // Lompat mengejar korban di udara untuk Air Punch / Air Kick
          this.airPlan = true;
          inp.jump = true;
          hold(toward);
          return inp;
        }
        if (dist <= reachOf(mv.style)) { inp.style = true; return inp; }
        if (dist <= reachOf(mv.sKick)) { inp.kick = true; return inp; }
        if (dist <= reachOf(mv.sPunch)) { inp.punch = true; return inp; }
        hold(toward);
        return inp;
      }
    }

    if (free && en.state === STATE.HITSTUN && en.stun >= 4 && this.comboCd <= 0) {
      // Roll kombo dibatasi cooldown agar peluang comboChance akurat (tidak di-roll 60x/detik)
      this.comboCd = 14;
      if (rngNext() < cfg.comboChance) {
        if (energyFull && dist <= me.data.ai.specialMax && rngNext() < cfg.specialCancel) { inp.special = true; return inp; }
        if (dist <= reachOf(mv.style) && en.stun >= mv.style.startupFrames - 1) { inp.style = true; return inp; }
        if (dist <= reachOf(mv.cKick) && en.stun >= mv.cKick.startupFrames && rngNext() < cfg.crouchMix) { inp.down = true; inp.kick = true; return inp; }
        if (dist <= reachOf(mv.sKick) && en.stun >= mv.sKick.startupFrames) { inp.kick = true; return inp; }
        if (dist <= reachOf(mv.sPunch)) { inp.punch = true; return inp; }
        if (me.dashCd <= 0 && dist < 95 && rngNext() < cfg.dash) { hold(toward); inp.dash = true; return inp; }
      }
    }

    /* ---------- 3b. MENGHUKUM SERANGAN MELESET (whiff punish) ---------- */
    if (cfg.punish && this.punishCd <= 0 && free && en.isAttacking() && en.phase() === 'recovery' && !en.hitConnected) {
      this.punishCd = 20;
      if (rngNext() < (cfg.punishChance ?? 0.5)) {
        const recLeft = en.framesLeft();
        if (energyFull && dist >= me.data.ai.specialMin && dist <= me.data.ai.specialMax && recLeft >= mv.special.startupFrames - 2 && rngNext() < cfg.special) {
          inp.special = true;
          return inp;
        }
        if (dist <= reachOf(mv.style) && recLeft >= mv.style.startupFrames - 2) { inp.style = true; return inp; }
        if (dist <= reachOf(mv.sKick) && recLeft >= mv.sKick.startupFrames - 1) { inp.kick = true; return inp; }
        if (dist <= reachOf(mv.sPunch)) { inp.punch = true; return inp; }
        if (me.dashCd <= 0 && dist < 130 && recLeft >= 10 && rngNext() < cfg.dash) { hold(toward); inp.dash = true; return inp; }
      }
    }

    /* ---------- 4. BERPIKIR: memilih rencana baru ---------- */
    if (--this.timer <= 0 || (this.plan === 'attack' && this.planFrames <= 0)) {
      this.timer = Math.max(2, Math.round(cfg.think * rand(0.75, 1.25)));
      this.choosePlan(dist, toward);
    }

    /* ---------- 5. EKSEKUSI RENCANA ---------- */
    this.planFrames--;
    if (this.plan === 'approach') hold(toward);
    else if (this.plan === 'retreat') hold(-toward);

    if (this.pending) {
      if (free) {
        const p = this.pending;
        inp[p.btn] = true;
        if (p.down) { inp.down = true; inp.left = inp.right = false; }
        if (p.hold) { inp.left = inp.right = false; hold(p.hold); }
        if (p.btn === 'jump' && p.airPlan) this.airPlan = true;
      }
      this.pending = null;
    }
    return inp;
  }

  /** Apakah ada ancaman? Mengembalikan jenis ancamannya atau null. */
  detectThreat(world, dist) {
    const me = this.me, en = this.en;
    if (en.isAttacking()) {
      const ph = en.phase();
      const m = en.move;
      if (ph === 'startup' || ph === 'active') {
        if (m.unblockable) return ph === 'startup' && dist < m.attackRange + 54 ? { type: 'unblock', move: m } : null;
        if (m.projectile) return ph === 'startup' ? { type: 'proj', move: m } : null;
        if (m.beam) return { type: 'beam', move: m };
        if (dist <= m.attackRange + 28) return { type: 'melee', move: m };
      }
    }
    for (const p of world.projectiles) {
      if (p.owner === me) continue;
      const approaching = Math.sign(p.vx) === Math.sign(me.x - p.x);
      if (approaching && Math.abs(me.x - p.x) < 135) return { type: 'proj', move: p.move };
    }
    return null;
  }

  /** Memutuskan respons terhadap ancaman. */
  decide(threat, dist) {
    const cfg = this.cfg, me = this.me, en = this.en;
    this.blockLow = false;

    // --- Melawan charge Unblockable: kenali animasi charge tanpa baca input mentah ---
    if (threat.type === 'unblock') {
      if (rngNext() < cfg.antiUnblock) {
        // Lawan Sora Crescent Sweep (lowOnly): prioritaskan lompat
        if (threat.move.lowOnly) return rngNext() < 0.75 ? 'jump' : (me.dashCd <= 0 ? 'dashback' : 'jump');
        // Jangan sela pakai pukulan ringan bila Titan-X sudah masuk fase Super Armor
        const armored = threat.move.armorStart && en.atkFrame >= threat.move.armorStart - 4;
        const p = me.data.moves.sPunch;
        const chargeLeft = threat.move.startupFrames - en.atkFrame;
        const canReach = dist <= p.attackRange + en.data.body.width / 2 - 1;
        if (!armored && canReach && chargeLeft > p.startupFrames + 1) return 'interrupt';
        return me.dashCd <= 0 && rngNext() < 0.7 ? 'dashback' : 'jump';
      }
      return 'block'; // salah baca -> tangkisan akan hancur (Guard Break)
    }
    if (threat.type === 'proj' && rngNext() < cfg.antiProj) return rngNext() < 0.65 ? 'jump' : 'block';
    if (threat.type === 'melee' && cfg.dash > 0.45 && rngNext() < 0.14 && me.dashCd <= 0) return 'dashback';
    if (rngNext() >= cfg.block) return 'ignore';

    // Posisi tangkis: bawah -> jongkok, udara -> berdiri
    const m = threat.move || {};
    const correct = rngNext() < cfg.lowRead;
    if (m.low) this.blockLow = correct;
    else if (m.overhead) this.blockLow = !correct;
    else this.blockLow = rngNext() < 0.15;

    // Peluang mencoba Perfect Parry (hanya terhadap melee/proj, bukan Unblockable/beam, dan bisa gagal!)
    if ((threat.type === 'melee' || threat.type === 'proj') && me.parryCd <= 0 && rngNext() < cfg.parry) {
      // Jitter kecil (-1..+2): kadang tepat di jendela 4 frame, kadang terlalu cepat (block biasa) atau telat (kena)
      this.parryJitter = Math.floor(rand(-1, 3));
      return 'parry';
    }
    return 'block';
  }

  press(key, extra = {}) {
    const b = MOVE_BUTTON[key];
    this.pending = { btn: b.btn, down: !!b.down, ...extra };
    this.plan = 'attack';
    this.planFrames = 4;
  }

  /** Memilih rencana berdasarkan gaya bertarung karakter (data.ai). */
  choosePlan(dist, toward) {
    const me = this.me, en = this.en, cfg = this.cfg;
    const hint = me.data.ai;
    const mv = me.data.moves;
    const reachOf = (m) => m.attackRange + en.data.body.width / 2 - 4;
    const energyFull = me.energy >= BALANCE.maxEnergy;

    this.plan = 'idle';
    this.planFrames = 6;

    // Bengong sejenak -> memberi celah (hanya pada level mudah/sedang)
    if (cfg.gap > 0 && rngNext() < cfg.gap) { this.timer += Math.floor(rand(6, 16)); return; }

    // Pemain menangkis jarak sangat dekat -> Grab untuk menembus pertahanan (Kaze tidak bisa Grab saat Phantom Stance)
    const canGrabNow = !(me.modeActive && me.modeCfg && me.modeCfg.allowGrab === false);
    if (canGrabNow && this.blockPressure > cfg.pressureLimit * 0.65 && en.onGround && dist <= reachOf(mv.grab) + 4 && rngNext() < cfg.grabUse) {
      this.press('grab');
      this.blockPressure *= 0.45;
      return;
    }

    // Kaze PHANTOM STANCE: sesekali pakai Phantom Step untuk menembus & bertukar sisi
    if (me.id === 'kaze' && me.modeActive && me.dashCd <= 0 && dist > 38 && dist < 92 && rngNext() < cfg.dash * 0.55) {
      this.pending = { btn: 'dash', hold: toward };
      this.plan = 'attack';
      this.planFrames = 4;
      return;
    }

    // Pemain terlalu lama menangkis -> hancurkan dengan Unblockable
    if (this.blockPressure > cfg.pressureLimit && me.canUnblock() && rngNext() < cfg.unblockUse) {
      if (dist <= reachOf(mv.unblock) + 6) { this.press('unblock'); this.blockPressure *= 0.35; return; }
      if (me.dashCd <= 0 && dist > reachOf(mv.unblock) + 18 && rngNext() < cfg.dash) {
        this.pending = { btn: 'dash', hold: toward };
      }
      this.plan = 'approach';
      return;
    }

    // Jurus spesial saat jarak ideal
    if (energyFull && dist >= hint.specialMin && dist <= hint.specialMax && rngNext() < cfg.special) {
      this.press('special');
      return;
    }

    // Anti-air: lawan melompat mendekat
    if (!en.onGround && dist < 66 && cfg.punish) { this.press(rngNext() < 0.55 ? 'style' : 'sPunch'); return; }

    // Berjaga acak (tangkis berkala saat sangat dekat)
    if (dist < 95 && rngNext() < cfg.guardIdle * 0.7) { this.guardFrames = Math.floor(rand(10, 24)); return; }

    // Jump-in: melompat mendekat lalu Air Kick / Air Punch (efektif lawan pemain yang jongkok)
    const airBonus = en.isCrouching() ? 1.8 : 1;
    if (dist > 48 && dist < 118 && rngNext() < cfg.airAttack * airBonus) {
      this.pending = { btn: 'jump', hold: toward, airPlan: true };
      this.plan = 'attack'; this.planFrames = 4;
      return;
    }

    if (dist > hint.idealMax) {
      // Terlalu jauh -> kejar agresif dengan dash atau mendekat
      if (me.dashCd <= 0 && dist > hint.idealMax + 26 && rngNext() < cfg.dash * (hint.dashIn ? 1.35 : 0.75)) {
        this.pending = { btn: 'dash', hold: toward };
      } else if (dist > 70 && rngNext() < cfg.jump) {
        this.pending = { btn: 'jump', hold: toward };
      }
      if (cfg.punish && hint.retreats && dist <= reachOf(mv.style) + 4) { this.press('style'); return; }
      this.plan = 'approach';
      return;
    }

    if (dist < hint.idealMin && hint.retreats) {
      // Terlalu dekat untuk karakter jarak jauh -> pukul cepat dulu atau dash mundur
      if (rngNext() < cfg.aggro * 0.75 && dist <= reachOf(mv.sPunch)) {
        this.press(rngNext() < 0.5 ? 'sPunch' : 'cPunch');
        return;
      }
      if (cfg.dash > 0.35 && me.dashCd <= 0 && rngNext() < 0.45) { this.pending = { btn: 'dash', hold: -toward }; return; }
      this.plan = 'retreat';
      return;
    }

    // Jarak pas -> serang agresif dengan variasi berdiri / jongkok / khas
    if (rngNext() < cfg.aggro) {
      const pick = this.pickAttack(dist, reachOf);
      if (pick) { this.press(pick); return; }
      this.plan = 'approach';
      return;
    }

    // Tidak menyerang: tetap aktif mengatur jarak
    if (dist < (hint.idealMin + hint.idealMax) / 2) this.plan = hint.retreats ? 'retreat' : 'approach';
    else this.plan = 'approach';
  }

  /** Memilih serangan acak berbobot dari jurus yang jangkauannya cukup. */
  pickAttack(dist, reachOf) {
    const mv = this.me.data.moves, en = this.en, cm = this.cfg.crouchMix;
    const enGuardingHigh = en.state === STATE.BLOCK && !en.input.down;
    const enRecovering = en.isAttacking() && en.phase() === 'recovery';
    const canGrab = !(this.me.modeActive && this.me.modeCfg && this.me.modeCfg.allowGrab === false);
    const overchargeStyle = (this.me.id === 'volt' && this.me.modeActive && en.state === STATE.BLOCK) ? 1.8 : 0;
    const reactorBonus = (this.me.id === 'titan' && this.me.modeActive) ? 1.4 : 0;
    const phantomBonus = (this.me.id === 'kaze' && this.me.modeActive) ? 1.5 : 0;
    const options = [
      ['sPunch', 3.2 + phantomBonus], ['sKick', 2.4 + phantomBonus],
      ['cPunch', 3 * cm], ['cKick', (2.2 + (enGuardingHigh ? 5 : 0)) * cm * 2],
      ['style', 1.7 + (enRecovering ? 3.5 : 0) + overchargeStyle + reactorBonus],
      ['launcher', (0.7 + (enRecovering ? 1.8 : 0) + reactorBonus * 0.5) * (this.cfg.comboChance > 0.15 ? 1 : 0.3)],
      ['grab', canGrab ? (en.onGround && en.state === STATE.BLOCK ? 2.6 : 0.6) * this.cfg.grabUse : 0],
    ].filter(([k, w]) => w > 0 && dist <= reachOf(mv[k]));
    const total = options.reduce((s, o) => s + o[1], 0);
    if (!total) return null;
    let r = rngNext() * total;
    for (const [k, w] of options) { if ((r -= w) <= 0) return k; }
    return options[0][0];
  }
}

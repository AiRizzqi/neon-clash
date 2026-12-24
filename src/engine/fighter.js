/* =====================================================================
 * NEON CLASH — src/engine/fighter.js
 * ---------------------------------------------------------------------
 * Inti pertarungan: state machine karakter, fisika, hitbox/hurtbox,
 * tangkis (block), 4 skill Unblockable unik (Phantom Feint, Thunder
 * Knuckle, Crescent Sweep, Overload Crusher + Super Armor), Grab &
 * Throw Break System, Knockdown, proyektil, dan damage.
 *
 * Semua logika berjalan pada LANGKAH TETAP 1/60 detik ("frame logika").
 * Koordinat: X ke kanan, Y ke bawah. `y` fighter = posisi KAKI.
 * ===================================================================== */

import { BALANCE } from '../data/characters.js';

/** Konstanta dunia/arena. */
export const STAGE = {
  width: 480,
  height: 270,
  floorY: 225,          // posisi Y kaki saat berdiri di lantai
  wallLeft: 18,         // batas gerak kiri
  wallRight: 462,       // batas gerak kanan
  gravity: 0.32,        // percepatan gravitasi (px/frame^2)
  friction: 0.88,       // peredam dorongan saat terkena pukulan (per frame)
};

export const STATE = {
  IDLE: 'IDLE',
  WALK: 'WALK',
  CROUCH: 'CROUCH',
  JUMP: 'JUMP',
  DASH: 'DASH',
  BLOCK: 'BLOCK',
  ATTACK: 'ATTACK',
  LANDING: 'LANDING',                     // jeda singkat setelah serangan udara mendarat
  PHANTOM_FEINT: 'PHANTOM_FEINT',         // recovery singkat Phantom Feint milik Kaze (tanpa invuln)
  HITSTUN: 'HITSTUN',
  BLOCKSTUN: 'BLOCKSTUN',
  GUARD_BREAK: 'GUARD_BREAK',             // tangkisan hancur oleh Unblockable -> terhuyung lama
  KNOCKDOWN: 'KNOCKDOWN',                 // terjatuh ke lantai (Crescent Sweep / Throw Impact)
  THROW_HOLD: 'THROW_HOLD',               // penyerang menangkap target & membanting
  THROW_BREAK_WINDOW: 'THROW_BREAK_WINDOW', // korban punya 0.20 detik (12 frame) tekan J untuk lepas
  THROWN: 'THROWN',                       // korban sedang dibanting sebelum THROW_IMPACT
  KO: 'KO',
  WIN: 'WIN',
};

const GROUND_FREE = new Set([STATE.IDLE, STATE.WALK, STATE.CROUCH, STATE.BLOCK]);
const STUN_STATES = new Set([STATE.HITSTUN, STATE.BLOCKSTUN, STATE.GUARD_BREAK]);
const GRAB_IMMUNE = new Set([STATE.KO, STATE.KNOCKDOWN, STATE.THROW_HOLD, STATE.THROW_BREAK_WINDOW, STATE.THROWN]);
const NORMALS = new Set(['sPunch', 'sKick', 'cPunch', 'cKick']);
const PRESS_KEYS = ['jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'special', 'grab'];

/** Input kosong (dipakai saat intro / ronde selesai). */
export const EMPTY_INPUT = Object.freeze({
  left: false, right: false, down: false,
  jump: false, dash: false, punch: false, kick: false, style: false, unblock: false, special: false, grab: false,
});

/** Tes tabrakan dua kotak (AABB). Inilah inti deteksi hitbox vs hurtbox. */
export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

const clampX = (x) => Math.max(STAGE.wallLeft, Math.min(STAGE.wallRight, x));

/* =====================================================================
 * KELAS FIGHTER
 * ===================================================================== */
export class Fighter {
  constructor(data, slot) {
    this.data = data;     // data karakter dari characters.js
    this.slot = slot;     // 0 = pemain 1, 1 = pemain 2
    this.name = data.name;
    this.reset(0, 1);
  }

  /** Mengembalikan petarung ke kondisi awal ronde. */
  reset(x, facing) {
    this.x = x;
    this.y = STAGE.floorY;
    this.vx = 0;
    this.vy = 0;
    this.facing = facing;       // 1 = menghadap kanan, -1 = kiri
    this.onGround = true;

    this.maxHp = this.data.stats.hp;
    this.hp = this.maxHp;
    this.hpGhost = this.hp;     // bar kuning yang menyusut perlahan
    this.ghostDelay = 0;
    this.energy = 0;

    this.state = STATE.IDLE;
    this.stateFrame = 0;
    this.tick = 0;
    this.attackSeq = 0;         // penghitung serangan untuk variasi animasi kiri/kanan bergantian
    this.attackAlt = 0;         // 0 atau 1 — dipakai renderer untuk memvariasikan gerakan
    this.clearMove();

    this.stun = 0;
    this.landLag = 0;
    this.kdTimer = 0;           // timer terbaring di lantai saat KNOCKDOWN
    this.dashLeft = 0;
    this.dashDir = 1;
    this.dashCd = 0;
    this.unblockCd = 0;         // sisa cooldown Unblockable (frame)
    this.grabCd = 0;            // sisa cooldown Grab (frame)
    this.invuln = 0;
    this.armorHitsLeft = 0;     // sisa hit Super Armor terbatas (Titan-X)
    this.armorFlash = 0;
    this.airAttackUsed = false; // satu serangan udara per lompatan

    // Sistem Defense & Defense Break
    this.defBreakAmount = 0;    // pengurangan Defense sementara (tidak pernah menumpuk)
    this.defBreakTimer = 0;     // sisa durasi Defense Break (frame)
    this.defBreakMax = 0;       // durasi total untuk indikator bar

    // State Grab / Throw Break & animasi tersinkron
    this.throwTarget = null;
    this.throwAttacker = null;
    this.throwMove = null;
    this.throwPhase = null;     // 'window' | 'slam' | null
    this.throwTimer = 0;
    this.throwTotal = 1;
    this.throwProg = 0;         // progres animasi bantingan 0..1
    this.throwDir = 1;          // arah lempar (+1 kanan / -1 kiri)
    this.throwStartX = 0;
    this.throwOppStartX = 0;
    this.throwMidEmitted = false;
    this.throwType = null;

    this.buf = {};
    for (const k of PRESS_KEYS) this.buf[k] = 0;
    this.input = EMPTY_INPUT;
    this.prevPunch = false;
    this.freshPunch = false;
    this.holdBack = false;
    this.walkDir = 0;

    this.comboTaken = 0;        // hit beruntun yang DITERIMA (untuk scaling)
    this.comboHits = 0;         // hit beruntun yang DILAKUKAN (untuk HUD)
    this.comboTimer = 0;
    this.hitFlash = 0;
    this.koFrame = 0;
    this.afterimages = [];
  }

  clearMove() {
    this.move = null;
    this.moveKey = null;
    this.atkFrame = 0;
    this.hitsDone = 0;
    this.rehit = 0;
    this.hitConnected = false;
    this.projSpawned = false;
    this.launched = false;
    this.activeNow = false;
    this.armorHitsLeft = 0;
  }

  clearThrow() {
    this.throwTarget = null;
    this.throwAttacker = null;
    this.throwMove = null;
    this.throwPhase = null;
    this.throwTimer = 0;
    this.throwTotal = 1;
    this.throwProg = 0;
    this.throwMidEmitted = false;
    this.throwType = null;
  }

  /** Defense efektif saat ini (tidak pernah negatif). */
  effectiveDefense() {
    const base = this.data.stats.defense || 0;
    const red = this.defBreakTimer > 0 ? this.defBreakAmount : 0;
    return Math.max(0, base - red);
  }

  /** Mengaktifkan Defense Break (tidak menumpuk: ambil efek terkuat & jangan perpendek durasi). */
  applyDefenseBreak(amount, frames) {
    if (amount <= 0 || frames <= 0) return false;
    if (this.defBreakTimer > 0) {
      this.defBreakAmount = Math.max(this.defBreakAmount, amount);
      this.defBreakTimer = Math.max(this.defBreakTimer, frames);
      this.defBreakMax = Math.max(this.defBreakMax, this.defBreakTimer);
    } else {
      this.defBreakAmount = amount;
      this.defBreakTimer = frames;
      this.defBreakMax = frames;
    }
    return true;
  }

  setState(s) {
    this.state = s;
    this.stateFrame = 0;
  }

  setStateIf(s) { if (this.state !== s) this.setState(s); }

  /* ------------------------------------------------------------------
   * UPDATE UTAMA (dipanggil sekali per frame logika)
   * ------------------------------------------------------------------ */
  update(input, opp, world) {
    this.tick++;
    this.stateFrame++;
    if (this.hitFlash > 0) this.hitFlash--;
    if (this.armorFlash > 0) this.armorFlash--;
    if (this.dashCd > 0) this.dashCd--;
    if (this.unblockCd > 0) this.unblockCd--;
    if (this.grabCd > 0) this.grabCd--;
    if (this.invuln > 0) this.invuln--;
    if (this.defBreakTimer > 0 && --this.defBreakTimer === 0) {
      this.defBreakAmount = 0;
      this.defBreakMax = 0;
    }
    if (this.comboTimer > 0 && --this.comboTimer === 0) this.comboHits = 0;

    // Bar HP "kuning": menunggu sebentar lalu menyusut mengejar HP asli
    if (this.hpGhost > this.hp) {
      if (this.ghostDelay > 0) this.ghostDelay--;
      else this.hpGhost = Math.max(this.hp, this.hpGhost - 0.35);
    } else this.hpGhost = this.hp;

    for (const a of this.afterimages) a.life--;
    this.afterimages = this.afterimages.filter((a) => a.life > 0);

    this.readInput(input);

    // ---- STATE MACHINE ----
    switch (this.state) {
      case STATE.KO:
        this.koFrame++;
        if (this.onGround) this.vx *= 0.85;
        break;
      case STATE.WIN:
        this.vx *= 0.8;
        break;
      case STATE.THROW_HOLD:
        this.updateThrowHold(world);
        return; // posisi diatur langsung oleh animasi bantingan
      case STATE.THROW_BREAK_WINDOW:
      case STATE.THROWN:
        // Dikendalikan oleh penyerang (THROW_HOLD); hanya terima input segar J di readInput()
        return;
      case STATE.KNOCKDOWN:
        this.updateKnockdown();
        break;
      case STATE.HITSTUN:
      case STATE.BLOCKSTUN:
      case STATE.GUARD_BREAK:
        this.updateStun();
        break;
      case STATE.LANDING:
      case STATE.PHANTOM_FEINT:
        this.vx *= 0.72;
        if (--this.landLag <= 0) this.setState(STATE.IDLE);
        break;
      case STATE.ATTACK:
        this.updateAttack(opp, world);
        break;
      case STATE.DASH:
        this.updateDash();
        break;
      case STATE.JUMP:
        this.updateAir(opp, world);
        break;
      default: // IDLE, WALK, CROUCH, BLOCK
        this.updateGround(opp, world);
    }

    this.applyPhysics(opp, world);
  }

  /** Membaca input + mengisi buffer (tombol diingat beberapa frame). */
  readInput(input) {
    const pNow = !!input.punch;
    this.freshPunch = pNow && !this.prevPunch;
    this.prevPunch = pNow;
    this.input = input;
    const back = this.facing > 0 ? input.left : input.right;
    const fwd = this.facing > 0 ? input.right : input.left;
    this.holdBack = back && !fwd;
    // Saat berada di state Grab/Throw, jangan isi buffer serangan agar J Throw Break tidak berubah jadi pukulan
    if (this.state === STATE.THROW_BREAK_WINDOW || this.state === STATE.THROWN || this.state === STATE.THROW_HOLD) {
      for (const k of PRESS_KEYS) this.buf[k] = 0;
      return;
    }
    for (const k of PRESS_KEYS) {
      this.buf[k] = input[k] ? BALANCE.inputBufferFrames : Math.max(0, this.buf[k] - 1);
    }
  }

  faceOpponent(opp) {
    if (opp && Math.abs(opp.x - this.x) > 1) this.facing = opp.x > this.x ? 1 : -1;
  }

  /* ---------------- State: di tanah (IDLE/WALK/CROUCH/BLOCK) ---------------- */
  updateGround(opp, world) {
    this.faceOpponent(opp);
    if (this.tryActions(world)) return;

    const inp = this.input;
    const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const s = this.data.stats;
    const threatened = this.holdBack && isThreatened(this, opp, world.projectiles);

    if (inp.down) {
      this.vx = 0;
      this.setStateIf(threatened ? STATE.BLOCK : STATE.CROUCH);
    } else if (threatened) {
      this.vx = 0;
      this.setStateIf(STATE.BLOCK);
    } else if (dir !== 0) {
      const isBack = dir === -this.facing;
      this.vx = dir * s.walkSpeed * (isBack ? 0.85 : 1);
      this.walkDir = isBack ? -1 : 1;
      this.setStateIf(STATE.WALK);
    } else {
      this.vx = 0;
      this.setStateIf(STATE.IDLE);
    }
  }

  /** Unblockable boleh dipakai? (cooldown habis & energi cukup) */
  canUnblock() {
    const m = this.data.moves.unblock;
    return this.unblockCd <= 0 && this.energy >= m.energyCost;
  }

  /**
   * Prioritas aksi di tanah:
   *   Special (L) > Unblockable (I / J+K) > Grab (O / G) > Serangan Khas (U) > Tendang (K) > Tinju (J) > Dash > Lompat
   */
  tryActions(world) {
    const b = this.buf, down = this.input.down;
    if (b.special > 0) {
      if (this.energy >= BALANCE.maxEnergy) { this.startAttack('special', world); return true; }
      b.special = 0;
      world.emit('deny', { fighter: this });
    }
    const comboUB = b.punch > 0 && b.kick > 0; // J + K bersamaan
    if (b.unblock > 0 || comboUB) {
      if (this.canUnblock()) { b.punch = b.kick = 0; this.startAttack('unblock', world); return true; }
      if (b.unblock > 0) { b.unblock = 0; world.emit('deny', { fighter: this }); }
    }
    if (b.grab > 0) {
      if (this.grabCd <= 0) { this.startAttack('grab', world); return true; }
      b.grab = 0;
    }
    if (b.style > 0) { this.startAttack('style', world); return true; }
    if (b.kick > 0) { this.startAttack(down ? 'cKick' : 'sKick', world); return true; }
    if (b.punch > 0) { this.startAttack(down ? 'cPunch' : 'sPunch', world); return true; }
    if (b.dash > 0 && this.dashCd <= 0) { this.startDash(world); return true; }
    if (b.jump > 0) {
      const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      this.jump(dir, world);
      return true;
    }
    return false;
  }

  jump(dir, world) {
    const s = this.data.stats;
    this.buf.jump = 0;
    this.vy = -s.jumpPower;
    this.vx = dir * s.walkSpeed * 1.15;
    this.onGround = false;
    this.airAttackUsed = false;
    this.setState(STATE.JUMP);
    world.emit('jump', { fighter: this });
  }

  /* ---------------- State: di udara ---------------- */
  updateAir(opp, world) {
    this.faceOpponent(opp);
    if (this.airAttackUsed) return;
    if (this.buf.kick > 0) this.startAttack('aKick', world);
    else if (this.buf.punch > 0) this.startAttack('aPunch', world);
  }

  /* ---------------- State: dash ---------------- */
  startDash(world) {
    const s = this.data.stats;
    this.buf.dash = 0;
    this.dashDir = this.holdBack ? -this.facing : this.facing;
    this.dashLeft = s.dashFrames;
    this.dashCd = s.dashFrames + s.dashCooldown;
    if (this.dashDir !== this.facing) this.invuln = BALANCE.backDashInvuln;
    this.setState(STATE.DASH);
    this.pushAfterimage();
    world.emit('dash', { fighter: this, back: this.dashDir !== this.facing });
  }

  updateDash() {
    const s = this.data.stats;
    const isBack = this.dashDir !== this.facing;
    this.vx = this.dashDir * s.dashSpeed * (isBack ? 0.85 : 1);
    if (this.stateFrame % 2 === 0) this.pushAfterimage();
    if (--this.dashLeft <= 0) {
      this.vx *= 0.3;
      this.setState(STATE.IDLE);
    }
  }

  pushAfterimage() {
    this.afterimages.push({ ...this.getAnim(), life: 10, maxLife: 10 });
  }

  /* ---------------- State: stun & knockdown ---------------- */
  updateStun() {
    if (this.onGround) this.vx *= STAGE.friction;
    if (--this.stun <= 0) {
      if (this.state !== STATE.BLOCKSTUN) this.comboTaken = 0;
      this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
    }
  }

  startKnockdown(dir, kb, groundFrames = BALANCE.knockdownGroundFrames) {
    this.interruptForStun();
    this.setState(STATE.KNOCKDOWN);
    this.kdTimer = groundFrames;
    this.vx = dir * kb;
    this.vy = -3.4;
    this.onGround = false;
  }

  updateKnockdown() {
    if (this.onGround) {
      this.vx *= 0.82;
      if (--this.kdTimer <= 0) {
        this.comboTaken = 0;
        this.invuln = BALANCE.wakeupInvuln; // kebal singkat saat bangun
        this.setState(STATE.IDLE);
      }
    }
  }

  /* ---------------- State: Grab & Throw Break System ---------------- */
  startThrow(opp, move, world) {
    this.clearMove();
    this.grabCd = move.cooldown;
    this.vx = 0;
    this.vy = 0;
    this.throwTarget = opp;
    this.throwMove = move;
    this.throwType = move.throwType || 'default';
    this.throwPhase = 'window';
    this.throwTimer = BALANCE.throwBreakWindow; // 0.20 detik (12 frame)
    this.throwTotal = BALANCE.throwBreakWindow;
    this.throwProg = 0;
    this.throwDir = this.facing;
    this.throwMidEmitted = false;
    this.setState(STATE.THROW_HOLD);

    opp.interruptForStun();
    opp.vx = 0;
    opp.vy = 0;
    opp.y = STAGE.floorY;
    opp.onGround = true;
    opp.facing = -this.facing;
    for (const k of PRESS_KEYS) opp.buf[k] = 0; // WAJIB: bersihkan buffer lama sebelum tertangkap
    opp.freshPunch = false; // Hanya terima input J yang BARU ditekan selama window 12 frame
    opp.throwAttacker = this;
    opp.throwType = this.throwType;
    opp.throwPhase = 'window';
    opp.throwTimer = BALANCE.throwBreakWindow;
    opp.throwTotal = BALANCE.throwBreakWindow;
    opp.throwProg = 0;
    opp.setState(STATE.THROW_BREAK_WINDOW);

    // Posisikan target tepat di depan penyerang (tetap di dalam dinding arena)
    opp.x = clampX(this.x + this.facing * 24);
    this.x = clampX(opp.x - this.facing * 24);
    this.throwStartX = this.x;
    this.throwOppStartX = opp.x;
    world.emit('grabCatch', { attacker: this, defender: opp, move });
  }

  updateThrowHold(world) {
    const opp = this.throwTarget;
    const m = this.throwMove;
    if (!opp || opp.state === STATE.KO) {
      this.clearThrow();
      this.setState(STATE.IDLE);
      return;
    }

    if (this.throwPhase === 'window') {
      // Cek HANYA input J yang BARU ditekan (freshPunch) selama THROW_BREAK_WINDOW (12 frame)
      if (opp.freshPunch) {
        const dir = this.facing;
        const mx = (this.x + opp.x) / 2;
        this.clearThrow();
        opp.clearThrow();
        for (const k of PRESS_KEYS) { this.buf[k] = 0; opp.buf[k] = 0; }
        opp.freshPunch = false;
        this.vx = -dir * 3.6;
        opp.vx = dir * 3.6;
        this.setState(STATE.IDLE);
        opp.setState(STATE.IDLE);
        world.hitstop = Math.max(world.hitstop, 6);
        world.emit('throwBreak', { attacker: this, defender: opp, x: mx, y: STAGE.floorY - 34 });
        return;
      }

      this.throwTimer--;
      this.throwProg = 1 - this.throwTimer / Math.max(1, this.throwTotal);
      opp.throwTimer = this.throwTimer;
      opp.throwProg = this.throwProg;
      if (this.throwTimer <= 0) {
        // Window Throw Break habis -> lanjut ke animasi bantingan sinkron (belum ada damage!)
        this.throwPhase = 'slam';
        this.throwTotal = m.slamFrames || BALANCE.throwSlamFrames;
        this.throwTimer = this.throwTotal;
        this.throwProg = 0;
        this.throwStartX = this.x;
        this.throwOppStartX = opp.x;
        this.throwMidEmitted = false;
        // Sora (Celestial Spin): tahan A/D untuk memilih arah lempar
        if (m.dirControl) {
          if (this.input.left && !this.input.right) this.throwDir = -1;
          else if (this.input.right && !this.input.left) this.throwDir = 1;
          else this.throwDir = this.facing;
        } else if (m.reverseThrow || m.swapPos) {
          this.throwDir = -this.facing; // Volt suplex & Kaze reversal melempar ke belakang
        } else {
          this.throwDir = this.facing;
        }
        opp.throwPhase = 'slam';
        opp.throwTotal = this.throwTotal;
        opp.throwTimer = this.throwTimer;
        opp.throwProg = 0;
        opp.throwDir = this.throwDir;
        opp.setState(STATE.THROWN);
        world.emit('throwLift', { attacker: this, defender: opp, move: m });
      }
      return;
    }

    // Fase SLAM: timeline animasi bersama sesuai karakter (tanpa teleportasi, aman di lantai & dinding)
    const total = this.throwTotal;
    const p = Math.min(1, Math.max(0, 1 - this.throwTimer / Math.max(1, total)));
    this.throwProg = p;
    opp.throwProg = p;
    opp.throwTimer = this.throwTimer;

    const sx = this.throwStartX;
    const osx = this.throwOppStartX;
    const fwd = this.facing;       // arah hadap saat ini
    const baseFwd = m.swapPos || m.reverseThrow ? -this.throwDir : this.throwDir;
    const tdir = this.throwDir;
    const ease = (t) => 1 - (1 - t) * (1 - t);

    if (m.throwType === 'phantom_reversal') {
      // KAZE — PHANTOM REVERSAL: tangkap lengan, melesat melewati lawan, putar & banting di belakang -> tukar posisi
      if (p < 0.28) {
        const k = p / 0.28;
        this.x = clampX(sx + baseFwd * k * 8);
        opp.x = clampX(osx - baseFwd * k * 4);
        opp.y = STAGE.floorY - Math.sin(k * Math.PI * 0.5) * 14;
      } else if (p < 0.65) {
        const k = (p - 0.28) / 0.37;
        const ek = ease(k);
        this.x = clampX(sx + baseFwd * (8 + ek * 38));
        opp.x = clampX(osx - baseFwd * (4 + ek * 18));
        opp.y = STAGE.floorY - (14 + Math.sin(k * Math.PI) * 26);
        if (!this.throwMidEmitted && k >= 0.4) {
          this.throwMidEmitted = true;
          this.pushAfterimage();
          world.emit('throwMid', { attacker: this, defender: opp, move: m });
        }
      } else {
        const k = (p - 0.65) / 0.35;
        this.x = clampX(sx + baseFwd * (46 - k * 4));
        opp.x = clampX(osx - baseFwd * (22 + k * 14));
        opp.y = Math.min(STAGE.floorY, STAGE.floorY - (1 - k * k) * 18);
      }
      this.facing = p >= 0.55 ? -baseFwd : baseFwd;
    } else if (m.throwType === 'thunder_suplex') {
      // VOLT — THUNDER SUPLEX: rangkul, angkat tinggi, busur suplex ke belakang
      if (p < 0.3) {
        const k = p / 0.3;
        opp.x = clampX(sx + baseFwd * (22 - k * 12));
        opp.y = STAGE.floorY - k * 24;
      } else if (p < 0.72) {
        const k = (p - 0.3) / 0.42;
        const ang = k * Math.PI;
        opp.x = clampX(sx + Math.cos(ang) * baseFwd * 18);
        opp.y = STAGE.floorY - (24 + Math.sin(ang) * 34);
        if (!this.throwMidEmitted && k >= 0.45) {
          this.throwMidEmitted = true;
          world.emit('throwMid', { attacker: this, defender: opp, move: m });
        }
      } else {
        const k = (p - 0.72) / 0.28;
        opp.x = clampX(sx - baseFwd * (18 + k * 18));
        opp.y = Math.min(STAGE.floorY, STAGE.floorY - (1 - k * k) * 24);
      }
      this.facing = p >= 0.65 ? -baseFwd : baseFwd;
    } else if (m.throwType === 'celestial_spin') {
      // SORA — CELESTIAL SPIN: tarik, putaran akrobatik, banting ke arah A/D pilihan pemain
      if (p < 0.25) {
        const k = p / 0.25;
        opp.x = clampX(sx + fwd * (22 - k * 14));
        opp.y = STAGE.floorY - k * 18;
      } else if (p < 0.72) {
        const k = (p - 0.25) / 0.47;
        const spinX = Math.sin(k * Math.PI * 2) * 14;
        this.y = STAGE.floorY - Math.sin(k * Math.PI) * 14;
        opp.x = clampX(sx + spinX + tdir * k * 18);
        opp.y = STAGE.floorY - (18 + Math.sin(k * Math.PI) * 28);
        if (!this.throwMidEmitted && k >= 0.5) {
          this.throwMidEmitted = true;
          this.pushAfterimage();
          world.emit('throwMid', { attacker: this, defender: opp, move: m });
        }
      } else {
        const k = (p - 0.72) / 0.28;
        this.y = Math.min(STAGE.floorY, STAGE.floorY - (1 - k) * 6);
        opp.x = clampX(sx + tdir * (18 + k * 24));
        opp.y = Math.min(STAGE.floorY, STAGE.floorY - (1 - k * k) * 18);
      }
      this.facing = tdir;
    } else {
      // TITAN-X — TITAN CRUSH: cengkeram lengan robot, angkat tinggi, hantam lurus ke lantai
      if (p < 0.32) {
        const k = p / 0.32;
        opp.x = clampX(sx + baseFwd * (24 - k * 10));
        opp.y = STAGE.floorY - k * 42;
      } else if (p < 0.66) {
        const k = (p - 0.32) / 0.34;
        opp.x = clampX(sx + baseFwd * (14 + k * 12));
        opp.y = STAGE.floorY - (42 + Math.sin(k * Math.PI) * 10);
        if (!this.throwMidEmitted && k >= 0.5) {
          this.throwMidEmitted = true;
          world.emit('throwMid', { attacker: this, defender: opp, move: m });
        }
      } else {
        const k = (p - 0.66) / 0.34;
        opp.x = clampX(sx + baseFwd * (26 + k * 10));
        opp.y = Math.min(STAGE.floorY, STAGE.floorY - (1 - k * k * k) * 42);
      }
    }

    if (--this.throwTimer <= 0) {
      // ---- THROW_IMPACT: baru berikan damage & knockdown tepat di momen benturan ----
      const dir = tdir;
      const impactPt = { x: opp.x, y: STAGE.floorY - 6 };
      this.y = STAGE.floorY;
      opp.y = STAGE.floorY;
      const dmg = Math.max(1, Math.round(m.damage * (1 - opp.effectiveDefense() / 100)));
      opp.hp = Math.max(0, opp.hp - dmg);
      opp.ghostDelay = 30;
      opp.hitFlash = 6;
      opp.comboTaken++;
      opp.energy = Math.min(BALANCE.maxEnergy, opp.energy + dmg * BALANCE.energyOnHurtRatio);
      this.energy = Math.min(BALANCE.maxEnergy, this.energy + m.energyGain);
      this.comboHits = opp.comboTaken;
      this.comboTimer = 80;
      world.hitstop = Math.max(world.hitstop, m.hitstop);

      this.clearThrow();
      opp.clearThrow();
      this.setState(STATE.IDLE);
      if (Math.abs(opp.x - this.x) > 1) {
        this.facing = opp.x > this.x ? 1 : -1;
        opp.facing = -this.facing;
      }

      world.emit('throwImpact', { attacker: this, defender: opp, move: m, point: impactPt, dir, damage: dmg });

      if (opp.hp <= 0) {
        opp.startKO(dir);
        world.emit('ko', { loser: opp, winner: this, dir });
      } else {
        opp.startKnockdown(dir, m.knockback, m.knockdownFrames || BALANCE.knockdownGroundFrames);
      }
    }
  }

  /* ---------------- State: menyerang ---------------- */
  startAttack(key, world) {
    const m = this.data.moves[key];
    const used = key.endsWith('Punch') ? ['punch'] : key.endsWith('Kick') ? ['kick']
      : key === 'unblock' ? ['unblock', 'punch', 'kick'] : [key];
    for (const k of used) this.buf[k] = 0;
    if (key === 'aPunch' || key === 'aKick') this.airAttackUsed = true;
    this.clearMove();
    this.move = m;
    this.moveKey = key;
    this.attackSeq++;
    this.attackAlt = this.attackSeq % 2; // variasi gerakan bergantian agar tidak monoton
    this.armorHitsLeft = m.armorHits || 0;
    this.setState(STATE.ATTACK);

    if (key === 'special') {
      this.energy = 0;
      world.emit('special', { fighter: this, move: m });
    } else if (key === 'unblock') {
      this.unblockCd = m.cooldown + m.startupFrames + m.activeFrames + m.recoveryFrames;
      this.energy = Math.max(0, this.energy - m.energyCost);
      world.emit('unblockCharge', { fighter: this, move: m });
    } else if (key === 'grab') {
      this.grabCd = m.cooldown;
    }
  }

  /** Apakah Super Armor terbatas (Titan-X) sedang aktif di akhir startup? */
  hasSuperArmor() {
    return this.isAttacking() && this.moveKey === 'unblock' &&
      this.armorHitsLeft > 0 && this.move.armorStart > 0 &&
      this.atkFrame >= this.move.armorStart && this.atkFrame < this.move.startupFrames;
  }

  /**
   * Frame data serangan:
   *   [0 .. startup)               -> STARTUP / CHARGE (belum ada hitbox)
   *   [startup .. startup+active)  -> ACTIVE   (hitbox aktif, bisa kena)
   *   [.. total)                   -> RECOVERY (terbuka untuk dihukum)
   */
  updateAttack(opp, world) {
    const m = this.move;
    const f = this.atkFrame;
    const su = m.startupFrames, ac = m.activeFrames;
    const total = su + ac + m.recoveryFrames;
    const inActive = f >= su && f < su + ac;
    this.activeNow = inActive;
    if (this.rehit > 0) this.rehit--;

    // "Kara" J+K: tinju/tendang yang baru dimulai (<= 2 frame) lalu tombol pasangannya
    // ditekan -> diubah menjadi Unblockable (dianggap ditekan bersamaan).
    if (NORMALS.has(this.moveKey) && f <= BALANCE.unblockComboWindow) {
      const other = this.moveKey.endsWith('Punch') ? 'kick' : 'punch';
      if (this.buf[other] > 0 && this.canUnblock()) {
        this.buf[other] = 0;
        this.startAttack('unblock', world);
        return;
      }
    }

    // --- KAZE PHANTOM FEINT: batalkan Phantom Pierce pada awal startup dengan Shift ---
    if (this.moveKey === 'unblock' && m.feintWindow > 0 && f < m.feintWindow && this.buf.dash > 0) {
      this.buf.dash = 0;
      this.clearMove();
      this.unblockCd = m.feintCooldown;   // cooldown singkat
      this.landLag = m.feintRecovery;     // recovery 0.2 detik (12 frame)
      this.invuln = 0;                    // tidak memberikan invincibility
      this.vx = -this.facing * 1.4;
      this.setState(STATE.PHANTOM_FEINT);
      this.pushAfterimage();
      world.emit('feint', { fighter: this });
      return;
    }

    // --- gerak selama menyerang (lunge / dash pendek / rush / peluncuran) ---
    if (this.onGround) {
      if (m.rush && inActive) this.vx = this.facing * m.rush;
      else if (m.dashSpeed && inActive) {
        this.vx = this.facing * m.dashSpeed; // Kaze Phantom Pierce: dash pendek sambil menusuk
        if (f % 2 === 0) this.pushAfterimage();
      } else if (m.lunge && f >= su - 2 && f < su + ac) this.vx = this.facing * m.lunge;
      else this.vx *= 0.75;
    }
    if (m.launch && f === su) {
      this.vx = this.facing * m.launch.vx;
      this.vy = -m.launch.vy;
      this.onGround = false;
      this.launched = true;
    }
    if (m.afterimage && inActive && f % 3 === 0) this.pushAfterimage();

    if (inActive) {
      if (f === su) world.emit('swing', { fighter: this, move: m });

      if (m.isGrab) {
        // Grab hanya menangkap lawan di tanah yang tidak sedang kebal/terjatuh
        if (!this.hitConnected && opp && opp.onGround && !opp.isInvulnerable() && !GRAB_IMMUNE.has(opp.state)) {
          const hb = this.getHitbox();
          if (hb && rectsOverlap(hb, opp.getHurtbox())) {
            this.hitConnected = true;
            this.startThrow(opp, m, world);
            return;
          }
        }
      } else if (m.projectile) {
        if (!this.projSpawned) {
          this.projSpawned = true;
          const p = new Projectile(this, m);
          world.projectiles.push(p);
          world.emit('projectile', { fighter: this, projectile: p });
        }
      } else if (this.rehit <= 0 && this.hitsDone < (m.hits || 1) && opp && !opp.isInvulnerable()) {
        const hb = this.getHitbox();
        const hurt = opp.getHurtbox();
        if (hb && rectsOverlap(hb, hurt)) {
          const point = overlapCenter(hb, hurt);
          const isLast = this.hitsDone + 1 >= (m.hits || 1);
          resolveHit(this, opp, m, point, world, this.facing, isLast);
          this.hitsDone++;
          this.hitConnected = true;
          this.rehit = m.rehit || 999;
          if (isLast && (m.hits || 1) > 1) this.endActive();
        }
      }
    }

    // Cancel: kalau serangan biasa/khas kena & energi penuh, boleh langsung lanjut ke Special
    if (this.moveKey !== 'special' && this.moveKey !== 'unblock' && !m.isGrab && this.onGround && this.hitConnected && this.buf.special > 0 && this.energy >= BALANCE.maxEnergy) {
      this.startAttack('special', world);
      return;
    }

    this.atkFrame++;
    if (this.atkFrame >= total) {
      this.clearMove();
      this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
    }
  }

  /** Memotong fase active -> langsung masuk recovery. */
  endActive() {
    if (!this.move) return;
    const end = this.move.startupFrames + this.move.activeFrames;
    if (this.atkFrame < end) this.atkFrame = end;
    this.activeNow = false;
  }

  /* ------------------------------------------------------------------
   * FISIKA
   * ------------------------------------------------------------------ */
  applyPhysics(opp, world) {
    const wasAir = !this.onGround;
    if (!this.onGround) this.vy += STAGE.gravity;

    this.x += this.vx;
    this.y += this.vy;

    let impact = 0;
    if (this.y >= STAGE.floorY) {
      if (!this.onGround) impact = this.vy;
      this.y = STAGE.floorY;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }
    if (wasAir && this.onGround) this.onLand(impact, world);

    // Batas dinding arena + dorong lawan mundur bila korban terpojok
    if (this.x < STAGE.wallLeft || this.x > STAGE.wallRight) {
      const left = this.x < STAGE.wallLeft;
      this.x = left ? STAGE.wallLeft : STAGE.wallRight;
      if (STUN_STATES.has(this.state) && opp && opp.onGround) {
        opp.x = clampX(opp.x + (left ? 1 : -1) * Math.abs(this.vx) * 0.7);
      }
      this.vx *= 0.3;
    }
  }

  onLand(impact, world) {
    if (this.state === STATE.JUMP) {
      this.vx = 0;
      this.setState(STATE.IDLE);
    } else if (this.state === STATE.KO || this.state === STATE.KNOCKDOWN) {
      if (impact > 2.2) {
        this.vy = -impact * 0.3;
        this.vx *= 0.6;
        this.onGround = false;
      }
    } else if (this.state === STATE.ATTACK && this.move && this.move.stance === 'air') {
      this.clearMove();
      this.vx *= 0.3;
      this.landLag = BALANCE.landingRecovery;
      this.setState(STATE.LANDING);
    } else if (this.move && this.move.launch && this.launched) {
      this.endActive();
    }
    world.emit('land', { fighter: this, power: impact });
  }

  /* ------------------------------------------------------------------
   * HITBOX & HURTBOX
   * ------------------------------------------------------------------ */
  isCrouching() {
    if (!this.onGround) return false;
    if (this.state === STATE.CROUCH) return true;
    if ((this.state === STATE.BLOCK || this.state === STATE.BLOCKSTUN) && this.input.down) return true;
    return this.state === STATE.ATTACK && !!this.move && this.move.stance === 'crouch';
  }

  /** Hurtbox = area tubuh yang bisa dipukul. Mengecil saat jongkok & saat di udara. */
  getHurtbox() {
    const b = this.data.body;
    let h = this.isCrouching() ? b.crouchHeight : b.height;
    let y = this.y - h;
    if (!this.onGround && this.state !== STATE.KO && this.state !== STATE.KNOCKDOWN) {
      const tuck = Math.round(b.height * 0.16);
      h -= tuck;
    }
    return { x: this.x - b.width / 2, y, w: b.width, h };
  }

  /** Hitbox = area serangan. Hanya ada saat fase ACTIVE. */
  getHitbox() {
    if (!this.activeNow || !this.move || this.move.projectile) return null;
    const m = this.move;
    let reach = m.attackRange;
    let w = m.hitW;
    if (m.beam) {
      reach = this.facing > 0 ? STAGE.wallRight + 20 - this.x : this.x - (STAGE.wallLeft - 20);
      w = reach - 14;
    }
    const near = reach - w;
    const x = this.facing > 0 ? this.x + near : this.x - reach;
    return { x, y: this.y + m.hitY, w, h: m.hitH };
  }

  isInvulnerable() {
    return this.invuln > 0 || this.state === STATE.KO || this.state === STATE.KNOCKDOWN ||
      this.state === STATE.THROW_HOLD || this.state === STATE.THROW_BREAK_WINDOW || this.state === STATE.THROWN;
  }

  /** Sedang dalam posisi menangkis? */
  isGuarding() {
    return this.onGround && this.holdBack &&
      (GROUND_FREE.has(this.state) || this.state === STATE.BLOCKSTUN);
  }

  /** Apakah tangkisan berhasil terhadap jurus ini? */
  canBlockMove(move) {
    if (!this.isGuarding() || move.unblockable || move.isGrab) return false;
    const crouching = !!this.input.down;
    if (move.low && !crouching) return false;
    if (move.overhead && crouching) return false;
    return true;
  }

  isAttacking() { return this.state === STATE.ATTACK && !!this.move; }

  /** 'startup' | 'active' | 'recovery' | null (untuk AI & debug). */
  phase() {
    if (!this.isAttacking()) return null;
    const m = this.move, f = this.atkFrame;
    if (f < m.startupFrames) return 'startup';
    if (f < m.startupFrames + m.activeFrames) return 'active';
    return 'recovery';
  }

  /** Nama state untuk debug overlay. */
  stateLabel() {
    if (this.isAttacking()) {
      if (this.moveKey === 'unblock') {
        const ph = this.phase();
        return ph === 'startup' ? 'UNBLOCKABLE_CHARGE' : ph === 'active' ? 'UNBLOCKABLE_ACTIVE' : 'UNBLOCKABLE_RECOVERY';
      }
      return this.move.label;
    }
    return this.state;
  }

  /** Sisa frame animasi untuk debug overlay. */
  framesLeft() {
    if (this.isAttacking()) {
      const m = this.move;
      return m.startupFrames + m.activeFrames + m.recoveryFrames - this.atkFrame;
    }
    if (STUN_STATES.has(this.state)) return this.stun;
    if (this.state === STATE.LANDING || this.state === STATE.PHANTOM_FEINT) return this.landLag;
    if (this.state === STATE.KNOCKDOWN) return this.kdTimer;
    if (this.state === STATE.THROW_HOLD || this.state === STATE.THROW_BREAK_WINDOW) return this.throwTimer;
    if (this.state === STATE.DASH) return this.dashLeft;
    return this.stateFrame;
  }

  startKO(dir) {
    this.clearMove();
    this.clearThrow();
    this.setState(STATE.KO);
    this.koFrame = 0;
    this.vx = dir * 3.2;
    this.vy = -3.6;
    this.onGround = false;
    this.hp = 0;
  }

  /** Dipanggil saat petarung terkena: membatalkan serangan/dash yang sedang berjalan. */
  interruptForStun() {
    this.clearMove();
    this.clearThrow();
    this.dashLeft = 0;
  }

  /** Cuplikan data animasi untuk renderer (juga dipakai afterimage). */
  getAnim() {
    return {
      state: this.state, frame: this.stateFrame, tick: this.tick,
      atkFrame: this.atkFrame, move: this.move, moveKey: this.moveKey, activeNow: this.activeNow,
      attackAlt: this.attackAlt,
      vx: this.vx, vy: this.vy, onGround: this.onGround,
      crouch: this.isCrouching(),
      walkDir: this.walkDir, dashRel: this.dashDir * this.facing,
      koFrame: this.koFrame, facing: this.facing, x: this.x, y: this.y,
      hitFlash: this.hitFlash, armorFlash: this.armorFlash,
      hasArmor: this.hasSuperArmor(),
      throwPhase: this.throwPhase, throwProg: this.throwProg, throwType: this.throwType,
      energyFull: this.energy >= BALANCE.maxEnergy,
    };
  }
}

/* =====================================================================
 * PROYEKTIL (Crescent Slash milik Kaze)
 * ===================================================================== */
export class Projectile {
  constructor(owner, move) {
    const p = move.projectile;
    this.owner = owner;
    this.move = move;
    this.dir = owner.facing;
    this.x = owner.x + owner.facing * p.offsetX;
    this.y = owner.y + p.y;
    this.w = p.w;
    this.h = p.h;
    this.vx = owner.facing * p.speed;
    this.life = p.life;
    this.age = 0;
    this.dead = false;
  }

  getBox() { return { x: this.x - this.w / 2, y: this.y - this.h / 2, w: this.w, h: this.h }; }

  update(target, world) {
    this.x += this.vx;
    this.age++;
    if (--this.life <= 0 || this.x < -30 || this.x > STAGE.width + 30) { this.dead = true; return; }
    if (!target.isInvulnerable() && rectsOverlap(this.getBox(), target.getHurtbox())) {
      resolveHit(this.owner, target, this.move, { x: this.x + this.dir * this.w / 2, y: this.y }, world, this.dir, true);
      this.owner.hitConnected = true;
      this.dead = true;
    }
  }
}

/* =====================================================================
 * PENYELESAIAN HIT / SUPER ARMOR / BLOCK / GUARD BREAK
 * ===================================================================== */
function overlapCenter(a, b) {
  const x1 = Math.max(a.x, b.x), x2 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y, b.y), y2 = Math.min(a.y + a.h, b.y + b.h);
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

export function resolveHit(attacker, defender, move, point, world, dir, isLast) {
  const heavy = !move.light;
  const kb = isLast && move.finalKnockback ? move.finalKnockback : move.knockback;

  /* ---- 0. SUPER ARMOR TERBATAS (Titan-X akhir startup Overload Crusher) ----
   * Menahan interupsi dari 1 serangan ringan (damage tetap diterima).
   * TIDAK melindungi dari Grab maupun Unblockable lain. */
  const defMult = 1 - defender.effectiveDefense() / 100;

  if (defender.hasSuperArmor() && move.light && !move.unblockable && !move.isGrab) {
    defender.armorHitsLeft--;
    const dmg = Math.max(1, Math.round(move.damage * defMult));
    defender.hp = Math.max(0, defender.hp - dmg);
    defender.ghostDelay = 20;
    defender.armorFlash = 8;
    attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain);
    defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + dmg * BALANCE.energyOnHurtRatio);
    world.hitstop = Math.max(world.hitstop, 4);
    world.emit('armorHit', { attacker, defender, move, point, dir, damage: dmg });
    if (defender.hp <= 0) {
      defender.startKO(dir);
      world.emit('ko', { loser: defender, winner: attacker, dir });
    }
    return;
  }

  /* ---- 1. GUARD BREAK: Unblockable mengenai lawan yang sedang menangkis ---- */
  if (move.unblockable && defender.isGuarding()) {
    const dmg = Math.max(1, Math.round(move.damage * defMult));
    defender.hp = Math.max(0, defender.hp - dmg);
    defender.ghostDelay = 30;
    defender.comboTaken++;
    defender.hitFlash = 8;
    if (move.defBreakAmount > 0 && move.defBreakFrames > 0) {
      defender.applyDefenseBreak(move.defBreakAmount, move.defBreakFrames);
      world.emit('defenseBreak', { attacker, defender, move, amount: move.defBreakAmount, frames: move.defBreakFrames });
    }
    attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain + (move.bonusEnergy || 0));
    attacker.comboHits = defender.comboTaken;
    attacker.comboTimer = 80;
    world.hitstop = Math.max(world.hitstop, Math.max(14, move.hitstop));

    if (defender.hp <= 0) {
      defender.startKO(dir);
      world.emit('guardbreak', { attacker, defender, move, point, dir, damage: dmg });
      world.emit('ko', { loser: defender, winner: attacker, dir });
      return;
    }
    if (move.knockdown) {
      defender.startKnockdown(dir, move.guardBreakKnockback);
    } else {
      defender.interruptForStun();
      defender.setState(STATE.GUARD_BREAK);
      defender.stun = move.guardBreakStun;
      defender.vx = dir * move.guardBreakKnockback;
      defender.vy = -3.0;
      defender.onGround = false;
    }
    world.emit('guardbreak', { attacker, defender, move, point, dir, damage: dmg });
    return;
  }

  /* ---- 2. DITANGKIS: damage berkurang 85% (chip), korban terdorong sedikit ---- */
  if (defender.canBlockMove(move)) {
    const rate = move.light ? 0 : (move.isSpecial ? BALANCE.specialChipRate : BALANCE.chipRate);
    const dmg = rate > 0 ? Math.max(1, Math.round(move.damage * defMult * rate)) : 0;
    defender.hp = Math.max(1, defender.hp - dmg);
    defender.ghostDelay = 20;
    defender.interruptForStun();
    defender.setState(STATE.BLOCKSTUN);
    defender.stun = move.blockstun;
    defender.vx = dir * kb * 0.75;
    attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain * BALANCE.blockEnergyRatio);
    defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + Math.max(1, dmg) * 0.5);
    world.hitstop = Math.max(world.hitstop, Math.ceil(move.hitstop * 0.6));
    world.emit('block', { attacker, defender, move, point, dir, damage: dmg });
    return;
  }

  /* ---- 3. KENA: damage penuh dengan Defense & scaling kombo ---- */
  const scale = Math.max(BALANCE.comboMinScale, 1 - defender.comboTaken * BALANCE.comboDamageDecay);
  const dmg = Math.max(1, Math.round(move.damage * scale * defMult));
  defender.hp = Math.max(0, defender.hp - dmg);
  defender.ghostDelay = 28;
  defender.comboTaken++;
  defender.hitFlash = 4;

  if (move.unblockable && move.defBreakAmount > 0 && move.defBreakFrames > 0) {
    defender.applyDefenseBreak(move.defBreakAmount, move.defBreakFrames);
    world.emit('defenseBreak', { attacker, defender, move, amount: move.defBreakAmount, frames: move.defBreakFrames });
  }

  attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain + (move.bonusEnergy || 0));
  defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + dmg * BALANCE.energyOnHurtRatio);
  attacker.comboHits = defender.comboTaken;
  attacker.comboTimer = 80;
  world.hitstop = Math.max(world.hitstop, move.hitstop);

  if (defender.hp <= 0) {
    defender.startKO(dir);
    world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy });
    world.emit('ko', { loser: defender, winner: attacker, dir });
    return;
  }

  if (move.knockdown) {
    defender.startKnockdown(dir, kb);
  } else {
    defender.interruptForStun();
    defender.setState(STATE.HITSTUN);
    defender.stun = Math.max(8, move.hitstun - (defender.comboTaken - 1) * BALANCE.comboStunDecay);
    defender.vx = dir * kb;
    if (!defender.onGround) defender.vy = Math.min(defender.vy, -2.2);
  }

  world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy });
}

/** Apakah `me` sedang diancam serangan/proyektil lawan? (memicu pose BLOCK) */
export function isThreatened(me, opp, projectiles) {
  if (opp && opp.isAttacking()) {
    const ph = opp.phase();
    if (ph !== 'recovery') {
      const m = opp.move;
      const reach = m.beam || m.projectile ? 999 : m.attackRange + 24;
      if (Math.abs(opp.x - me.x) < reach) return true;
    }
  }
  for (const p of projectiles) {
    if (p.owner !== me && Math.sign(p.vx) === Math.sign(me.x - p.x) && Math.abs(me.x - p.x) < 120) return true;
  }
  return false;
}

/**
 * Dorong dua petarung agar tidak saling menumpuk (pushbox).
 * Tidak berlaku saat sedang melompat di atas kepala lawan atau dalam animasi bantingan.
 */
export function separateFighters(a, b) {
  if (a.state === STATE.THROW_HOLD || b.state === STATE.THROW_HOLD) return;
  const ha = a.getHurtbox(), hb = b.getHurtbox();
  const overlapY = a.y > hb.y && b.y > ha.y;
  if (!overlapY) return;
  const minDist = (a.data.body.pushWidth + b.data.body.pushWidth) / 2;
  let dx = b.x - a.x;
  if (Math.abs(dx) >= minDist) return;
  const dir = dx === 0 ? -a.facing : Math.sign(dx);
  const push = (minDist - Math.abs(dx));
  a.x -= dir * push / 2;
  b.x += dir * push / 2;
  a.x = clampX(a.x);
  b.x = clampX(b.x);
  dx = b.x - a.x;
  if (Math.abs(dx) < minDist) {
    if (a.x <= STAGE.wallLeft || a.x >= STAGE.wallRight) b.x = a.x + dir * minDist;
    else a.x = b.x - dir * minDist;
    a.x = clampX(a.x);
    b.x = clampX(b.x);
  }
}

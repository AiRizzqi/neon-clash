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

import { BALANCE, getCharPalette } from '../data/characters.js';
import { CHARACTER_MODES, MODE_BALANCE, getModeConfig } from './characterModes.js';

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
  AIR_JUGGLE: 'AIR_JUGGLE',               // korban diluncurkan ke udara, bisa disambung air combo (maks 5 hit)
  KNOCKDOWN: 'KNOCKDOWN',                 // terjatuh ke lantai (Crescent Sweep / Throw Impact / akhir juggle)
  TECH_ROLL: 'TECH_ROLL',                 // berguling melewati lawan saat bangkit dari knockdown (24 frame)
  MODE_ACTIVATE: 'MODE_ACTIVATE',         // animasi aktivasi Character Mode singkat (tombol T)
  MODE_EXIT: 'MODE_EXIT',                 // recovery keluar stance (mis. Phantom Stance Kaze)
  PHANTOM_STEP: 'PHANTOM_STEP',           // dash khusus Kaze saat Phantom Stance
  AIR_DASH: 'AIR_DASH',                   // 1 Air Dash tambahan Sora saat Flow State
  FINISHER: 'FINISHER',                   // koreografi Cinematic Finisher saat K.O.
  INTRO: 'INTRO',                         // animasi masuk khas karakter di awal ronde 1
  WALL_SPLAT: 'WALL_SPLAT',               // menempel sesaat di dinding akibat serangan berat (durasi terbatas)
  BURST: 'BURST',                         // Burst Escape (Combo Breaker 70 energi, 0 damage)
  CLASH_RECOIL: 'CLASH_RECOIL',           // dorongan mundur singkat akibat Clash dua serangan
  THROW_HOLD: 'THROW_HOLD',               // penyerang menangkap target & membanting
  THROW_BREAK_WINDOW: 'THROW_BREAK_WINDOW', // korban punya 0.20 detik (12 frame) tekan J untuk lepas
  THROWN: 'THROWN',                       // korban sedang dibanting sebelum THROW_IMPACT
  KO: 'KO',
  WIN: 'WIN',
  DEFEAT: 'DEFEAT',                       // pose kekalahan unik karakter (saat kalah Time Up)
};

const GROUND_FREE = new Set([STATE.IDLE, STATE.WALK, STATE.CROUCH, STATE.BLOCK]);
const STUN_STATES = new Set([STATE.HITSTUN, STATE.BLOCKSTUN, STATE.GUARD_BREAK, STATE.WALL_SPLAT]);
const GRAB_IMMUNE = new Set([STATE.KO, STATE.DEFEAT, STATE.INTRO, STATE.KNOCKDOWN, STATE.AIR_JUGGLE, STATE.THROW_HOLD, STATE.THROW_BREAK_WINDOW, STATE.THROWN, STATE.FINISHER, STATE.BURST]);
const NORMALS = new Set(['sPunch', 'sKick', 'cPunch', 'cKick']);
const PRESS_KEYS = ['jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'special', 'grab', 'mode', 'burst'];

/** Peta moveKey -> token langkah Signature Combo (J, K, SK, U, SU). */
const MOVE_TOKEN = {
  sPunch: 'J', aPunch: 'J', phantomQuick: 'J',
  sKick: 'K', aKick: 'K', phantomThrust: 'K',
  cKick: 'SK',
  style: 'U',
  launcher: 'SU',
};

/** Mencari combo yang persis cocok dengan rangkaian token `chain`. */
function matchSignatureCombo(data, chain) {
  const list = data.signatureCombos;
  if (!list || chain.length < 2) return null;
  for (const c of list) {
    if (c.steps.length === chain.length && c.steps.every((t, i) => t === chain[i])) return c;
  }
  return null;
}

/** Mengembalikan daftar token langkah berikutnya yang valid untuk memperpanjang `chain`. */
function nextSignatureTokens(data, chain) {
  const list = data.signatureCombos;
  if (!list || chain.length === 0) return [];
  const out = [];
  for (const c of list) {
    if (c.steps.length > chain.length && chain.every((t, i) => c.steps[i] === t)) {
      const next = c.steps[chain.length];
      if (!out.includes(next)) out.push(next);
    }
  }
  return out;
}

/** Memilih moveKey berikutnya dari input buffer bila membentuk langkah Signature Combo valid. */
function pickBufferedSigMove(data, chain, buf, down, onGround) {
  const nexts = nextSignatureTokens(data, chain);
  if (!nexts.length) return null;
  // Cek langkah komposit (S+U, S+K) terlebih dulu agar tidak tertelan oleh U / K biasa
  if (onGround && down && buf.style > 0 && nexts.includes('SU')) return 'launcher';
  if (onGround && down && buf.kick > 0 && nexts.includes('SK')) return 'cKick';
  if (onGround && !down && buf.style > 0 && nexts.includes('U')) return 'style';
  if (buf.kick > 0 && nexts.includes('K')) return onGround ? 'sKick' : 'aKick';
  if (buf.punch > 0 && nexts.includes('J')) return onGround ? 'sPunch' : 'aPunch';
  return null;
}

/** Input kosong (dipakai saat intro / ronde selesai). */
export const EMPTY_INPUT = Object.freeze({
  left: false, right: false, down: false, leftPressed: false, rightPressed: false,
  jump: false, dash: false, punch: false, kick: false, style: false, unblock: false, special: false, grab: false, mode: false, burst: false,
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
  constructor(data, slot, paletteIndex = 0) {
    this.data = data;     // data karakter dari characters.js (tidak dimutasi)
    this.slot = slot;     // 0 = pemain 1, 1 = pemain 2
    this.name = data.name;
    this.paletteIndex = 0;
    this.palette = null;
    this.colors = data.colors;
    this.setPalette(paletteIndex);
    this.reset(0, 1);
  }

  /** Menerapkan palet warna alternatif (Palette Swap) tanpa mengubah desain atau stat. */
  setPalette(idx = 0) {
    const list = this.data.palettes || [this.data.colors];
    this.paletteIndex = ((idx % list.length) + list.length) % list.length;
    this.palette = getCharPalette(this.data, this.paletteIndex);
    this.colors = this.palette;
  }

  /** Mengembalikan petarung ke kondisi awal ronde (opsi startHp untuk Survival & maxHpOverride untuk Boss). */
  reset(x, facing, startHp = null, maxHpOverride = null) {
    this.x = x;
    this.y = STAGE.floorY;
    this.vx = 0;
    this.vy = 0;
    this.facing = facing;       // 1 = menghadap kanan, -1 = kiri
    this.onGround = true;

    this.maxHp = maxHpOverride || this.data.stats.hp;
    this.hp = startHp !== null ? Math.max(1, Math.min(this.maxHp, Math.round(startHp))) : this.maxHp;
    this.hpGhost = this.hp;     // bar kuning yang menyusut perlahan
    this.ghostDelay = 0;
    this.energy = 0;
    this.lastFrameData = null;  // info frame data terakhir untuk Training Mode 2.0

    this.state = STATE.IDLE;
    this.stateFrame = 0;
    this.tick = 0;
    this.attackSeq = 0;         // penghitung serangan untuk variasi animasi kiri/kanan bergantian
    this.attackAlt = 0;         // 0 atau 1 — dipakai renderer untuk memvariasikan gerakan
    this.clearMove();

    this.stun = 0;
    this.skipStunTick = false;  // konsistensi hitstun 100% identik di frame genap/ganjil
    this.lastUpdatedTick = -1;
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
    this.airAttackUsed = false; // satu serangan udara per lompatan (boleh aPunch -> aKick saat air juggle)
    this.airKickUsed = false;

    // Sistem Air Juggle (maksimal 5 hit termasuk Launcher)
    this.juggleHits = 0;        // jumlah hit dalam rangkaian juggle saat ini
    this.juggleLimitHit = false;
    this.juggleAirFrames = 0;   // pengaman agar korban mustahil melayang selamanya

    // Sistem Tech Roll (maks 1x per knockdown, durasi 24 frame, maks 55 px)
    this.techRollUsed = false;
    this.techRollFrame = 0;
    this.techRollDir = 1;       // +1 kanan, -1 kiri
    this.techRollDist = 0;      // jarak tempuh kumulatif pada roll saat ini
    this.lastRollDir = 0;       // petunjuk arah keluar pushbox bila tepat overlap setelah roll

    // Sistem Perfect Parry & Counter Hit
    this.parryWindow = 0;       // sisa jendela Perfect Parry (maks 4 frame dari input mundur baru)
    this.parryCd = 0;           // jeda singkat anti-spam Perfect Parry
    this.parryFlash = 0;        // durasi efek visual perisai cyan pada karakter
    this.counterFlash = 0;      // durasi kilatan khusus saat terkena Counter Hit
    this.prevHoldBack = false;  // untuk deteksi edge-trigger arah mundur (pemain & AI)

    // Sistem Signature Combo (manual hit-confirm + anti-infinite)
    this.sigChain = [];         // token langkah yang benar-benar mengenai dalam combo aktif
    this.sigCancelUsed = 0;     // jumlah cancel terpakai dalam combo aktif (maks 4)
    this.sigActiveStep = false; // true bila serangan saat ini berasal dari hit-confirm chain
    this.sigFinisher = false;   // true bila serangan saat ini memicu finisher Signature Combo
    this.sigFinisherFlash = 0;  // durasi kilau finisher pada karakter
    this.cleanHit = false;      // true HANYA bila serangan benar-benar kena (bukan block/parry)

    // Sistem Character Evolution Mode (NEON CLASH 2.0)
    this.modeCfg = getModeConfig(this.data.id);
    this.modeMeter = 0;         // 0..100, reset setiap ronde
    this.modeActive = false;
    this.modeTimer = 0;
    this.modeMaxTimer = this.modeCfg.duration;
    this.modeLag = 0;
    this.modeDisabled = false;  // opsi Training Mode (ON/OFF)
    this.reversalWindow = 0;    // jendela input Unique Defense Reversal
    this.phantomStepFrame = 0;
    this.phantomStepDir = 1;
    this.phantomStepDist = 0;
    this.airDashLeft = 0;
    this.airDashDir = 1;
    this.airDashUsed = false;
    this.dodgeMeterCd = 0;
    this.recentDodgeTimer = 0;  // jendela singkat setelah dash/air-dash untuk deteksi evade Sora
    this.finisherId = null;
    this.finisherFrame = 0;
    this.lastHitHeavy = false;  // untuk variasi reaksi tubuh light vs heavy hit
    this.juggleHitSeq = 0;      // variasi reaksi tubuh tiap hit air juggle
    this.kdTotal = BALANCE.knockdownGroundFrames;

    // Sistem NEON CLASH 4.0 (Wall Interaction, Burst Escape, Push Block, Delayed Wake-Up, Intro)
    this.wallBounceUsed = false;  // maks 1 Wall Bounce per combo (reset saat comboTaken = 0)
    this.wallSplatUsed = false;   // maks 1 Wall Splat per combo
    this.burstCd = 0;             // cooldown Burst Escape (360 frame)
    this.burstTimer = 0;
    this.pushBlockCd = 0;         // cooldown Push Block
    this.pushBlocked = 0;         // frame dorongan mundur akibat Push Block lawan
    this.delayWakeUsed = 0;       // total frame Delayed Wake-Up terpakai pada knockdown saat ini
    this.delayWakeNotified = false;
    this.clashRecoil = 0;
    this.introFrame = 0;
    this.winFrame = 0;
    this.bossTelegraph = 0;       // penanda visual peringatan serangan besar Boss Battle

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
    this.cleanHit = false;
    this.sigActiveStep = false;
    this.sigFinisher = false;
    this.projSpawned = false;
    this.launched = false;
    this.activeNow = false;
    this.armorHitsLeft = 0;
  }

  /** Reset status rantai Signature Combo (bila combo putus / meleset / diblok). */
  resetSigChain() {
    this.sigChain = [];
    this.sigCancelUsed = 0;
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

  /** Defense efektif saat ini (termasuk penalti Phantom Stance / bonus Reactor Mode, tidak pernah negatif). */
  effectiveDefense() {
    const base = this.data.stats.defense || 0;
    const modeDelta = this.modeActive ? (this.modeCfg.defenseDelta || 0) : 0;
    const red = this.defBreakTimer > 0 ? this.defBreakAmount : 0;
    return Math.max(0, base + modeDelta - red);
  }

  /** Menambah Mode Meter karakter (dibatasi 0..100, tidak bertambah saat mode sudah aktif). */
  addModeMeter(amount) {
    if (amount <= 0 || this.modeActive || this.modeDisabled) return;
    this.modeMeter = Math.min(MODE_BALANCE.maxMeter, this.modeMeter + amount);
  }

  /** Mengaktifkan Character Mode eksklusif (tombol T). */
  activateMode(world) {
    this.buf.mode = 0;
    this.modeMeter = 0;
    this.modeActive = true;
    this.modeTimer = this.modeCfg.duration;
    this.modeMaxTimer = this.modeCfg.duration;
    this.modeLag = this.modeCfg.activateFrames;
    this.vx = 0;
    this.setState(STATE.MODE_ACTIVATE);
    world.emit('modeActivate', { fighter: this, mode: this.modeCfg });
  }

  /** Mengakhiri Character Mode (otomatis saat durasi habis atau manual keluar stance). */
  exitMode(world, withRecovery = true) {
    if (!this.modeActive) return;
    this.modeActive = false;
    this.modeTimer = 0;
    world.emit('modeEnd', { fighter: this, mode: this.modeCfg });
    if (withRecovery && this.modeCfg.exitFrames > 0 && GROUND_FREE.has(this.state)) {
      this.modeLag = this.modeCfg.exitFrames;
      this.vx = 0;
      this.setState(STATE.MODE_EXIT);
    }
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
    this.lastUpdatedTick = world.tick ?? this.tick;
    this.stateFrame++;
    if (this.hitFlash > 0) this.hitFlash--;
    if (this.armorFlash > 0) this.armorFlash--;
    if (this.parryFlash > 0) this.parryFlash--;
    if (this.counterFlash > 0) this.counterFlash--;
    if (this.sigFinisherFlash > 0) this.sigFinisherFlash--;
    if (this.parryWindow > 0) this.parryWindow--;
    if (this.parryCd > 0) this.parryCd--;
    if (this.reversalWindow > 0) this.reversalWindow--;
    if (this.dodgeMeterCd > 0) this.dodgeMeterCd--;
    if (this.recentDodgeTimer > 0) this.recentDodgeTimer--;
    if (this.dashCd > 0) this.dashCd--;
    if (this.unblockCd > 0) this.unblockCd--;
    if (this.grabCd > 0) this.grabCd--;
    if (this.burstCd > 0) this.burstCd--;
    if (this.pushBlockCd > 0) this.pushBlockCd--;
    if (this.pushBlocked > 0) this.pushBlocked--;
    if (this.bossTelegraph > 0) this.bossTelegraph--;
    if (this.invuln > 0) this.invuln--;
    // Timer durasi Character Mode (fixed timestep 60 FPS)
    if (this.modeActive && this.state !== STATE.FINISHER && this.state !== STATE.KO) {
      if (--this.modeTimer <= 0) this.exitMode(world, true);
    }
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
      case STATE.INTRO:
        this.introFrame++;
        this.vx = 0;
        break;
      case STATE.KO:
        this.koFrame++;
        if (this.onGround) this.vx *= 0.85;
        break;
      case STATE.DEFEAT:
        if (this.onGround) this.vx *= 0.82;
        break;
      case STATE.WIN:
        this.winFrame++;
        this.vx *= 0.8;
        break;
      case STATE.BURST:
        if (this.onGround) this.vx *= 0.78;
        if (--this.burstTimer <= 0) this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
        break;
      case STATE.CLASH_RECOIL:
        if (this.onGround) this.vx *= 0.82;
        if (--this.clashRecoil <= 0) this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
        break;
      case STATE.THROW_HOLD:
        this.updateThrowHold(world);
        return; // posisi diatur langsung oleh animasi bantingan
      case STATE.THROW_BREAK_WINDOW:
      case STATE.THROWN:
        // Dikendalikan oleh penyerang (THROW_HOLD); hanya terima input segar J di readInput()
        return;
      case STATE.KNOCKDOWN:
        this.updateKnockdown(opp, world);
        break;
      case STATE.FINISHER:
        return; // koreografi diatur penuh oleh FinisherDirector
      case STATE.MODE_ACTIVATE:
      case STATE.MODE_EXIT:
        this.vx *= 0.7;
        if (--this.modeLag <= 0) this.setState(STATE.IDLE);
        break;
      case STATE.PHANTOM_STEP:
        this.updatePhantomStep(opp, world);
        break;
      case STATE.AIR_DASH:
        this.updateAirDash(opp);
        break;
      case STATE.TECH_ROLL:
        this.updateTechRoll(opp, world);
        break;
      case STATE.AIR_JUGGLE:
        if (this.tryBurstEscape(opp, world)) break;
        this.updateAirJuggle();
        break;
      case STATE.WALL_SPLAT:
        if (this.tryBurstEscape(opp, world)) break;
        this.vx = 0;
        this.vy = 0;
        if (--this.stun <= 0) {
          this.comboTaken = 0;
          this.wallBounceUsed = false;
          this.wallSplatUsed = false;
          this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
        }
        break;
      case STATE.HITSTUN:
        if (this.tryBurstEscape(opp, world)) break;
        this.updateStun();
        break;
      case STATE.BLOCKSTUN:
        if (this.tryPushBlock(opp, world)) break;
        this.updateStun();
        break;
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
    // Saat THROW_BREAK_WINDOW, tahan flag freshPunch sampai updateThrowHold() memeriksanya
    // agar urutan update bergantian P1/P2 tidak pernah melewatkan input Throw Break!
    if (this.state === STATE.THROW_BREAK_WINDOW) {
      if (pNow && !this.prevPunch) this.freshPunch = true;
    } else {
      this.freshPunch = pNow && !this.prevPunch;
    }
    this.prevPunch = pNow;
    this.input = input;
    const back = this.facing > 0 ? input.left : input.right;
    const fwd = this.facing > 0 ? input.right : input.left;
    const backNow = back && !fwd;
    // Edge-trigger input mundur baru: hanya memicu jendela Perfect Parry (4 frame) saat baru ditekan,
    // TIDAK bisa dipicu hanya dengan menahan block terus-menerus, dan dibatasi cooldown anti-spam.
    const edgeBack = (this.facing > 0 ? !!input.leftPressed : !!input.rightPressed) && !fwd;
    const freshBack = edgeBack || (backNow && !this.prevHoldBack);
    this.prevHoldBack = backNow;
    this.holdBack = backNow;

    if (freshBack && backNow && this.onGround && GROUND_FREE.has(this.state) && this.parryCd <= 0) {
      this.parryWindow = BALANCE.parryWindow;
      this.parryCd = BALANCE.parryCooldown;
    } else if (!backNow || !GROUND_FREE.has(this.state)) {
      this.parryWindow = 0;
    }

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
    // Jika lawan sudah keluar dari kombo (tidak HITSTUN / AIR_JUGGLE), reset rantai Signature Combo
    if (this.sigChain.length > 0 && opp && opp.state !== STATE.HITSTUN && opp.state !== STATE.AIR_JUGGLE) {
      this.resetSigChain();
    }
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
      const modeWalk = this.modeActive ? (this.modeCfg.walkMul || 1) : 1;
      this.vx = dir * s.walkSpeed * modeWalk * (isBack ? 0.85 : 1);
      this.walkDir = isBack ? -1 : 1;
      this.setStateIf(STATE.WALK);
      // Flow State Sora: jejak magenta saat meluncur di arena
      if (this.modeActive && this.data.id === 'sora' && this.tick % 4 === 0) this.pushAfterimage();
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
   *   Mode (T) > Special (L) > Unblockable (I/J+K) > Grab (O/G) > Reversal > Launcher/Style (U) > Kick (K) > Punch (J) > Dash > Jump
   */
  tryActions(world) {
    const b = this.buf, down = this.input.down;

    // --- Aktivasi / keluar Character Mode (tombol T) ---
    if (b.mode > 0) {
      if (this.modeActive && this.data.id === 'kaze') {
        b.mode = 0;
        this.exitMode(world, true); // Kaze dapat keluar Phantom Stance dengan recovery
        return true;
      }
      if (!this.modeActive && !this.modeDisabled && this.modeMeter >= MODE_BALANCE.maxMeter) {
        this.activateMode(world);
        return true;
      }
      b.mode = 0;
      world.emit('deny', { fighter: this });
    }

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
      // Kelemahan Phantom Stance Kaze: tidak dapat melakukan Grab selama stance aktif
      if (this.modeActive && this.modeCfg.allowGrab === false) {
        b.grab = 0;
        world.emit('deny', { fighter: this });
      } else if (this.grabCd <= 0) {
        this.startAttack('grab', world);
        return true;
      } else {
        b.grab = 0;
      }
    }

    // --- Unique Defense Reversal (manual input dalam reversalWindow setelah Parry / Dodge / Armor) ---
    if (this.reversalWindow > 0 && !down) {
      const id = this.data.id;
      const trigRev =
        (id === 'kaze' && (b.punch > 0 || b.style > 0)) ||
        (id === 'volt' && (b.punch > 0 || b.style > 0)) ||
        (id === 'sora' && (b.kick > 0 || b.style > 0)) ||
        (id === 'titan' && (b.style > 0 || b.punch > 0));
      if (trigRev) {
        this.reversalWindow = 0;
        this.startAttack('reversal', world);
        return true;
      }
    }

    // S + U di tanah = Launcher; U berdiri = Serangan Khas (Style)
    if (b.style > 0) { this.startAttack(down ? 'launcher' : 'style', world); return true; }
    // Saat Kaze berada dalam PHANTOM STANCE: J -> Quick Slash, K -> Phantom Thrust
    if (b.kick > 0) {
      const key = down ? 'cKick' : (this.modeActive && this.data.id === 'kaze' ? 'phantomThrust' : 'sKick');
      this.startAttack(key, world);
      return true;
    }
    if (b.punch > 0) {
      const key = down ? 'cPunch' : (this.modeActive && this.data.id === 'kaze' ? 'phantomQuick' : 'sPunch');
      this.startAttack(key, world);
      return true;
    }
    if (b.dash > 0 && this.dashCd <= 0) {
      // Saat Kaze berada dalam PHANTOM STANCE: Shift -> Phantom Step
      if (this.modeActive && this.data.id === 'kaze') this.startPhantomStep(world);
      else this.startDash(world);
      return true;
    }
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
    this.airKickUsed = false;
    this.airDashUsed = false;
    this.setState(STATE.JUMP);
    world.emit('jump', { fighter: this });
  }

  /* ---------------- State: di udara ---------------- */
  updateAir(opp, world) {
    this.faceOpponent(opp);
    // Flow State Sora: 1 Air Dash tambahan per lompatan (tidak tanpa batas!)
    if (this.modeActive && this.data.id === 'sora' && !this.airDashUsed && this.buf.dash > 0) {
      this.startAirDash(world);
      return;
    }
    if (this.airAttackUsed) return;
    if (this.buf.kick > 0) this.startAttack('aKick', world);
    else if (this.buf.punch > 0) this.startAttack('aPunch', world);
  }

  /* ---------------- State: Air Dash (Sora Flow State, maks 1x per lompatan) ---------------- */
  startAirDash(world) {
    this.buf.dash = 0;
    this.airDashUsed = true;
    this.airDashDir = this.holdBack ? -this.facing : this.facing;
    this.airDashLeft = MODE_BALANCE.airDashDuration;
    this.recentDodgeTimer = 18;
    this.vy = -0.8;
    this.setState(STATE.AIR_DASH);
    this.pushAfterimage();
    world.emit('dash', { fighter: this, back: this.airDashDir !== this.facing, air: true });
  }

  updateAirDash(opp) {
    this.faceOpponent(opp);
    this.vx = this.airDashDir * MODE_BALANCE.airDashSpeed;
    this.vy = -0.15; // meluncur datar singkat di udara
    if (this.stateFrame % 2 === 0) this.pushAfterimage();
    if (--this.airDashLeft <= 0) {
      this.vx *= 0.45;
      this.setState(STATE.JUMP);
    }
  }

  /* ---------------- State: Phantom Step (Kaze Phantom Stance) ---------------- */
  startPhantomStep(world) {
    this.buf.dash = 0;
    this.phantomStepDir = this.holdBack ? -this.facing : this.facing;
    this.phantomStepFrame = 0;
    this.phantomStepDist = 0;
    this.dashCd = 24;
    this.invuln = MODE_BALANCE.phantomStepInvuln + 1; // hanya 4 frame awal (bukan invincibility penuh)
    this.setState(STATE.PHANTOM_STEP);
    this.pushAfterimage();
    world.emit('phantomStep', { fighter: this, dir: this.phantomStepDir });
  }

  /** Fase melewati pushbox lawan pada Phantom Step (frame 2..9). */
  isPhantomSteppingThrough() {
    return this.state === STATE.PHANTOM_STEP && this.phantomStepFrame >= 2 && this.phantomStepFrame < 10;
  }

  updatePhantomStep(opp, world) {
    const total = MODE_BALANCE.phantomStepDuration; // 14 frame (2 start, 8 step, 4 recovery)
    const f = this.phantomStepFrame;
    if (f < 2) {
      this.vx = 0;
    } else if (f < 10) {
      const remain = Math.max(0, MODE_BALANCE.phantomStepDist - this.phantomStepDist);
      const step = Math.min(MODE_BALANCE.phantomStepDist / 8, remain);
      this.vx = this.phantomStepDir * step;
      this.phantomStepDist += step;
      if (f % 2 === 0) this.pushAfterimage();
    } else {
      // Recovery 4 frame jika gagal / selesai
      this.vx = 0;
      this.faceOpponent(opp);
    }
    this.phantomStepFrame++;
    if (this.phantomStepFrame >= total) {
      this.vx = 0;
      this.faceOpponent(opp);
      this.setState(STATE.IDLE);
    }
  }

  /* ---------------- State: dash ---------------- */
  startDash(world) {
    const s = this.data.stats;
    this.buf.dash = 0;
    this.dashDir = this.holdBack ? -this.facing : this.facing;
    this.dashLeft = s.dashFrames;
    this.dashCd = s.dashFrames + s.dashCooldown;
    this.recentDodgeTimer = s.dashFrames + 8;
    if (this.dashDir !== this.facing) this.invuln = BALANCE.backDashInvuln;
    this.setState(STATE.DASH);
    this.pushAfterimage();
    world.emit('dash', { fighter: this, back: this.dashDir !== this.facing });
  }

  updateDash() {
    const s = this.data.stats;
    const isBack = this.dashDir !== this.facing;
    const modeMul = this.modeActive ? (this.modeCfg.dashMul || 1) : 1;
    this.vx = this.dashDir * s.dashSpeed * modeMul * (isBack ? 0.85 : 1);
    if (this.stateFrame % 2 === 0) this.pushAfterimage();
    if (--this.dashLeft <= 0) {
      this.vx *= 0.3;
      this.setState(STATE.IDLE);
    }
  }

  pushAfterimage() {
    this.afterimages.push({ ...this.getAnim(), life: 10, maxLife: 10 });
  }

  /* ---------------- State: stun, Burst Escape, Push Block & knockdown ---------------- */

  /**
   * FASE 3: BURST ESCAPE (Combo Breaker).
   * Kontrol: tombol B (P1) / NUM- atau \ (P2) ATAU kombinasi U + I bersamaan.
   * Hanya aktif saat sedang menerima combo (HITSTUN / AIR_JUGGLE / WALL_SPLAT),
   * butuh 70 energi, cooldown 6 detik, 0 damage, invuln terbatas 14 frame.
   */
  tryBurstEscape(opp, world) {
    const wantsBurst = this.buf.burst > 0 || (this.buf.style > 0 && this.buf.unblock > 0);
    if (!wantsBurst) return false;
    this.buf.burst = 0;
    if (this.buf.style > 0 && this.buf.unblock > 0) { this.buf.style = 0; this.buf.unblock = 0; }

    if (this.comboTaken < 1 || this.energy < BALANCE.burstCost || this.burstCd > 0) {
      world.emit('deny', { fighter: this });
      return false;
    }
    this.energy = Math.max(0, this.energy - BALANCE.burstCost);
    this.burstCd = BALANCE.burstCooldown;
    this.burstTimer = BALANCE.burstFrames;
    this.invuln = BALANCE.burstInvuln + 1; // invulnerability terbatas, TIDAK tanpa batas
    this.stun = 0;
    this.comboTaken = 0;
    this.juggleHits = 0;
    this.juggleLimitHit = false;
    this.juggleAirFrames = 0;
    this.wallBounceUsed = false;
    this.wallSplatUsed = false;
    this.vx = 0;
    if (!this.onGround) this.vy = -1.8;
    this.setState(STATE.BURST);

    // Dorong penyerang menjauh & hentikan rangkaian combo lawan (0 damage!)
    if (opp && opp.state !== STATE.KO && opp.state !== STATE.FINISHER) {
      const pushDir = opp.x >= this.x ? 1 : -1;
      opp.resetSigChain();
      if (Math.abs(opp.x - this.x) < 128) {
        if (opp.isAttacking()) opp.clearMove();
        opp.setState(STATE.CLASH_RECOIL);
        opp.clashRecoil = 14;
        opp.vx = pushDir * BALANCE.burstPush;
      }
    }
    world.hitstop = Math.max(world.hitstop, 8);
    world.emit('burstEscape', { fighter: this, opponent: opp });
    return true;
  }

  /**
   * FASE 4: PUSH BLOCK.
   * Saat menahan serangan (BLOCKSTUN), tekan Dash (Shift) dengan >= 25 energi
   * untuk mendorong lawan menjauh (0 damage, tidak membatalkan Grab/Unblockable).
   */
  tryPushBlock(opp, world) {
    if (this.buf.dash <= 0) return false;
    this.buf.dash = 0;
    if (this.energy < BALANCE.pushBlockCost || this.pushBlockCd > 0) {
      world.emit('deny', { fighter: this });
      return false;
    }
    this.energy = Math.max(0, this.energy - BALANCE.pushBlockCost);
    this.pushBlockCd = BALANCE.pushBlockCooldown;
    if (opp && opp.state !== STATE.KO && opp.state !== STATE.THROW_HOLD) {
      const away = opp.x >= this.x ? 1 : -1;
      if (Math.abs(opp.x - this.x) < 110) {
        opp.pushBlocked = 10; // cegah lunge serangan lawan menimpa dorongan Push Block
        opp.x = clampX(opp.x + away * 10);
        opp.vx = away * BALANCE.pushBlockForce;
        this.vx = -away * 2.0;
      }
    }
    world.hitstop = Math.max(world.hitstop, 4);
    world.emit('pushBlock', { fighter: this, opponent: opp });
    return false; // tetap menyelesaikan sisa blockstun secara adil
  }

  updateStun() {
    if (this.skipStunTick) {
      this.skipStunTick = false;
      return;
    }
    if (this.onGround) this.vx *= STAGE.friction;
    if (--this.stun <= 0) {
      if (this.state !== STATE.BLOCKSTUN) {
        this.comboTaken = 0;
        this.wallBounceUsed = false;
        this.wallSplatUsed = false;
      }
      this.setState(this.onGround ? STATE.IDLE : STATE.JUMP);
    }
  }

  startKnockdown(dir, kb, groundFrames = BALANCE.knockdownGroundFrames, vy = -3.4) {
    this.interruptForStun();
    this.juggleHits = 0;
    this.juggleLimitHit = false;
    this.juggleAirFrames = 0;
    this.techRollUsed = false; // reset izin Tech Roll untuk knockdown baru ini
    this.delayWakeUsed = 0;
    this.delayWakeNotified = false;
    this.setState(STATE.KNOCKDOWN);
    this.kdTimer = groundFrames;
    this.kdTotal = groundFrames;
    this.vx = dir * kb;
    this.vy = vy;
    this.onGround = false;
  }

  /** Memasuki / melanjutkan state AIR_JUGGLE dengan velocity Y negatif (tanpa teleportasi). */
  startAirJuggle(dir, vx, vy, isFirst) {
    this.interruptForStun();
    this.setState(STATE.AIR_JUGGLE);
    this.vx = dir * vx;
    this.vy = -vy;
    this.onGround = false;
    if (isFirst) {
      this.juggleHits = 1;
      this.juggleLimitHit = false;
      this.juggleAirFrames = 0;
    }
  }

  updateAirJuggle() {
    this.juggleAirFrames++;
    // Setiap juggle hit menambah gravitasi ekstra -> korban makin cepat jatuh (anti infinite)
    if (this.juggleHits > 1) {
      this.vy += (this.juggleHits - 1) * BALANCE.juggleGravityStep;
    }
    this.vx *= 0.985;
    // Pengaman fail-safe: mustahil melayang selamanya
    if (this.juggleAirFrames > 180) this.vy = Math.max(this.vy, 3.0);
  }

  updateKnockdown(opp, world) {
    if (this.onGround) {
      this.vx *= 0.82;
      // Pemicu Tech Roll: tekan A + Shift atau D + Shift saat pemulihan knockdown (1x per knockdown)
      if (!this.techRollUsed && this.buf.dash > 0) {
        const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
        if (dir !== 0) {
          this.startTechRoll(dir, world);
          return;
        }
      }
      // FASE 4: DELAYED WAKE-UP — tahan S di lantai untuk menunda bangun hingga maks 24 frame (tanpa invuln ekstra)
      if (this.kdTimer <= 1 && this.input.down && this.delayWakeUsed < BALANCE.maxDelayWakeup) {
        this.delayWakeUsed++;
        this.kdTimer = 1;
        if (!this.delayWakeNotified) {
          this.delayWakeNotified = true;
          world.emit('delayedWakeup', { fighter: this });
        }
        return;
      }
      if (--this.kdTimer <= 0) {
        this.comboTaken = 0;
        this.juggleHits = 0;
        this.juggleLimitHit = false;
        this.juggleAirFrames = 0;
        this.wallBounceUsed = false;
        this.wallSplatUsed = false;
        this.techRollUsed = false;
        this.delayWakeUsed = 0;
        this.invuln = BALANCE.wakeupInvuln; // kebal singkat hanya saat bangun
        this.setState(STATE.IDLE);
      }
    }
  }

  /* ---------------- State: Tech Roll (24 frame: 4 startup / 14 roll / 6 recovery) ---------------- */
  startTechRoll(dir, world) {
    this.buf.dash = 0;
    this.clearMove();
    this.techRollUsed = true;                      // hanya 1x per knockdown
    this.techRollDir = dir;
    this.lastRollDir = dir;
    this.techRollFrame = 0;
    this.techRollDist = 0;
    this.kdTimer = 0;
    this.comboTaken = 0;
    this.vx = 0;
    this.vy = 0;
    this.y = STAGE.floorY;
    this.onGround = true;
    // +1 karena invuln-- berjalan di awal update() -> tepat 12 frame aktif (f = 0..11) kebal, f = 12..23 rentan
    this.invuln = BALANCE.techRollInvuln + 1;
    this.setState(STATE.TECH_ROLL);
    // Sora Flow Meter bertambah saat berhasil melakukan Tech Roll
    if (this.data.id === 'sora') this.addModeMeter(this.modeCfg.meterGain.techRoll || 0);
    world.emit('techRollStart', { fighter: this, dir });
  }

  /** Sedang dalam fase menembus pushbox lawan (startup + roll = 18 frame pertama). */
  isTechRollingThrough() {
    return this.state === STATE.TECH_ROLL &&
      this.techRollFrame < BALANCE.techRollStartup + BALANCE.techRollActive;
  }

  updateTechRoll(opp, world) {
    const su = BALANCE.techRollStartup;            // 4 frame
    const ac = BALANCE.techRollActive;             // 14 frame
    const total = su + ac + BALANCE.techRollRecovery; // 24 frame
    const f = this.techRollFrame;

    if (f < su) {
      // Fase Startup (frame 0..3): persiapan meringkuk
      this.vx = 0;
    } else if (f < su + ac) {
      // Fase Roll (frame 4..17): meluncur mulus, jarak total dibatasi maks 55 piksel (bukan teleportasi)
      const perFrame = BALANCE.techRollMaxDist / ac;
      const remain = Math.max(0, BALANCE.techRollMaxDist - this.techRollDist);
      const step = Math.min(perFrame, remain);
      this.vx = this.techRollDir * step;
      this.techRollDist += step;
      if (f % 3 === 0) this.pushAfterimage();
      if (f % 2 === 0) world.emit('techRollTrail', { fighter: this, dir: this.techRollDir });
    } else {
      // Fase Recovery (frame 18..23): bangkit ke posisi siap & menghadap lawan
      this.vx = 0;
      this.faceOpponent(opp);
    }

    this.techRollFrame++;
    if (this.techRollFrame >= total) {
      this.vx = 0;
      this.faceOpponent(opp);
      this.setState(STATE.IDLE);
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
    opp.freshPunch = false;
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
      // Titan-X Reactor Meter bertambah ketika Grab berhasil
      if (this.data.id === 'titan') this.addModeMeter(this.modeCfg.meterGain.grabSuccess || 0);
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

  /** Mengambil definisi jurus (termasuk jurus Phantom Stance & Unique Defense Reversal). */
  getMoveDef(key) {
    if (key === 'reversal') return this.modeCfg.reversalMove;
    if (key === 'phantomQuick') return this.modeCfg.stanceMoves?.sPunch || this.data.moves.sPunch;
    if (key === 'phantomThrust') return this.modeCfg.stanceMoves?.sKick || this.data.moves.sKick;
    return this.data.moves[key];
  }

  /* ---------------- State: menyerang ---------------- */
  startAttack(key, world, fromSigCancel = false) {
    const m = this.getMoveDef(key);
    const used = (key.endsWith('Punch') || key === 'phantomQuick') ? ['punch']
      : (key.endsWith('Kick') || key === 'phantomThrust') ? ['kick']
      : key === 'launcher' ? ['style']
      : key === 'reversal' ? ['punch', 'kick', 'style']
      : key === 'unblock' ? ['unblock', 'punch', 'kick'] : [key];
    for (const k of used) this.buf[k] = 0;
    if (key === 'aPunch' || key === 'aKick') this.airAttackUsed = true;
    if (key === 'aKick') this.airKickUsed = true;
    this.clearMove();
    this.move = m;
    this.moveKey = key;
    this.sigActiveStep = fromSigCancel;
    this.attackSeq++;
    this.attackAlt = this.attackSeq % 2; // variasi gerakan bergantian agar tidak monoton
    // Simpan snapshot frame data untuk panel Training Mode 2.0 (hanya baca, tidak mengubah mekanik)
    const onHitAdv = (m.hitstun || 0) - ((m.activeFrames || 1) + (m.recoveryFrames || 0) - 1);
    const onBlockAdv = (m.blockstun || 0) - ((m.activeFrames || 1) + (m.recoveryFrames || 0) - 1);
    this.lastFrameData = {
      name: m.name || m.label || key.toUpperCase(),
      startup: m.startupFrames || 0,
      active: m.activeFrames || 0,
      recovery: m.recoveryFrames || 0,
      onHit: onHitAdv,
      onBlock: onBlockAdv,
    };
    // Armor terbatas: Overload Crusher Titan-X ATAU serangan piston (style/launcher) saat Reactor Mode aktif
    const reactorPistonArmor = this.modeActive && this.data.id === 'titan' && (key === 'style' || key === 'launcher');
    this.armorHitsLeft = m.armorHits || (reactorPistonArmor ? (this.modeCfg.pistonArmorHits || 1) : 0);
    this.setState(STATE.ATTACK);

    // Saat melanjutkan Signature Combo lewat hit-confirm cancel (bukan berdiri sendiri),
    // percepat sebagian wind-up awal agar rantai combo benar-benar terhubung sesuai hitstun
    // tanpa mengubah frame data serangan mandiri maupun damage.
    if (fromSigCancel && m.startupFrames >= 6) {
      this.atkFrame = Math.floor(m.startupFrames * 0.52);
    }

    if (key === 'special') {
      this.energy = 0;
      world.emit('special', { fighter: this, move: m });
    } else if (key === 'unblock') {
      this.unblockCd = m.cooldown + m.startupFrames + m.activeFrames + m.recoveryFrames;
      this.energy = Math.max(0, this.energy - m.energyCost);
      world.emit('unblockCharge', { fighter: this, move: m });
    } else if (key === 'grab') {
      this.grabCd = m.cooldown;
    } else if (key === 'reversal') {
      world.emit('reversalStart', { fighter: this, move: m });
    }
  }

  /** Apakah Super Armor terbatas (Titan-X) sedang aktif? (Tidak pernah untuk semua serangan.) */
  hasSuperArmor() {
    if (!this.isAttacking() || this.armorHitsLeft <= 0) return false;
    if (this.moveKey === 'unblock' && this.move.armorStart > 0) {
      return this.atkFrame >= this.move.armorStart && this.atkFrame < this.move.startupFrames;
    }
    // Reactor Mode Titan-X: armor terbatas hanya pada fase startup style & launcher (bukan Grab/Unblockable)
    if (this.modeActive && this.data.id === 'titan' && (this.moveKey === 'style' || this.moveKey === 'launcher')) {
      return this.atkFrame >= 4 && this.atkFrame < this.move.startupFrames;
    }
    return false;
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
    // ditekan -> diubah menjadi Unblockable (tidak mengganggu langkah Signature Combo aktif).
    if (!this.sigActiveStep && NORMALS.has(this.moveKey) && f <= BALANCE.unblockComboWindow) {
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
      // Kaze Phantom Stance meter bertambah saat Phantom Feint sukses mengecoh di jarak dekat
      if (opp && Math.abs(opp.x - this.x) < 110) this.addModeMeter(this.modeCfg.meterGain.feint || 0);
      world.emit('feint', { fighter: this });
      return;
    }

    // --- gerak selama menyerang (lunge / dash pendek / rush / peluncuran) ---
    if (this.onGround) {
      if (this.pushBlocked > 0) {
        this.vx *= 0.88; // hormati dorongan mundur Push Block lawan
      } else if (m.rush && inActive) this.vx = this.facing * m.rush;
      else if (m.dashSpeed && inActive) {
        this.vx = this.facing * m.dashSpeed; // Kaze Phantom Pierce: dash pendek sambil menusuk
        if (f % 2 === 0) this.pushAfterimage();
      } else if (m.lunge && f >= su - 2 && f < su + ac) {
        // Langkah Signature Combo mendapat sedikit langkah maju ekstra agar tetap dalam jangkauan
        this.vx = this.facing * (m.lunge + (this.sigActiveStep ? 0.9 : 0));
      } else this.vx *= 0.75;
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
      } else if (this.rehit <= 0 && this.hitsDone < (m.hits || 1) && opp) {
        // FASE 1: CLASH SYSTEM — jika kedua hitbox aktif non-light/non-grab/non-unblockable bertabrakan
        if (checkClash(this, opp, world)) return;
        const hb = this.getHitbox(opp);
        const hurt = opp.getHurtbox();
        if (hb && rectsOverlap(hb, hurt)) {
          if (opp.isInvulnerable()) {
            // Perfect Dodge Sora: dash mundur invuln tepat menghindari hitbox serangan lawan
            if (opp.data.id === 'sora' && opp.state === STATE.DASH && opp.dodgeMeterCd <= 0) {
              opp.dodgeMeterCd = 24;
              opp.addModeMeter(opp.modeCfg.meterGain.perfectDodge || 0);
              opp.reversalWindow = MODE_BALANCE.reversalWindow; // buka Moonstep Counter!
              world.emit('perfectDodge', { defender: opp, attacker: this });
            }
          } else {
            // Cek apakah lawan juga memiliki hitbox melee aktif di frame SAMA persis (Simultaneous Trade adil 0 bias P1/P2)
            let tradeHit = null;
            const oppMove = opp.isAttacking() ? opp.move : null;
            if (oppMove && !oppMove.isGrab && !oppMove.projectile && !this.isInvulnerable() &&
                opp.rehit <= 0 && opp.hitsDone < (oppMove.hits || 1) &&
                opp.atkFrame >= oppMove.startupFrames && opp.atkFrame < oppMove.startupFrames + oppMove.activeFrames) {
              const prevAct = opp.activeNow;
              opp.activeNow = true;
              const oppHb = opp.getHitbox(this);
              opp.activeNow = prevAct;
              const myHurt = this.getHurtbox();
              if (oppHb && rectsOverlap(oppHb, myHurt)) {
                tradeHit = { move: oppMove, point: overlapCenter(oppHb, myHurt), dir: opp.facing };
              }
            }

            const point = overlapCenter(hb, hurt);
            const isLast = this.hitsDone + 1 >= (m.hits || 1);
            const outcome = resolveHit(this, opp, m, point, world, this.facing, isLast);
            this.hitsDone++;
            this.hitConnected = true;
            if (outcome === 'hit' || outcome === 'launch') this.cleanHit = true;
            this.rehit = m.rehit || 999;
            if (isLast && (m.hits || 1) > 1) this.endActive();

            // Selesaikan benturan simultan (Double Trade) bila kedua pemain saling mengenai pada frame yang sama
            if (tradeHit && !world.finisherActive) {
              const oppLast = opp.hitsDone + 1 >= (tradeHit.move.hits || 1);
              const tOut = resolveHit(opp, this, tradeHit.move, tradeHit.point, world, tradeHit.dir, oppLast);
              opp.hitsDone++;
              opp.hitConnected = true;
              if (tOut === 'hit' || tOut === 'launch') opp.cleanHit = true;
              opp.rehit = tradeHit.move.rehit || 999;
            }
          }
        }
      }
    }

    // Flow State Sora: tendangan (sKick / style) yang kena bersih dapat dilanjutkan lompat ke serangan udara
    if (this.modeActive && this.data.id === 'sora' && (this.moveKey === 'sKick' || this.moveKey === 'style') &&
        this.cleanHit && this.onGround && this.buf.jump > 0 && f >= su + ac - 1) {
      const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      this.clearMove();
      this.jump(dir || this.facing, world);
      return;
    }

    // --- SIGNATURE COMBO HIT-CONFIRM CANCEL (manual + input buffer + anti-infinite) ---
    // Hanya terbuka bila serangan BENAR-BENAR MENGENAI (cleanHit, bukan block/whiff),
    // lawan masih dalam kombo (HITSTUN / AIR_JUGGLE), dan batas cancel belum tercapai.
    if (this.cleanHit && this.sigCancelUsed < BALANCE.maxSigCancels &&
        opp && (opp.state === STATE.HITSTUN || opp.state === STATE.AIR_JUGGLE) &&
        f >= su + ac - 1 && f <= su + ac + BALANCE.sigCancelWindow) {
      const nextMove = pickBufferedSigMove(this.data, this.sigChain, this.buf, this.input.down, this.onGround);
      if (nextMove) {
        this.sigCancelUsed++;
        this.faceOpponent(opp);
        this.startAttack(nextMove, world, true);
        return;
      }
    }

    // Air Combo Cancel: di udara, bila aPunch mengenai korban AIR_JUGGLE, boleh sambung ke aKick (1x per lompatan)
    if (this.moveKey === 'aPunch' && !this.onGround && this.cleanHit && opp && opp.state === STATE.AIR_JUGGLE && this.buf.kick > 0 && !this.airKickUsed) {
      this.startAttack('aKick', world);
      return;
    }

    // Cancel: kalau serangan biasa/khas/launcher kena & energi penuh, boleh langsung lanjut ke Special
    if (this.moveKey !== 'special' && this.moveKey !== 'unblock' && !m.isGrab && this.onGround && this.cleanHit && this.buf.special > 0 && this.energy >= BALANCE.maxEnergy) {
      this.startAttack('special', world);
      return;
    }

    this.atkFrame++;
    // Pastikan activeNow langsung mati begitu melewati activeFrames (tanpa hitbox tertinggal di recovery)
    if (this.atkFrame >= su + ac) {
      // Sora mendapat Flow Meter bila berhasil menghindari serangan lawan di jarak dekat tanpa terkena hit
      if (this.activeNow && !this.hitConnected && opp && opp.data.id === 'sora' && opp.dodgeMeterCd <= 0 &&
          Math.abs(opp.x - this.x) < 120 && (!opp.onGround || opp.state === STATE.DASH || opp.state === STATE.AIR_DASH || opp.recentDodgeTimer > 0)) {
        opp.dodgeMeterCd = 24;
        opp.addModeMeter(opp.modeCfg.meterGain.evadeAttack || 0);
        if (opp.recentDodgeTimer > 0) opp.reversalWindow = MODE_BALANCE.reversalWindow;
      }
      this.activeNow = false;
    }
    if (this.atkFrame >= total) {
      if (!this.cleanHit) this.resetSigChain(); // serangan meleset/diblok -> putus rantai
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

    // Batas atas halus agar target yang diluncurkan saat melompat tidak keluar dari layar
    if (this.y < 58 && this.vy < 0) {
      this.y = 58;
      this.vy *= 0.35;
    }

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
      if ((STUN_STATES.has(this.state) || this.state === STATE.AIR_JUGGLE) && opp && opp.onGround) {
        opp.x = clampX(opp.x + (left ? 1 : -1) * Math.abs(this.vx) * 0.7);
      }
      this.vx *= 0.3;
    }
  }

  onLand(impact, world) {
    this.airDashUsed = false;
    if (this.state === STATE.JUMP || this.state === STATE.AIR_DASH) {
      this.vx = 0;
      this.setState(STATE.IDLE);
    } else if (this.state === STATE.AIR_JUGGLE) {
      // Korban air juggle jatuh ke lantai -> langsung masuk KNOCKDOWN singkat lalu bangun normal
      this.juggleHits = 0;
      this.juggleLimitHit = false;
      this.juggleAirFrames = 0;
      this.techRollUsed = false; // boleh Tech Roll 1x pada knockdown ini
      this.setState(STATE.KNOCKDOWN);
      this.kdTimer = Math.round(BALANCE.knockdownGroundFrames * 0.85);
      this.vx *= 0.5;
      if (impact > 3.2) {
        this.vy = -Math.min(2.4, impact * 0.24);
        this.onGround = false;
      }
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
    // Hurtbox rendah selama meringkuk/berguling; pada fase recovery (bangkit) kembali tinggi normal agar bisa dihukum
    const rollingLow = this.isTechRollingThrough();
    let h = (this.isCrouching() || rollingLow) ? b.crouchHeight : b.height;
    let y = this.y - h;
    if (!this.onGround && this.state !== STATE.KO && this.state !== STATE.KNOCKDOWN) {
      const tuck = Math.round(b.height * 0.16);
      h -= tuck;
    }
    return { x: this.x - b.width / 2, y, w: b.width, h };
  }

  /** Hitbox = area serangan. Hanya ada saat fase ACTIVE. */
  getHitbox(opp = null) {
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
    let y = this.y + m.hitY;
    let h = m.hitH;
    // Saat langkah lanjutan Signature Combo mengejar target AIR_JUGGLE dari tanah,
    // perluas jangkauan atas serangan agar rangkaian air combo (S+U > J > K > U) konsisten kena.
    if (this.sigActiveStep && opp && opp.state === STATE.AIR_JUGGLE && this.onGround) {
      y -= 42;
      h += 42;
    }
    return { x, y, w, h };
  }

  isInvulnerable() {
    return this.invuln > 0 || this.state === STATE.KO || this.state === STATE.DEFEAT || this.state === STATE.INTRO ||
      this.state === STATE.KNOCKDOWN || this.state === STATE.BURST ||
      this.state === STATE.THROW_HOLD || this.state === STATE.THROW_BREAK_WINDOW ||
      this.state === STATE.THROWN || this.state === STATE.FINISHER;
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

  /**
   * Perfect Parry aktif bila jendela 4 frame masih terbuka (dari input mundur BARU),
   * posisi tangkis valid, dan serangan BUKAN Grab maupun Unblockable.
   */
  canPerfectParry(move) {
    return this.parryWindow > 0 && this.canBlockMove(move);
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
    if (this.state === STATE.AIR_JUGGLE) return this.juggleHits;
    if (this.state === STATE.LANDING || this.state === STATE.PHANTOM_FEINT) return this.landLag;
    if (this.state === STATE.MODE_ACTIVATE || this.state === STATE.MODE_EXIT) return this.modeLag;
    if (this.state === STATE.PHANTOM_STEP) return Math.max(0, MODE_BALANCE.phantomStepDuration - this.phantomStepFrame);
    if (this.state === STATE.AIR_DASH) return this.airDashLeft;
    if (this.state === STATE.KNOCKDOWN) return this.kdTimer;
    if (this.state === STATE.TECH_ROLL) {
      return Math.max(0, BALANCE.techRollStartup + BALANCE.techRollActive + BALANCE.techRollRecovery - this.techRollFrame);
    }
    if (this.state === STATE.BURST) return this.burstTimer;
    if (this.state === STATE.CLASH_RECOIL) return this.clashRecoil;
    if (this.state === STATE.THROW_HOLD || this.state === STATE.THROW_BREAK_WINDOW) return this.throwTimer;
    if (this.state === STATE.DASH) return this.dashLeft;
    return this.stateFrame;
  }

  startKO(dir) {
    this.clearMove();
    this.clearThrow();
    this.juggleHits = 0;
    this.juggleLimitHit = false;
    this.juggleAirFrames = 0;
    this.modeActive = false;
    this.modeTimer = 0;
    this.reversalWindow = 0;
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
    this.resetSigChain();
    this.dashLeft = 0;
  }

  /**
   * Memproses hit-confirm Signature Combo tepat ketika serangan mengenai lawan.
   * Mengembalikan objek combo bila Signature Combo selesai (finisher!), atau null.
   */
  recordSignatureHit(move, defender) {
    const token = MOVE_TOKEN[move.key];
    if (!token) { this.resetSigChain(); return null; }
    // Jika ini hit pertama dari kombo baru, mulai rantai dari awal
    if (defender.comboTaken <= 1) {
      this.sigChain = [token];
      this.sigCancelUsed = 0;
      return null;
    }
    // Coba lanjutkan rantai saat ini; jika tidak lagi cocok dengan prefix combo mana pun, reset ke token terbaru
    const candidate = [...this.sigChain, token];
    const matched = matchSignatureCombo(this.data, candidate);
    const hasExtension = nextSignatureTokens(this.data, candidate).length > 0;
    if (matched) {
      this.sigFinisher = true;
      this.sigFinisherFlash = 18;
      // Pertahankan chain HANYA bila combo ini masih bisa berlanjut 1 langkah ke combo lebih panjang
      // (mis. Titan-X Titan Barrage S+U>J>K -> Overdrive Destruction S+U>J>K>U)
      if (hasExtension) this.sigChain = candidate;
      else this.resetSigChain();
      return { combo: matched, canExtend: hasExtension };
    }
    if (hasExtension) {
      this.sigChain = candidate;
    } else {
      this.sigChain = [token];
      this.sigCancelUsed = 0;
    }
    return null;
  }

  /** Cuplikan data animasi untuk renderer (juga dipakai afterimage). */
  getAnim() {
    return {
      state: this.state, frame: this.stateFrame, tick: this.tick,
      atkFrame: this.atkFrame, move: this.move, moveKey: this.moveKey, activeNow: this.activeNow,
      attackAlt: this.attackAlt, sigFinisher: this.sigFinisher,
      modeActive: this.modeActive, modeId: this.data.id,
      lastHitHeavy: this.lastHitHeavy, juggleHitSeq: this.juggleHitSeq,
      kdTimer: this.kdTimer, kdTotal: this.kdTotal,
      introFrame: this.introFrame, winFrame: this.winFrame,
      bossTelegraph: this.bossTelegraph,
      finisherId: this.finisherId, finisherFrame: this.finisherFrame,
      vx: this.vx, vy: this.vy, onGround: this.onGround,
      crouch: this.isCrouching(),
      walkDir: this.walkDir, dashRel: this.dashDir * this.facing,
      koFrame: this.koFrame, facing: this.facing, x: this.x, y: this.y,
      hitFlash: this.hitFlash, armorFlash: this.armorFlash,
      hasArmor: this.hasSuperArmor(),
      throwPhase: this.throwPhase, throwProg: this.throwProg, throwType: this.throwType,
      techRollFrame: this.techRollFrame, techRollDir: this.techRollDir,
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
  let kb = isLast && move.finalKnockback ? move.finalKnockback : move.knockback;
  // Reactor Mode Titan-X: serangan piston (style/launcher) memiliki knockback lebih kuat
  if (attacker.modeActive && attacker.data.id === 'titan' && (move.key === 'style' || move.key === 'launcher')) {
    kb *= attacker.modeCfg.heavyKnockbackMul || 1.22;
  }

  /* ---- 0. SUPER ARMOR TERBATAS (Titan-X akhir startup Overload Crusher / Reactor piston) ----
   * Menahan interupsi dari 1 serangan ringan (damage tetap diterima).
   * TIDAK melindungi dari Grab maupun Unblockable lain. */
  const defMult = 1 - defender.effectiveDefense() / 100;

  if (defender.hasSuperArmor() && move.light && !move.unblockable && !move.isGrab) {
    defender.armorHitsLeft--;
    const dmg = Math.max(1, Math.round(move.damage * defMult));
    defender.hp = Math.max(0, defender.hp - dmg);
    defender.ghostDelay = 20;
    defender.armorFlash = 8;
    // Titan-X: armor menyerap interupsi -> tambah Reactor Meter & buka Iron Counter!
    if (defender.data.id === 'titan') {
      defender.addModeMeter(defender.modeCfg.meterGain.armorAbsorb || 0);
      defender.reversalWindow = MODE_BALANCE.reversalWindow + 4;
    }
    attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain);
    defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + dmg * BALANCE.energyOnHurtRatio);
    world.hitstop = Math.max(world.hitstop, 4);
    world.emit('armorHit', { attacker, defender, move, point, dir, damage: dmg });
    if (defender.hp <= 0) {
      defender.startKO(dir);
      world.emit('ko', { loser: defender, winner: attacker, dir });
    }
    return 'armor';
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
    return 'guardbreak';
  }

  /* ---- 2a. PERFECT PARRY: 0 damage, blockstun minimal, buka peluang counterattack ---- */
  if (defender.canPerfectParry(move)) {
    defender.parryWindow = 0;
    defender.parryCd = Math.max(defender.parryCd, BALANCE.parryCooldown);
    defender.parryFlash = 14;
    defender.interruptForStun();
    defender.setState(STATE.BLOCKSTUN);
    // Blockstun jauh lebih singkat dari block biasa -> pemain langsung mendapat keuntungan frame untuk counterattack
    defender.stun = Math.max(BALANCE.parryMinBlockstun, Math.floor(move.blockstun * BALANCE.parryBlockstunRatio));
    defender.vx = dir * kb * 0.25;
    defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + BALANCE.parryEnergyGain);
    // Perfect Parry mengisi Mode Meter & membuka jendela Unique Defense Reversal
    defender.addModeMeter(defender.modeCfg.meterGain.perfectParry || 0);
    defender.reversalWindow = MODE_BALANCE.reversalWindow;
    attacker.resetSigChain(); // Parry memutus rantai Signature Combo
    world.hitstop = Math.max(world.hitstop, BALANCE.parryHitstop);
    world.emit('perfectParry', { attacker, defender, move, point, dir });
    return 'parry';
  }

  /* ---- 2b. DITANGKIS BIASA: damage berkurang 85% (chip), korban terdorong sedikit ---- */
  if (defender.canBlockMove(move)) {
    const overchargeGuard = attacker.modeActive && attacker.data.id === 'volt' && heavy;
    const baseRate = move.light ? 0 : (move.isSpecial ? BALANCE.specialChipRate : BALANCE.chipRate);
    const rate = baseRate > 0 ? baseRate + (overchargeGuard ? (attacker.modeCfg.extraGuardChip || 0) : 0) : 0;
    const dmg = rate > 0 ? Math.max(1, Math.round(move.damage * defMult * rate)) : 0;
    defender.hp = Math.max(1, defender.hp - dmg);
    defender.ghostDelay = 20;
    defender.interruptForStun();
    defender.setState(STATE.BLOCKSTUN);
    // Overcharge Volt: pukulan berat memberi tekanan guard (blockstun) lebih besar
    defender.stun = move.blockstun + (overchargeGuard ? (attacker.modeCfg.extraGuardStun || 0) : 0);
    defender.vx = dir * kb * 0.75;
    // Titan-X Reactor Meter bertambah saat berhasil menahan serangan
    if (defender.data.id === 'titan') defender.addModeMeter(defender.modeCfg.meterGain.block || 0);
    attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain * BALANCE.blockEnergyRatio);
    defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + Math.max(1, dmg) * 0.5);
    attacker.resetSigChain(); // Block memutus rantai Signature Combo (wajib benar-benar kena!)
    world.hitstop = Math.max(world.hitstop, Math.ceil(move.hitstop * 0.6));
    world.emit('block', { attacker, defender, move, point, dir, damage: dmg, overchargeGuard });
    return 'block';
  }

  /* ---- 3. KENA: cek Counter Hit (lawan di fase startup), Defense, & scaling kombo ---- */
  // Counter Hit hanya berlaku untuk serangan biasa/khas/launcher/spesial (BUKAN Grab atau Unblockable)
  const isCounterHit = !move.isGrab && !move.unblockable &&
    defender.isAttacking() && defender.phase() === 'startup';
  const chMult = isCounterHit ? BALANCE.counterHitDamageMult : 1;
  const scale = Math.max(BALANCE.comboMinScale, 1 - defender.comboTaken * BALANCE.comboDamageDecay);
  const dmg = Math.max(1, Math.round(move.damage * chMult * scale * defMult));
  defender.hp = Math.max(0, defender.hp - dmg);
  defender.ghostDelay = 28;
  defender.comboTaken++;
  defender.hitFlash = isCounterHit ? 6 : 4;
  if (isCounterHit) defender.counterFlash = 10;

  // Catat langkah Signature Combo (hanya saat serangan benar-benar kena!)
  const sigRes = attacker.recordSignatureHit(move, defender);
  const isSigFinisher = !!sigRes;
  const sigTerminal = !!(sigRes && !sigRes.canExtend && !move.isLauncher);
  defender.lastHitHeavy = heavy || isCounterHit || isSigFinisher;

  // --- Pengisian Character Mode Meter (HANYA dari hit yang berhasil, tidak pernah dari whiff!) ---
  const mg = attacker.modeCfg.meterGain || {};
  if (attacker.data.id === 'kaze' || attacker.data.id === 'volt') {
    attacker.addModeMeter(mg.hit || 0);
  } else if (attacker.data.id === 'titan' && heavy) {
    attacker.addModeMeter(mg.heavyHit || 0);
  }
  if (isCounterHit) attacker.addModeMeter(mg.counterHit || 0);
  if (isSigFinisher) attacker.addModeMeter(mg.signatureCombo || 0);
  if (defender.state === STATE.AIR_JUGGLE && attacker.data.id === 'sora') {
    attacker.addModeMeter(mg.airJuggleHit || 0);
  }

  if (move.unblockable && move.defBreakAmount > 0 && move.defBreakFrames > 0) {
    defender.applyDefenseBreak(move.defBreakAmount, move.defBreakFrames);
    world.emit('defenseBreak', { attacker, defender, move, amount: move.defBreakAmount, frames: move.defBreakFrames });
  }

  attacker.energy = Math.min(BALANCE.maxEnergy, attacker.energy + move.energyGain + (move.bonusEnergy || 0));
  defender.energy = Math.min(BALANCE.maxEnergy, defender.energy + dmg * BALANCE.energyOnHurtRatio);
  attacker.comboHits = defender.comboTaken;
  attacker.comboTimer = 80;
  world.hitstop = Math.max(
    world.hitstop,
    move.hitstop + (isCounterHit ? BALANCE.counterHitHitstop : 0) + (isSigFinisher ? BALANCE.sigFinisherHitstop : 0),
  );

  if (isSigFinisher) {
    world.emit('signatureCombo', {
      attacker, defender, combo: sigRes.combo, move, point, dir, canExtend: sigRes.canExtend,
    });
  }

  if (defender.hp <= 0) {
    // Cinematic Finisher: HANYA aktif bila serangan bermakna menyebabkan K.O. & belum ada Finisher aktif
    const canFinisher = !world.training && !world.finisherActive && attacker.onGround &&
      (move.isSpecial || move.unblockable || move.isLauncher || move.isReversal || move.key === 'style' || isSigFinisher);
    if (canFinisher) {
      world.emit('finisherKO', { attacker, defender, move, point, dir, damage: dmg });
      return 'hit';
    }
    defender.startKO(dir);
    world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy, counterHit: isCounterHit });
    world.emit('ko', { loser: defender, winner: attacker, dir });
    return 'hit';
  }

  const wasJuggled = defender.state === STATE.AIR_JUGGLE;
  if (wasJuggled) {
    // --- AIR JUGGLE LANJUTAN: batas maksimal 5 hit (termasuk Launcher) ---
    defender.juggleHits++;
    defender.juggleHitSeq++; // variasi animasi reaksi tiap hit udara
    if (defender.juggleHits >= BALANCE.maxJuggleHits || move.knockdown || sigTerminal) {
      defender.juggleLimitHit = true;
      defender.startKnockdown(dir, Math.max(3.6, kb * 0.9), BALANCE.juggleKnockdownFrames, Math.max(defender.vy, -1.6));
    } else {
      const rawPop = Math.max(1.8, BALANCE.juggleBasePop - (defender.juggleHits - 1) * BALANCE.jugglePopDecay);
      // Jurus multi-hit & langkah Signature Combo menjaga target di ketinggian nyaman agar tidak melayang terlalu tinggi
      const pop = (move.hits || 1) > 1 ? Math.max(1.4, rawPop * 0.55)
        : (attacker.sigActiveStep ? Math.max(1.8, rawPop * 0.72) : rawPop);
      const jvx = Math.min(2.4, Math.max(0.75, kb * 0.4));
      defender.startAirJuggle(dir, jvx, pop, false);
    }
    world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy, juggle: true, counterHit: isCounterHit });
    return 'hit';
  }

  if (move.isLauncher) {
    const vy = defender.onGround ? move.launchVy : Math.max(5.2, move.launchVy * 0.86);
    defender.startAirJuggle(dir, move.launchVx, vy, true);
    world.emit('launch', { attacker, defender, move, point, dir, damage: dmg, counterHit: isCounterHit });
    return 'launch';
  }

  if (move.knockdown || (sigTerminal && (move.key === 'style' || move.key === 'cKick'))) {
    // Finisher berat (U / S+K) menutup combo dengan knockdown bersih agar tidak bisa menjadi infinite
    defender.startKnockdown(dir, Math.max(3.6, kb));
  } else {
    // FASE 2: WALL BOUNCE (maks 1x per combo) & WALL SPLAT (durasi terbatas, maks 1x per combo)
    const hitWall = (dir > 0 && defender.x >= STAGE.wallRight - BALANCE.wallZone) ||
      (dir < 0 && defender.x <= STAGE.wallLeft + BALANCE.wallZone);
    const bounceEligible = heavy && kb >= 3.8 &&
      (move.key === 'style' || move.key === 'unblock' || move.key === 'reversal' || move.isSpecial);

    if (hitWall && bounceEligible && !defender.wallBounceUsed && !defender.juggleLimitHit && defender.comboTaken < BALANCE.maxJuggleHits) {
      defender.wallBounceUsed = true;
      defender.x = dir > 0 ? STAGE.wallRight : STAGE.wallLeft;
      defender.startAirJuggle(-dir, BALANCE.wallBounceVx, BALANCE.wallBounceVy, defender.juggleHits === 0);
      world.hitstop = Math.max(world.hitstop, 8);
      world.emit('wallBounce', { attacker, defender, move, point: { x: defender.x, y: defender.y - 30 }, dir, damage: dmg });
      world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy, counterHit: isCounterHit, wallBounce: true });
      return 'hit';
    }
    if (hitWall && heavy && kb >= 3.6 && !defender.wallSplatUsed && defender.onGround) {
      defender.wallSplatUsed = true;
      defender.interruptForStun();
      defender.x = dir > 0 ? STAGE.wallRight : STAGE.wallLeft;
      defender.setState(STATE.WALL_SPLAT);
      defender.stun = BALANCE.wallSplatFrames;
      defender.vx = 0;
      defender.vy = 0;
      world.hitstop = Math.max(world.hitstop, 7);
      world.emit('wallSplat', { attacker, defender, move, point: { x: defender.x, y: defender.y - 30 }, dir, damage: dmg });
      world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy, counterHit: isCounterHit, wallSplat: true });
      return 'hit';
    }

    defender.interruptForStun();
    defender.setState(STATE.HITSTUN);
    const extraStun = isCounterHit ? BALANCE.counterHitExtraStun : 0;
    defender.stun = Math.max(8, move.hitstun - (defender.comboTaken - 1) * BALANCE.comboStunDecay) + extraStun;
    // Jika defender belum menjalani update() pada frame ini, jangan langsung kurangi stun di frame yang sama
    defender.skipStunTick = world.tick > 0 && defender.lastUpdatedTick !== world.tick;
    defender.vx = dir * (sigTerminal ? kb * 1.25 : kb);
    if (!defender.onGround) defender.vy = Math.min(defender.vy, -2.2);
  }

  world.emit('hit', { attacker, defender, move, point, dir, damage: dmg, heavy, counterHit: isCounterHit });
  return 'hit';
}

/**
 * FASE 1: CLASH SYSTEM — mendeteksi tabrakan dua hitbox aktif yang memenuhi syarat.
 * Aturan:
 *   - Hanya serangan melee non-light (kick/style/launcher/reversal/melee special)
 *   - Grab & Unblockable TIDAK otomatis Clash
 *   - 0 damage, 0 double hit, kedua karakter terdorong mundur + hitstop singkat
 */
export function canClashMove(move) {
  return !!move && !move.light && !move.isGrab && !move.unblockable && !move.projectile && !move.beam;
}

export function checkClash(a, b, world) {
  if (!a.isAttacking() || !b.isAttacking()) return false;
  const ma = a.move, mb = b.move;
  if (!canClashMove(ma) || !canClashMove(mb)) return false;
  if (a.hitConnected || b.hitConnected) return false;
  const inA = a.atkFrame >= ma.startupFrames && a.atkFrame < ma.startupFrames + ma.activeFrames;
  const inB = b.atkFrame >= mb.startupFrames && b.atkFrame < mb.startupFrames + mb.activeFrames;
  if (!inA || !inB) return false;

  const prevA = a.activeNow, prevB = b.activeNow;
  a.activeNow = true; b.activeNow = true;
  const ha = a.getHitbox(b), hb = b.getHitbox(a);
  a.activeNow = prevA; b.activeNow = prevB;
  if (!ha || !hb || !rectsOverlap(ha, hb)) return false;

  // CLASH TERJADI: batalkan active frame kedua serangan (0 damage, 0 double hit!)
  const pt = overlapCenter(ha, hb);
  a.clearMove(); b.clearMove();
  a.setState(STATE.CLASH_RECOIL); b.setState(STATE.CLASH_RECOIL);
  a.clashRecoil = 12; b.clashRecoil = 12;
  a.vx = -a.facing * BALANCE.clashPush;
  b.vx = -b.facing * BALANCE.clashPush;
  world.hitstop = Math.max(world.hitstop, BALANCE.clashHitstop);
  world.emit('clash', { f1: a, f2: b, point: pt });
  return true;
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
 * Dilewati saat:
 *   - salah satu melompat di atas kepala lawan,
 *   - animasi bantingan (THROW_HOLD),
 *   - fase berguling TECH_ROLL agar bisa melewati lawan & bertukar sisi.
 * Saat collision aktif kembali, batas dinding ditangani tegas agar tidak
 * ada overlap maupun karakter stuck di sudut arena.
 */
export function separateFighters(a, b) {
  if (a.state === STATE.THROW_HOLD || b.state === STATE.THROW_HOLD) return;
  if (a.state === STATE.FINISHER || b.state === STATE.FINISHER) return;
  if (a.isTechRollingThrough() || b.isTechRollingThrough()) return;
  if (a.isPhantomSteppingThrough() || b.isPhantomSteppingThrough()) return;
  const ha = a.getHurtbox(), hb = b.getHurtbox();
  const overlapY = a.y > hb.y && b.y > ha.y;
  if (!overlapY) return;
  const minDist = (a.data.body.pushWidth + b.data.body.pushWidth) / 2;
  let dx = b.x - a.x;
  if (Math.abs(dx) >= minDist) return;

  // Tentukan arah pemisahan bila x persis sama (hormati arah Tech Roll agar keluar di sisi tujuan)
  let dir = Math.sign(dx);
  if (dir === 0) {
    if (a.state === STATE.TECH_ROLL && a.lastRollDir) dir = -a.lastRollDir;
    else if (b.state === STATE.TECH_ROLL && b.lastRollDir) dir = b.lastRollDir;
    else dir = a.x <= STAGE.wallLeft + 2 ? 1 : (a.x >= STAGE.wallRight - 2 ? -1 : -a.facing);
  }
  const push = minDist - Math.abs(dx);
  a.x -= dir * push / 2;
  b.x += dir * push / 2;
  a.x = clampX(a.x);
  b.x = clampX(b.x);

  // Jika salah satu menabrak dinding kiri/kanan, dorong petarung satunya ke arah dalam arena
  // sehingga tidak pernah terjadi overlap atau stuck di sudut.
  dx = b.x - a.x;
  if (Math.abs(dx) < minDist) {
    if (a.x <= STAGE.wallLeft) b.x = clampX(a.x + minDist);
    else if (a.x >= STAGE.wallRight) b.x = clampX(a.x - minDist);
    else if (b.x <= STAGE.wallLeft) a.x = clampX(b.x + minDist);
    else if (b.x >= STAGE.wallRight) a.x = clampX(b.x - minDist);
    else {
      a.x = clampX(a.x - dir * (minDist - Math.abs(dx)) / 2);
      b.x = clampX(b.x + dir * (minDist - Math.abs(dx)) / 2);
    }
  }
}

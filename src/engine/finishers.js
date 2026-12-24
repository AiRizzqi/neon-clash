/* =====================================================================
 * NEON CLASH 2.0 — src/engine/finishers.js
 * ---------------------------------------------------------------------
 * Sistem Cinematic Finisher unik tiap karakter:
 *   - KAZE    : PHANTOM MOON EXECUTION
 *   - VOLT    : THUNDER GOD IMPACT
 *   - SORA    : CELESTIAL MOONFALL
 *   - TITAN-X : REACTOR ANNIHILATION
 *
 * ATURAN KETAT:
 *   - HANYA aktif saat serangan valid benar-benar mengenai DAN damage asli
 *     serangan tersebut menyebabkan K.O. (HP lawan <= 0) — atau lewat
 *     tombol Finisher Preview di Training Mode.
 *   - TIDAK menambah damage ekstra dan TIDAK menghasilkan double K.O. event.
 *   - Setelah animasi selesai, kamera kembali normal & alur K.O. berlanjut.
 * ===================================================================== */

import { STAGE, STATE } from './fighter.js';

export const FINISHERS = {
  kaze: {
    id: 'kaze',
    name: 'PHANTOM MOON EXECUTION',
    color: '#00f0ff',
    accent2: '#b6fbff',
    sfx: 'finisherKaze',
    totalFrames: 76,
    impactFrame: 46,
  },
  volt: {
    id: 'volt',
    name: 'THUNDER GOD IMPACT',
    color: '#ffe14a',
    accent2: '#ffae00',
    sfx: 'finisherVolt',
    totalFrames: 74,
    impactFrame: 40,
  },
  sora: {
    id: 'sora',
    name: 'CELESTIAL MOONFALL',
    color: '#ff2bd6',
    accent2: '#c77dff',
    sfx: 'finisherSora',
    totalFrames: 78,
    impactFrame: 46,
  },
  titan: {
    id: 'titan',
    name: 'REACTOR ANNIHILATION',
    color: '#ff3b30',
    accent2: '#39ff88',
    sfx: 'finisherTitan',
    totalFrames: 82,
    impactFrame: 48,
  },
};

const clampX = (x) => Math.max(STAGE.wallLeft + 8, Math.min(STAGE.wallRight - 8, x));

export class FinisherDirector {
  constructor() {
    this.reset();
  }

  reset() {
    this.active = false;
    this.preview = false;
    this.cfg = null;
    this.attacker = null;
    this.defender = null;
    this.frame = 0;
    this.dir = 1;
    this.startAx = 0;
    this.startDx = 0;
    this.impactDone = false;
    this.bannerAlpha = 0;
  }

  /** Memulai koreografi Cinematic Finisher (dipanggil saat K.O. atau Training Preview). */
  start(attacker, defender, dir, preview = false) {
    this.cfg = FINISHERS[attacker.data.id] || FINISHERS.kaze;
    this.active = true;
    this.preview = preview;
    this.attacker = attacker;
    this.defender = defender;
    this.frame = 0;
    this.dir = dir || attacker.facing || 1;
    this.startAx = attacker.x;
    this.startDx = defender.x;
    this.impactDone = false;
    this.bannerAlpha = 1;

    // Kunci posisi awal yang aman di dalam arena
    attacker.clearMove();
    attacker.clearThrow();
    attacker.vx = 0; attacker.vy = 0;
    attacker.y = STAGE.floorY; attacker.onGround = true;
    attacker.facing = this.dir;
    attacker.finisherFrame = 0;
    attacker.finisherId = this.cfg.id;
    attacker.setState(STATE.FINISHER);

    defender.clearMove();
    defender.clearThrow();
    defender.vx = 0; defender.vy = 0;
    defender.y = STAGE.floorY; defender.onGround = true;
    defender.facing = -this.dir;
    defender.setState(STATE.HITSTUN);
    defender.stun = this.cfg.totalFrames + 10;
  }

  /**
   * Menjalankan 1 frame logika koreografi (60 FPS fixed timestep).
   * Mengembalikan true tepat pada frame Finisher selesai.
   */
  update(match) {
    if (!this.active) return false;
    const { cfg, attacker: a, defender: d, dir } = this;
    const f = this.frame;
    const vfx = match.vfx;
    const cam = match.camera;
    const audio = match.audio;

    a.tick++;
    d.tick++;
    a.finisherFrame = f;
    if (a.hitFlash > 0) a.hitFlash--;
    if (d.hitFlash > 0) d.hitFlash--;
    for (const af of a.afterimages) af.life--;
    a.afterimages = a.afterimages.filter((af) => af.life > 0);

    // Suara awal finisher pada frame 0
    if (f === 0) {
      audio.play(cfg.sfx);
      vfx.flash(0.32, cfg.color);
    }

    /* ---------------- Koreografi per karakter ---------------- */
    if (cfg.id === 'kaze') {
      // 1. Tarik pedang ke belakang (0..18) + kamera mendekat
      if (f < 18) {
        cam.track((a.x + d.x) / 2, STAGE.floorY - 34, 1.24, 5);
        if (f % 4 === 0) vfx.unblockCharge(a.x - dir * 8, a.y - 30, '#00f0ff', 2);
      }
      // 2. Melesat melewati lawan meninggalkan afterimage & garis tebasan cyan (18..32)
      else if (f < 32) {
        const k = (f - 18) / 14;
        const targetX = clampX(this.startDx + dir * 48);
        a.x = this.startAx + (targetX - this.startAx) * k;
        if (f % 2 === 0) a.pushAfterimage();
        cam.track((a.x + d.x) / 2, STAGE.floorY - 34, 1.28, 5);
        if (f === 24) {
          vfx.finisherScene(d.x, d.y - 30, dir, 'kaze_dash');
          audio.play('swingHeavy');
        }
      }
      // 3. Layar berhenti dramatis (32..45) sebelum tebasan bulan sabit meledak
      else if (f < cfg.impactFrame) {
        cam.track(d.x, STAGE.floorY - 34, 1.3, 5);
      }
      // 4. Tebasan terakhir + efek bulan sabit cyan (46)
      else if (f === cfg.impactFrame) {
        this.impactDone = true;
        a.facing = -dir;
        d.hitFlash = 10;
        vfx.finisherScene(d.x, d.y - 34, dir, 'kaze_moon');
        vfx.flash(0.55, '#b6fbff');
        vfx.shake(8, 18);
        audio.play('ko');
        if (!this.preview) d.startKO(dir);
        else { d.vx = dir * 4.2; d.vy = -4.2; d.onGround = false; d.setState(STATE.KNOCKDOWN); d.kdTimer = 30; }
      }
    } else if (cfg.id === 'volt') {
      // 1. Kepalkan tangan, listrik kuning berkumpul (0..26) + kamera mendekat
      if (f < 26) {
        cam.track(a.x + dir * 10, STAGE.floorY - 34, 1.26, 5);
        if (f % 2 === 0) vfx.unblockCharge(a.x + dir * 6, a.y - 32, '#ffe14a', 3);
      }
      // 2. Menerjang & pukulan kuat (26..40)
      else if (f < cfg.impactFrame) {
        const k = (f - 26) / (cfg.impactFrame - 26);
        const reachX = clampX(this.startDx - dir * 24);
        a.x = this.startAx + (reachX - this.startAx) * Math.min(1, k * 1.4);
        if (f % 2 === 0) a.pushAfterimage();
        cam.track((a.x + d.x) / 2, STAGE.floorY - 34, 1.3, 5);
      }
      // 3. Ledakan listrik pixel art + lawan terpental (40)
      else if (f === cfg.impactFrame) {
        this.impactDone = true;
        d.hitFlash = 10;
        vfx.finisherScene(d.x, d.y - 32, dir, 'volt_god');
        vfx.flash(0.6, '#ffe14a');
        vfx.shake(9, 20);
        audio.play('ko');
        if (!this.preview) d.startKO(dir);
        else { d.vx = dir * 5.8; d.vy = -4.8; d.onGround = false; d.setState(STATE.KNOCKDOWN); d.kdTimer = 30; }
      }
    } else if (cfg.id === 'sora') {
      // 1. Lompat tinggi + jejak magenta (0..22)
      if (f < 22) {
        const k = f / 22;
        a.x = clampX(this.startAx + (this.startDx - dir * 16 - this.startAx) * k * 0.6);
        a.y = STAGE.floorY - Math.sin(k * Math.PI * 0.5) * 92;
        a.onGround = false;
        if (f % 2 === 0) { a.pushAfterimage(); vfx.sparkTrail(a.x, a.y - 24, '#ff2bd6', 2); }
        cam.track(a.x, a.y - 16, 1.24, 5);
      }
      // 2. Berputar di udara & meluncur turun (22..46)
      else if (f < cfg.impactFrame) {
        const k = (f - 22) / (cfg.impactFrame - 22);
        const topX = clampX(this.startAx + (this.startDx - dir * 16 - this.startAx) * 0.6);
        const hitX = clampX(this.startDx - dir * 14);
        a.x = topX + (hitX - topX) * k;
        a.y = STAGE.floorY - 92 * (1 - k * k);
        a.onGround = a.y >= STAGE.floorY;
        if (f % 2 === 0) { a.pushAfterimage(); vfx.sparkTrail(a.x, a.y - 24, '#c77dff', 2); }
        cam.track((a.x + d.x) / 2, (a.y + d.y) / 2 - 22, 1.28, 5);
      }
      // 3. Tendangan terakhir + bulan sabit magenta (46)
      else if (f === cfg.impactFrame) {
        this.impactDone = true;
        a.y = STAGE.floorY; a.onGround = true;
        d.hitFlash = 10;
        vfx.finisherScene(d.x, d.y - 30, dir, 'sora_moon');
        vfx.flash(0.55, '#ff2bd6');
        vfx.shake(8, 18);
        audio.play('ko');
        if (!this.preview) d.startKO(dir);
        else { d.vx = dir * 4.5; d.vy = -4.2; d.onGround = false; d.setState(STATE.KNOCKDOWN); d.kdTimer = 30; }
      }
    } else {
      // TITAN-X: 1. Kunci posisi, reaktor bersinar merah + piston kumpul energi (0..34)
      if (f < 34) {
        cam.track(a.x + dir * 12, STAGE.floorY - 38, 1.26, 5);
        if (f % 2 === 0) vfx.unblockCharge(a.x + dir * 8, a.y - 38, '#ff3b30', 3);
      }
      // 2. Melangkah maju & hantaman piston raksasa (34..48)
      else if (f < cfg.impactFrame) {
        const k = (f - 34) / (cfg.impactFrame - 34);
        const reachX = clampX(this.startDx - dir * 34);
        a.x = this.startAx + (reachX - this.startAx) * Math.min(1, k * 1.2);
        cam.track((a.x + d.x) / 2, STAGE.floorY - 38, 1.32, 5);
      }
      // 3. Shockwave merah + lantai bergetar visual + lawan terpental (48)
      else if (f === cfg.impactFrame) {
        this.impactDone = true;
        d.hitFlash = 12;
        cam.floorShake = 22;
        vfx.finisherScene(d.x, d.y - 32, dir, 'titan_reactor');
        vfx.flash(0.65, '#ff3b30');
        vfx.shake(10, 24);
        audio.play('throwSlamTitan');
        if (!this.preview) d.startKO(dir);
        else { d.vx = dir * 6.2; d.vy = -4.8; d.onGround = false; d.setState(STATE.KNOCKDOWN); d.kdTimer = 30; }
      }
    }

    // Setelah momen impact, biarkan fisika korban berjalan & kembalikan kamera secara halus
    if (this.impactDone) {
      d.applyPhysics(a, match.world);
      if (f > cfg.impactFrame + 10) {
        cam.holdFrames = 0;
        cam.priority = 0;
        cam.targetZoom = 1;
        cam.targetX = cam.w / 2;
        cam.targetY = cam.h / 2;
      }
    }

    vfx.update();
    this.frame++;

    if (this.frame >= cfg.totalFrames) {
      a.finisherId = null;
      a.finisherFrame = 0;
      a.y = STAGE.floorY; a.onGround = true; a.vx = 0; a.vy = 0;
      a.setState(STATE.IDLE);
      const wasPreview = this.preview;
      const loser = d;
      this.active = false;
      return { done: true, preview: wasPreview, loser };
    }
    return false;
  }
}

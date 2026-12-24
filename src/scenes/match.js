/* =====================================================================
 * NEON CLASH — src/scenes/match.js
 * ---------------------------------------------------------------------
 * Scene pertarungan: mengatur ronde (Best of 3), timer 90 detik, alur
 * INTRO -> FIGHT -> K.O. (slow-motion) -> pengumuman -> ronde berikut
 * atau hasil akhir. Juga menghubungkan event dari Fighter ke VFX & audio.
 *
 * Dipanggil oleh main.js:
 *   update()        -> 1 langkah logika tetap (1/60 detik)
 *   updateReal(dt)  -> timer berbasis waktu nyata (slow-mo, banner)
 *   render(ctx)     -> menggambar satu frame
 * ===================================================================== */

import { Fighter, STAGE, STATE, EMPTY_INPUT, separateFighters } from '../engine/fighter.js';
import { AIController } from '../engine/ai.js';
import { VFX } from '../engine/vfx.js';
import { BALANCE, CHARACTERS } from '../data/characters.js';
import { ARENAS } from '../data/arenas.js';
import { drawText } from '../engine/pixelfont.js';
import { W, H } from '../engine/renderer.js';

export class Match {
  /**
   * @param cfg { p1, p2, arena, difficulty } — id karakter/arena
   * @param svc { audio, input, renderer, settings }
   */
  constructor(cfg, svc) {
    this.cfg = cfg;
    this.audio = svc.audio;
    this.input = svc.input;
    this.renderer = svc.renderer;
    this.settings = svc.settings;

    this.arena = ARENAS[cfg.arena];
    this.training = cfg.mode === 'training';
    this.fighters = [new Fighter(CHARACTERS[cfg.p1], 0), new Fighter(CHARACTERS[cfg.p2], 1)];
    this.ai = this.training ? null : new AIController(this.fighters[1], this.fighters[0], cfg.difficulty);
    this.vfx = new VFX();
    this.world = {
      hitstop: 0,
      projectiles: [],
      emit: (type, data) => this.onEvent(type, data),
    };

    this.wins = [0, 0];
    this.round = 1;
    this.paused = false;
    this.ended = false;
    this.onEnd = null;
    this.frameCount = 0;
    this.bgTime = 0;
    this.banner = null;
    this.lastSigCombo = null; // { name, notation, color, timer } untuk HUD Signature Combo
    this.dummyIdleFrames = 0; // jeda setelah kombo sebelum dummy berjalan balik ke tengah
    this.dummyReturning = false;
    this.timer = BALANCE.roundTime * 60;
    this.koWinner = null;
    this.announceT = 0;
    this.endT = 0;
    this.lastDeny = -99;

    this.startRound();
    this.audio.playMusic('battle', this.arena.music);
  }

  destroy() {
    this.audio.setMusicDuck(false);
    this.audio.setBattleTension(false);
    this.audio.stopMusic();
  }

  get timeScale() { return this.paused ? 0 : this.vfx.timeScale; }

  togglePause() {
    if (this.phase === 'matchEnd') return;
    this.paused = !this.paused;
    this.audio.setMusicDuck(this.paused);
  }

  /* ------------------------------------------------------------------
   * ALUR RONDE
   * ------------------------------------------------------------------ */
  startRound() {
    const [a, b] = this.fighters;
    a.reset(150, 1);
    b.reset(330, -1);
    this.world.projectiles.length = 0;
    this.world.hitstop = 0;
    this.vfx.clear();
    if (this.ai) this.ai.reset();
    this.timer = BALANCE.roundTime * 60;
    this.phase = this.training ? 'fight' : 'intro';
    this.phaseFrame = 0;
    this.banner = this.training ? { age: 0, text: 'TRAINING', color: '#00f0ff', scale: 5, sub: 'LATIHAN SIGNATURE COMBO' } : null;
    this.lastSigCombo = null;
    this.dummyIdleFrames = 0;
    this.dummyReturning = false;
    this.koWinner = null;
    if (this.training) {
      a.energy = BALANCE.maxEnergy;
      b.energy = BALANCE.maxEnergy;
    }
  }

  setBanner(b) { this.banner = { age: 0, ...b }; }

  /** Dipanggil saat salah satu petarung K.O. */
  startKO(k0, k1) {
    this.phase = 'ko';
    this.world.projectiles.length = 0;
    this.koWinner = k0 && k1 ? -1 : (k0 ? 1 : 0);
    for (const [i, f] of this.fighters.entries()) {
      if (!(i === 0 ? k0 : k1)) continue;
      this.vfx.explosion(f.x, f.y - 26, f.data.colors.accent, 80);
    }
    this.vfx.startSlowmo(0.2, 1.5); // slow-motion dramatis ~1.5 detik
    this.vfx.flash(1, '#ffffff');
    this.vfx.shake(8, 26);
    this.audio.play('ko');
  }

  /** Mengumumkan hasil ronde (K.O. / TIME UP) dan memberi poin. */
  beginAnnounce(text, winner, color) {
    this.phase = 'announce';
    this.announceT = 0;
    this.roundWinner = winner;
    if (winner === -1) { this.wins[0]++; this.wins[1]++; } else this.wins[winner]++;
    for (const [i, f] of this.fighters.entries()) {
      if (winner === -1 || i !== winner || f.state === STATE.KO) continue;
      f.clearMove();
      f.setState(STATE.WIN);
    }
    const sub = winner === -1 ? 'SERI!' : this.fighters[winner].name + ' MENANG RONDE';
    this.setBanner({ text, color, scale: 8, sub, glow: color });
  }

  finishRound() {
    const need = BALANCE.roundsToWin;
    let mw = null;
    if (this.wins[0] >= need && this.wins[1] >= need) mw = -1;
    else if (this.wins[0] >= need) mw = 0;
    else if (this.wins[1] >= need) mw = 1;

    if (mw === null) {
      this.round++;
      this.startRound();
      return;
    }
    this.phase = 'matchEnd';
    this.endT = 0;
    this.matchWinner = mw;
    this.vfx.clear();
    if (mw === -1) { this.setBanner({ text: 'SERI', color: '#cfd0ff', scale: 8 }); }
    else {
      this.setBanner({ text: this.fighters[mw].name + ' MENANG!', color: this.fighters[mw].data.colors.accent, scale: 5, sub: mw === 0 ? 'SELAMAT, KAMU MENANG!' : 'COBA LAGI!' });
      this.audio.play(mw === 0 ? 'win' : 'lose');
    }
  }

  /* ------------------------------------------------------------------
   * UPDATE LOGIKA (langkah tetap 1/60 detik)
   * ------------------------------------------------------------------ */
  update() {
    if (this.paused) return;
    this.frameCount++;
    if (this.banner) this.banner.age++;
    if (this.lastSigCombo && --this.lastSigCombo.timer <= 0) this.lastSigCombo = null;

    // HITSTOP: logika dibekukan beberapa frame saat pukulan kena -> terasa berbobot
    if (this.world.hitstop > 0) {
      this.world.hitstop--;
      this.vfx.update();
      return;
    }

    this.phaseFrame++;
    const [f1, f2] = this.fighters;

    // --- Alur intro ---
    if (this.phase === 'intro') {
      if (this.phaseFrame === 1) { this.setBanner({ text: this.introTitle(), color: '#ffffff', scale: 6 }); this.audio.play('round'); }
      if (this.phaseFrame === 70) { this.setBanner({ text: 'FIGHT!', color: '#ffe14a', scale: 9, glow: '#ff8a00' }); this.audio.play('fight'); }
      if (this.phaseFrame === 74) this.phase = 'fight';
      if (this.phaseFrame > 74) this.banner = null;
    }
    if (this.phase === 'fight' && this.banner && this.banner.age > 36) this.banner = null;

    // --- Input ---
    const raw = this.input.readPlayer(); // selalu dibaca agar antrean tombol terkuras
    const fighting = this.phase === 'fight';
    const in1 = fighting ? raw : EMPTY_INPUT;
    let in2 = EMPTY_INPUT;
    if (fighting) {
      if (this.ai) in2 = this.ai.update(this.world);
      else if (this.training) in2 = this.getTrainingDummyInput(f1, f2);
    }

    // --- Update petarung, proyektil, tabrakan badan ---
    // Bergantian urutan update tiap frame agar P1 dan P2 adil (tanpa bias frame pertama)
    if (this.frameCount & 1) {
      f2.update(in2, f1, this.world);
      f1.update(in1, f2, this.world);
    } else {
      f1.update(in1, f2, this.world);
      f2.update(in2, f1, this.world);
    }
    for (const p of this.world.projectiles) p.update(p.owner === f1 ? f2 : f1, this.world);
    this.world.projectiles = this.world.projectiles.filter((p) => !p.dead);
    separateFighters(f1, f2);

    this.updateTrails();
    this.vfx.update();

    // --- Training Mode: pulihkan HP & energi otomatis saat kombo selesai (tanpa K.O./Time Up) ---
    if (this.training) {
      for (const f of this.fighters) {
        if (f.state === STATE.KO) {
          f.hp = f.maxHp;
          f.setState(STATE.IDLE);
        }
        const resting = f.state === STATE.IDLE || (f === f2 && f.state === STATE.WALK);
        const calm = f === f2 ? this.dummyIdleFrames > 45 : f.stateFrame > 45;
        if (f.hp < f.maxHp && resting && f.comboTaken === 0 && calm) {
          f.hp = Math.min(f.maxHp, f.hp + 4);
        }
        if (f.energy < BALANCE.maxEnergy && resting) {
          f.energy = Math.min(BALANCE.maxEnergy, f.energy + 1.5);
        }
      }
      return;
    }

    // --- K.O. / waktu habis & intensitas musik klimaks ---
    if (this.phase === 'fight') {
      const need = BALANCE.roundsToWin;
      const isFinalRound = this.wins[0] === need - 1 && this.wins[1] === need - 1;
      const lowHp = (f1.hp / f1.maxHp) <= 0.30 || (f2.hp / f2.maxHp) <= 0.30;
      this.audio.setBattleTension(isFinalRound || lowHp);

      const k0 = f1.state === STATE.KO, k1 = f2.state === STATE.KO;
      if (k0 || k1) this.startKO(k0, k1);
      else {
        this.timer--;
        if (this.timer <= 0) {
          const r1 = f1.hp / f1.maxHp, r2 = f2.hp / f2.maxHp; // pemilik persentase HP lebih banyak menang
          const w = Math.abs(r1 - r2) < 1e-6 ? -1 : (r1 > r2 ? 0 : 1);
          this.beginAnnounce('TIME UP', w, '#ffe14a');
        }
      }
    } else if (this.phase === 'intro') {
      const need = BALANCE.roundsToWin;
      this.audio.setBattleTension(this.wins[0] === need - 1 && this.wins[1] === need - 1);
    }
  }

  /**
   * Input dummy Training Mode: setelah kombo selesai, dummy berjalan kembali
   * ke tengah arena (x = 240) lalu diam agar tidak terus mentok di dinding.
   * Berhenti sejenak bila pemain menyerang agar tidak tidak sengaja menangkis/parry.
   */
  getTrainingDummyInput(p1, dummy) {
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

    // Jika pemain sedang menyerang atau ada proyektil mengarah, berhenti sejenak agar tidak auto-block/parry
    if (!this.dummyReturning || p1.isAttacking() || this.world.projectiles.length > 0) {
      return EMPTY_INPUT;
    }
    return distCenter < 0 ? { ...EMPTY_INPUT, left: true } : { ...EMPTY_INPUT, right: true };
  }

  introTitle() {
    const need = BALANCE.roundsToWin;
    return (this.wins[0] === need - 1 && this.wins[1] === need - 1) ? 'FINAL ROUND' : 'ROUND ' + this.round;
  }

  /** Jejak partikel selama jurus spesial aktif, charge Unblockable, & proyektil. */
  updateTrails() {
    const vfx = this.vfx;
    for (const f of this.fighters) {
      // Partikel sesuai warna karakter tersedot selama fase charge Unblockable
      if (f.isAttacking() && f.moveKey === 'unblock' && f.phase() === 'startup') {
        if (f.atkFrame % 2 === 0) {
          const col = f.move.color || f.data.colors.accent;
          vfx.unblockCharge(f.x, f.y - f.data.body.height * 0.58, col, 2);
        }
        continue;
      }
      if (!f.activeNow || !f.move) continue;
      const m = f.move, c = f.data.colors;
      if (m.trail === 'spark') vfx.sparkTrail(f.x - f.facing * 6, f.y - 26, c.accent, 2);
      if (m.spin && f.atkFrame % 3 === 0) {
        const a0 = (f.atkFrame * 47) % 360;
        vfx.slash(f.x, f.y - 28, f.facing, { r: 26, from: a0, to: a0 + 160, w: 5, color: c.accent, life: 8 });
      }
      if (m.beam) {
        vfx.sparkTrail(f.x + f.facing * 26, f.y - 46, c.accent2, 2);
        vfx.shake(1.5, 2);
      }
    }
    for (const p of this.world.projectiles) {
      if (p.age % 2 === 0) vfx.sparkTrail(p.x - p.dir * 8, p.y, p.owner.data.colors.accent, 1);
    }
  }

  /* ------------------------------------------------------------------
   * EVENT dari Fighter -> VFX + audio
   * ------------------------------------------------------------------ */
  onEvent(type, e) {
    const { vfx, audio } = this;
    switch (type) {
      case 'jump':
        audio.play('jump');
        vfx.dust(e.fighter.x, e.fighter.y, 4);
        break;
      case 'land':
        if (e.power > 1.5) { vfx.dust(e.fighter.x, e.fighter.y, 6); audio.play('land'); }
        break;
      case 'dash':
        audio.play('dash');
        vfx.dust(e.fighter.x, e.fighter.y, 7, -e.fighter.dashDir);
        break;
      case 'techRollStart':
        audio.play('dash');
        vfx.techRollFx(e.fighter.x, e.fighter.y, e.dir, e.fighter.data.id, true);
        break;
      case 'techRollTrail':
        vfx.techRollFx(e.fighter.x, e.fighter.y, e.dir, e.fighter.data.id, false);
        break;
      case 'deny':
        if (this.frameCount - this.lastDeny > 20) { this.lastDeny = this.frameCount; audio.play('deny'); }
        break;
      case 'special': {
        const f = e.fighter, c = f.data.colors;
        audio.play('special');
        vfx.ring(f.x, f.y - 26, c.accent, 6, 44, 26);
        vfx.explosion(f.x, f.y - 24, c.accent, 22);
        vfx.flash(0.22, c.accent);
        vfx.shake(2, 8);
        break;
      }
      case 'unblockCharge': {
        // Peringatan visual & suara khas tiap karakter saat mulai charge Unblockable
        const f = e.fighter, col = e.move.color || f.data.colors.accent;
        audio.play(e.move.chargeSfx || 'unblockCharge');
        vfx.ring(f.x, f.y - f.data.body.height * 0.58, col, 28, 6, 16);
        vfx.unblockCharge(f.x, f.y - f.data.body.height * 0.58, col, 10);
        break;
      }
      case 'feint': {
        // Kaze Phantom Feint
        const f = e.fighter;
        audio.play('feint');
        vfx.dust(f.x, f.y, 6, f.facing);
        vfx.popup(f.x, f.y - f.data.body.height - 10, 'FEINT!', '#00f0ff', 28);
        break;
      }
      case 'armorHit': {
        // Super Armor Titan-X menahan pukulan ringan
        audio.play('armorHit');
        vfx.armorSpark(e.point.x, e.point.y);
        vfx.shake(2, 5);
        break;
      }
      case 'grabCatch': {
        // Target tertangkap Grab -> masuk THROW_BREAK_WINDOW (0.20 detik tekan J)
        audio.play('grabCatch');
        vfx.ring(e.defender.x, e.defender.y - 32, '#ffe14a', 4, 22, 10);
        vfx.popup(e.defender.x, e.defender.y - e.defender.data.body.height - 14, 'J=BREAK!', '#ffe14a', 14);
        break;
      }
      case 'throwBreak': {
        // Korban berhasil menekan J -> Grab dibatalkan tanpa damage
        audio.play('throwBreak');
        vfx.throwBreak(e.x, e.y);
        vfx.shake(3, 6);
        vfx.flash(0.14, '#00f0ff');
        break;
      }
      case 'throwMid': {
        // Efek pertengahan bantingan (percikan listrik Volt / dash Kaze / putaran Sora)
        const { attacker, defender, move } = e;
        const col = move.color || attacker.data.colors.accent;
        if (move.throwType === 'thunder_suplex') {
          vfx.hitSparks(defender.x, defender.y - 26, '#ffe14a', 1.4, attacker.facing);
        } else if (move.throwType === 'phantom_reversal') {
          vfx.dust(attacker.x, attacker.y, 5, -attacker.facing);
        } else if (move.throwType === 'celestial_spin') {
          vfx.ring(attacker.x, attacker.y - 24, '#ff2bd6', 4, 24, 10);
        }
        break;
      }
      case 'throwImpact': {
        // Momen benturan bantingan (damage diberikan tepat di sini)
        const { attacker, move, point, dir } = e;
        audio.play(move.heavySlam ? 'throwSlamTitan' : 'throwSlam');
        vfx.throwSlam(point.x, point.y, attacker.data.colors.accent, {
          heavySlam: move.heavySlam, throwType: move.throwType, dir,
        });
        vfx.shake(move.shake || 5, move.heavySlam ? 20 : 12);
        if (move.heavySlam) vfx.flash(0.26, '#ff3b30');
        break;
      }
      case 'defenseBreak': {
        const d = e.defender;
        vfx.defenseBreak(d.x, d.y - d.data.body.height - 12, e.move.color || '#ff5a1a');
        break;
      }
      case 'swing': {
        const f = e.fighter, m = e.move, fx = m.fx;
        audio.play(m.sfx || 'swingLight');
        if (fx) {
          const col = fx.color && fx.color.startsWith('#') ? fx.color : f.data.colors[fx.color || 'accent'];
          const oy = fx.oy ?? -32;
          // Balik arah lengkung slash saat variasi serangan (attackAlt === 1), kecuali Launcher (selalu ke atas)
          const rev = !m.isLauncher && f.attackAlt === 1 && (m.limb === 'sword' || m.key === 'style');
          vfx.slash(f.x + f.facing * (fx.ox ?? 6), f.y + oy, f.facing, {
            r: fx.radius, from: rev ? fx.to : fx.from, to: rev ? fx.from : fx.to, w: fx.width, color: col, life: fx.life,
          });
          if (fx.ring) vfx.ring(f.x + f.facing * 20, f.y - 6, col, 4, 38, 14);
        }
        if (m.isLauncher) {
          vfx.launcherBurst(f.x + f.facing * 16, f.y - 26, f.facing, m.vfxType, m.color, false);
          vfx.dust(f.x, f.y, 6, -f.facing);
        }
        if (m.rush || m.dashSpeed) vfx.dust(f.x, f.y, 8, -f.facing);
        break;
      }
      case 'launch': {
        // Launcher mengenai lawan -> efek peluncuran unik tiap karakter + popup LAUNCH!
        const { attacker, defender, move, point, dir, counterHit } = e;
        const col = move.color || attacker.data.colors.accent;
        vfx.launcherBurst(point.x, point.y, dir, move.vfxType, col, true);
        vfx.hitSparks(point.x, point.y, col, 2, dir);
        if (counterHit) {
          vfx.counterHit(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 22);
          audio.play('counterHit');
          vfx.shake(7, 13);
          vfx.flash(0.18, '#ffe14a');
        } else {
          vfx.popup(defender.x, defender.y - defender.data.body.height - 14, 'LAUNCH!', col, 36);
          audio.play('hitHeavy');
          vfx.shake(move.vfxType === 'titan' ? 6 : 4, 11);
          vfx.flash(0.12, col);
        }
        break;
      }
      case 'projectile':
        audio.play('wave');
        break;
      case 'guardbreak': {
        // Tangkisan hancur oleh Unblockable
        const { defender, move, point, dir } = e;
        const col = move.color || '#ff5a1a';
        vfx.guardBreak(point.x, point.y, dir, col, defender.x, defender.y - defender.data.body.height - 16);
        if (move.explosionFx) vfx.explosion(point.x, point.y, col, 28);
        audio.play('guardBreak');
        vfx.shake(move.impactShake || 7, 18);
        vfx.flash(0.28, col);
        break;
      }
      case 'hit': {
        const { attacker, defender, move, point, dir, heavy, counterHit } = e;
        const col = move.unblockable ? (move.color || attacker.data.colors.accent) : attacker.data.colors.accent;
        vfx.hitSparks(point.x, point.y, col, heavy ? 2 : 1, dir);
        if (move.explosionFx) vfx.explosion(point.x, point.y, col, 26);
        if (counterHit) {
          vfx.counterHit(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 18);
          audio.play('counterHit');
          vfx.shake(heavy ? 6 : 4, 12);
          vfx.flash(0.16, '#ffe14a');
        } else {
          audio.play(heavy ? 'hitHeavy' : 'hitLight');
          vfx.shake(move.unblockable ? (move.impactShake || 6) : (heavy ? 4 : 2), heavy ? 11 : 6);
          if (heavy) vfx.flash(move.unblockable ? 0.18 : 0.1, move.unblockable ? col : '#ffffff');
          if (move.unblockable) vfx.popup(defender.x, defender.y - defender.data.body.height - 16, (move.name || 'UNBLOCKABLE') + '!', col, 44);
        }
        break;
      }
      case 'perfectParry': {
        // Perisai cyan + popup "PERFECT PARRY!" + denting audio
        const { defender, point, dir } = e;
        vfx.perfectParry(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 16);
        audio.play('perfectParry');
        vfx.shake(2, 6);
        vfx.flash(0.14, '#00f0ff');
        break;
      }
      case 'signatureCombo': {
        // Finisher unik Signature Combo: efek warna karakter + nama combo di atas karakter & HUD
        const { attacker, defender, combo, point, dir } = e;
        const col = attacker.data.colors.accent;
        vfx.signatureFinisher(point.x, point.y, dir, attacker.data.id, col, combo.name, defender.x, defender.y - defender.data.body.height - 24);
        audio.play('confirm');
        vfx.shake(attacker.data.id === 'titan' ? 7 : 5, 13);
        vfx.flash(0.16, col);
        this.lastSigCombo = { name: combo.name, notation: combo.notation, color: col, timer: 130 };
        break;
      }
      case 'block':
        vfx.blockSparks(e.point.x, e.point.y, e.dir);
        audio.play('block');
        vfx.shake(1, 4);
        break;
      default: break;
    }
  }

  /* ------------------------------------------------------------------
   * UPDATE WAKTU NYATA (detik)
   * ------------------------------------------------------------------ */
  updateReal(dt) {
    if (this.paused) return;
    this.bgTime += dt * Math.max(0.3, this.vfx.timeScale);
    this.vfx.updateReal(dt);

    if (this.phase === 'ko' && !this.vfx.slowmoActive) {
      // Slow-motion selesai -> baru umumkan K.O.
      this.beginAnnounce('K.O.', this.koWinner, '#ff3b4a');
    } else if (this.phase === 'announce') {
      this.announceT += dt;
      if (this.announceT > 2.2) this.finishRound();
    } else if (this.phase === 'matchEnd') {
      this.endT += dt;
      if (this.endT > 3 && !this.ended) {
        this.ended = true;
        if (this.onEnd) this.onEnd({
          winner: this.matchWinner, wins: [...this.wins],
          p1: this.cfg.p1, p2: this.cfg.p2, arena: this.cfg.arena, difficulty: this.cfg.difficulty,
        });
      }
    }
  }

  /* ------------------------------------------------------------------
   * RENDER
   * ------------------------------------------------------------------ */
  render(ctx) {
    const R = this.renderer;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const sh = this.vfx.getShakeOffset();
    ctx.translate(sh.x, sh.y);
    R.drawArena(ctx, this.arena, this.bgTime);

    const [f1, f2] = this.fighters;
    // yang sedang menyerang digambar paling depan
    const order = f2.isAttacking() || f1.state === STATE.HITSTUN ? [f1, f2] : [f2, f1];
    for (const f of order) R.drawFighter(ctx, f);
    for (const p of this.world.projectiles) R.drawProjectile(ctx, p, this.frameCount);
    this.vfx.draw(ctx);
    R.drawArenaOverlay(ctx, this.arena, this.bgTime);
    if (this.settings.debug) R.drawDebug(ctx, this);
    ctx.restore();

    R.drawHUD(ctx, this);
    if (this.banner) R.drawBanner(ctx, this.banner);
    this.vfx.drawFlash(ctx, W, H);

    if (this.paused) {
      ctx.fillStyle = 'rgba(0,0,10,0.7)';
      ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'PAUSE', W / 2, 100, { color: '#ffffff', scale: 6, align: 'center', glow: '#00f0ff', shadow: '#000' });
      drawText(ctx, 'TEKAN P ATAU ESC UNTUK LANJUT', W / 2, 150, { color: '#9aa0d8', align: 'center' });
    }
  }
}

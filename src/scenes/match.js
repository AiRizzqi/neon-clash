/* =====================================================================
 * NEON CLASH 4.0 — src/scenes/match.js
 * ---------------------------------------------------------------------
 * Scene pertarungan terpadu untuk seluruh mode (tanpa duplikasi engine):
 *   - 1P VS AI ('versus')
 *   - 2P LOCAL MULTIPLAYER ('pvp') — input P1 & P2 independen, 0 AI
 *   - ARCADE MODE ('arcade')
 *   - SURVIVAL MODE ('survival') — HP carry-over & 1 ronde per duel
 *   - TRAINING MODE 2.0 ('training') — via TrainingController
 *   - COMBO TRIALS ('trials') — 40 trial dengan verifikasi hit nyata
 *   - BOSS BATTLE ('boss') — OMEGA CORE 2-fase dengan pola terbaca
 *   - TOURNAMENT ('tournament') — bracket 4/8 peserta
 *   - REPLAY PLAYBACK ('replay') — pemutaran deterministik + deteksi desync
 *
 * Sistem Combat & Sinematik 4.0:
 *   - Clash System (active hitbox vs active hitbox, 0 dmg, dual spark)
 *   - Wall Splat, Wall Bounce (maks 1x/combo), Corner Escape
 *   - Burst Escape (Combo Breaker 70 energi), Push Block, Delayed Wake-Up
 *   - Character Intro & Rivalry Interaction + Skip Intro
 *   - Unique Victory & Defeat Animations
 *   - Super Freeze & Cut-In, Dynamic Camera 2D, Arena Interaction FX
 * ===================================================================== */

import { Fighter, STAGE, STATE, EMPTY_INPUT, separateFighters, checkClash } from '../engine/fighter.js';
import { AIController } from '../engine/ai.js';
import { VFX } from '../engine/vfx.js';
import { Camera } from '../engine/camera.js';
import { FinisherDirector } from '../engine/finishers.js';
import { MatchStats } from '../engine/stats.js';
import { SeededRNG } from '../engine/rng.js';
import { ReplayRecorder, ReplayPlayer } from '../engine/replay.js';
import { TrainingController } from './training.js';
import { TrialController } from './trials.js';
import { BossController, BOSS_CONFIG } from './boss.js';
import { triggerVibration } from '../engine/gamepad.js';
import { storage } from '../engine/storage.js';
import { BALANCE, CHARACTERS } from '../data/characters.js';
import { ARENAS } from '../data/arenas.js';
import { drawText } from '../engine/pixelfont.js';
import { W, H } from '../engine/renderer.js';

const SUPER_FREEZE_FRAMES = 21; // ~0.35 detik pada 60 FPS
const CHAR_INTRO_FRAMES = 96;   // ~1.6 detik intro karakter & dialog Rivalry (bisa di-skip)
const KO_LOGIC_FRAMES = 18;     // 18 frame @ 0.2x slowmo = tepat 1.50 detik waktu nyata (100% deterministik!)
const ANNOUNCE_FRAMES = 120;    // tepat 2.00 detik @ 60 FPS
const MATCH_END_FRAMES = 144;   // tepat 2.40 detik @ 60 FPS

/**
 * FASE 5: Dialog Rivalry khusus matchup (murni presentasi, 0 perubahan stat/damage).
 * Memakai karakter ASCII aman untuk pixel font 5x7.
 */
const RIVALRY_DIALOGUES = {
  kaze_titan: {
    p1: 'KAZE: BAJA TEBALMU TAKKAN MENAHAN BILAH CYAN INI!',
    p2: 'TITAN-X: PEDANG KUNO VS REAKTOR TEMPUR. ANALISIS: KALAH.',
  },
  titan_kaze: {
    p1: 'TITAN-X: TARGET BERPEDANG TERDETEKSI. PROTOKOL HANCURKAN.',
    p2: 'KAZE: MESIN DINGIN... MARI UJI SEBERAPA CEPAT REAKSIMU!',
  },
  volt_sora: {
    p1: 'VOLT: TERUSLAH MELOMPAT! SATU TINJU PETIRKU CUKUP!',
    p2: 'SORA: KEKUATAN TAK ADA ARTINYA BILA TAK BISA MENYENTUHKU.',
  },
  sora_volt: {
    p1: 'SORA: KECEPATAN MENGALAHKAN OTOT KASAR, BRAWLER!',
    p2: 'VOLT: HEH, TUNGGU SAAT THUNDER RUSH MENGEJARMU!',
  },
  kaze_sora: {
    p1: 'KAZE: BAYANGAN YANG LINCAH... TAPI PEDANGKU LEBIH TAJAM.',
    p2: 'SORA: COBA IKUTI LANGKAH BULANKU, RONIN!',
  },
  sora_kaze: {
    p1: 'SORA: JANGKAUAN PEDANGMU AKAN KUTEMBUS DALAM SEKEJAP!',
    p2: 'KAZE: MASUKLAH KE JARAK TEBASKU JIKA BERANI.',
  },
  volt_titan: {
    p1: 'VOLT: ROBOT RAKSASA? SEMAKIN BESAR, SEMAKIN SERU DIPUKUL!',
    p2: 'TITAN-X: TINJU ORGANIK TIDAK CUKUP MENEMBUS ARMORKU.',
  },
  titan_volt: {
    p1: 'TITAN-X: TEGANGAN LISTRIK TERDETEKSI. MENYALAKAN PERISAI.',
    p2: 'VOLT: SIAP-SIAP KORSLETING, KALENG RAKSASA!',
  },
  kaze_volt: {
    p1: 'KAZE: TINJU TANPA PRESISI HANYA AKAN TERBELAH.',
    p2: 'VOLT: JAGA JARAK TERUS? SINI KUTEROBOS!',
  },
  volt_kaze: {
    p1: 'VOLT: PEDANG NEONMU KEREN, TAPI TINJUKU LEBIH CEPAT!',
    p2: 'KAZE: BUKTIKAN DI ARENA, STREET BRAWLER.',
  },
  sora_titan: {
    p1: 'SORA: TERLALU LAMBAT UNTUK MENANGKAPKU, MECHA!',
    p2: 'TITAN-X: SATU HANTAMAN PISTON SUDAH CUKUP MENJATUHKANMU.',
  },
  titan_sora: {
    p1: 'TITAN-X: MENGUNCI TARGET BERKECEPATAN TINGGI.',
    p2: 'SORA: KUNCI SAJA BAYANGANKU!',
  },
};

export function getRivalryDialogue(f1, f2, isBossBattle = false) {
  if (isBossBattle) {
    return {
      p1: `${f1.name}: INTI OMEGA... AKU AKAN MENGHENTIKANMU DI SINI!`,
      p2: 'OMEGA CORE: SISTEM TEMPUR FASE 1 AKTIF. TUNJUKKAN BATASMU!',
      isRivalry: true,
    };
  }
  const key = `${f1.data.id}_${f2.data.id}`;
  if (RIVALRY_DIALOGUES[key]) {
    return { ...RIVALRY_DIALOGUES[key], isRivalry: true };
  }
  if (f1.data.id === f2.data.id) {
    return {
      p1: `${f1.name}: BAYANGANKU SENDIRI? MARI BUKTIKAN SIAPA YANG ASLI!`,
      p2: `${f2.name}: TAK ADA RUANG UNTUK DUA PETARUNG YANG SAMA!`,
      isRivalry: true,
    };
  }
  return {
    p1: `${f1.name}: SIAP BERTARUNG!`,
    p2: `${f2.name}: TUNJUKKAN KEMAMPUANMU!`,
    isRivalry: false,
  };
}

export class Match {
  /**
   * @param cfg { p1, p2, p1Palette, p2Palette, arena, difficulty, mode, roundsToWin, p1StartHp, ... }
   * @param svc { audio, input, renderer, settings }
   */
  constructor(cfg, svc) {
    this.cfg = { mode: 'versus', ...cfg };
    this.audio = svc.audio;
    this.input = svc.input;
    this.renderer = svc.renderer;
    this.settings = svc.settings;

    this.arena = ARENAS[cfg.arena] || ARENAS.dojo;
    this.mode = this.cfg.mode;
    this.isReplay = !!cfg.replayData;
    this.training = this.mode === 'training';
    this.trials = this.mode === 'trials';
    this.bossBattle = !!cfg.bossBattle || this.mode === 'boss';
    this.pvp = this.mode === 'pvp';
    this.roundsToWin = this.cfg.roundsToWin || BALANCE.roundsToWin;

    // Seed PRNG deterministik untuk AI & Replay Match
    const seed = this.isReplay
      ? cfg.replayData.seed
      : (cfg.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0));
    this.rng = new SeededRNG(seed);

    // Palette Swap: jika Mirror Match memakai warna sama, P2 otomatis memakai warna alternatif
    const p1Pal = cfg.p1Palette ?? 0;
    let p2Pal = cfg.p2Palette ?? 0;
    if (cfg.p1 === cfg.p2 && p2Pal === p1Pal) {
      const len = (CHARACTERS[cfg.p2].palettes || []).length || 4;
      p2Pal = (p1Pal + 1) % len;
    }

    this.fighters = [
      new Fighter(CHARACTERS[cfg.p1], 0, p1Pal),
      new Fighter(CHARACTERS[cfg.p2], 1, p2Pal),
    ];

    // Konfigurasi Boss Battle Khusus ("OMEGA CORE"): 2 fase adil, 240 HP, damage tetap asli
    if (this.bossBattle) {
      const boss = this.fighters[1];
      boss.name = cfg.bossName || BOSS_CONFIG.name;
      boss.maxHp = cfg.bossMaxHp || BOSS_CONFIG.maxHp;
      boss.hp = boss.maxHp;
      boss.hpGhost = boss.maxHp;
    }

    // Pengendali lawan: Replay / PvP / Training / Trials / Boss Battle / AI standar
    this.bossCtrl = this.bossBattle ? new BossController(this.fighters[1], this.fighters[0], this.rng) : null;
    if (this.isReplay || this.training || this.trials || this.pvp || this.bossBattle) {
      this.ai = null;
    } else {
      this.ai = new AIController(this.fighters[1], this.fighters[0], cfg.difficulty, this.rng);
    }

    this.vfx = new VFX();
    this.camera = new Camera(W, H);
    this.finisher = new FinisherDirector();
    this.stats = new MatchStats();
    this.trainingCtrl = this.training ? new TrainingController(this) : null;
    this.trialCtrl = this.trials ? new TrialController(this, cfg.p1, cfg.trialIndex || 0) : null;
    this.replayPlayer = this.isReplay ? new ReplayPlayer(cfg.replayData) : null;
    this.recorder = (!this.isReplay && !this.training && !this.trials)
      ? new ReplayRecorder({ ...this.cfg, p1Palette: p1Pal, p2Palette: p2Pal }, this.rng.initialSeed)
      : null;

    // Alias kompatibilitas dengan v2.0
    this.trainingOpts = this.trainingCtrl ? this.trainingCtrl.opts : {
      infMeter: false, modeEnabled: true, camEffects: true, vfxIntensity: 'normal',
    };
    this.dmgStats = this.trainingCtrl ? this.trainingCtrl.dmgStats : {
      lastHit: 0, comboTotal: 0, normalHit: 0, modeHit: 0, scalingPct: 100,
    };

    this.world = {
      hitstop: 0,
      tick: 0,
      projectiles: [],
      training: this.training || this.trials,
      finisherActive: false,
      emit: (type, data) => this.onEvent(type, data),
    };

    // Efek reaktif visual arena (100% visual, tidak mengubah fisika/damage)
    this.arenaFx = {
      moonPulse: 0,
      neonSurge: 0,
      lavaSurge: 0,
      stormLightning: 0,
      stormGust: 0,
    };

    // State Super Freeze & Cut-In (0.35 detik saat Special L aktif)
    this.superFreeze = { active: false, frames: 0, total: SUPER_FREEZE_FRAMES, fighter: null, moveName: '' };
    this.rivalry = getRivalryDialogue(this.fighters[0], this.fighters[1], this.bossBattle);
    this.introSkipped = false;
    this.pendingSkipIntro = false;
    this.fightFrames = 0;

    this.wins = [0, 0];
    this.round = 1;
    this.paused = false;
    this.ended = false;
    this.onEnd = null;
    this.frameCount = 0;
    this.bgTime = 0;
    this.banner = null;
    this.lastSigCombo = null;
    this.timer = BALANCE.roundTime * 60;
    this.koWinner = null;
    this.koFrames = 0;
    this.announceFrames = 0;
    this.endFrames = 0;
    this.announceT = 0;
    this.endT = 0;
    this.lastDeny = -99;

    if (this.input.setPvpMode) this.input.setPvpMode(this.pvp);
    this.startRound();
    this.audio.playMusic('battle', this.arena.music);
  }

  destroy() {
    if (this.input.setPvpMode) this.input.setPvpMode(false);
    if (this.input.releaseAll) this.input.releaseAll();
    this.audio.setMusicDuck(false);
    this.audio.setBattleTension(false);
    this.audio.stopMusic();
  }

  get timeScale() {
    if (this.paused) return 0;
    if (this.replayPlayer) {
      const ts = this.replayPlayer.getTimeScale();
      if (ts === 0) return 0;
      return ts * this.vfx.timeScale;
    }
    if (this.trainingCtrl) {
      const ts = this.trainingCtrl.getTimeScale();
      if (ts === 0) return 0;
      return ts * this.vfx.timeScale;
    }
    return this.vfx.timeScale;
  }

  /**
   * Melewati animasi Intro & dialog Rivalry Ronde 1.
   * Jika dipanggil dari tombol keyboard (Enter/Space) di antara frame, set
   * `deferred = true` agar sinkron di titik pasti `update()` demi 0 desync Replay!
   */
  skipIntro(deferred = false) {
    if (this.phase !== 'charIntro') return false;
    if (deferred) {
      this.pendingSkipIntro = true;
      return true;
    }
    this.pendingSkipIntro = false;
    this.introSkipped = true;
    if (this.recorder && this.recorder.introSkipFrame < 0) {
      this.recorder.introSkipFrame = this.frameCount;
    }
    for (const f of this.fighters) {
      if (f.state === STATE.INTRO) f.setState(STATE.IDLE);
    }
    this.phase = 'intro';
    this.phaseFrame = 0;
    this.banner = null;
    return true;
  }

  /** Memutar ulang Replay dari frame 0 secara deterministik. */
  restartReplay() {
    if (!this.replayPlayer) return;
    this.rng.reset(this.replayPlayer.data.seed);
    this.replayPlayer.reset();
    this.stats = new MatchStats();
    this.wins = [0, 0];
    this.round = 1;
    this.frameCount = 0;
    this.fightFrames = 0;
    this.ended = false;
    this.introSkipped = false;
    this.pendingSkipIntro = false;
    this.startRound();
  }

  togglePause() {
    if (this.phase === 'matchEnd') return;
    this.paused = !this.paused;
    // Pastikan TIDAK ada tombol tertahan sebelum maupun setelah pause (P1/P2/Gamepad)
    if (this.input.releaseAll) this.input.releaseAll();
    this.audio.setMusicDuck(this.paused);
  }

  vibrate(ms) {
    if (this.training) return;
    const en = storage.getPrefs().vibration !== false;
    triggerVibration(ms, en);
  }

  /* ------------------------------------------------------------------
   * ALUR RONDE
   * ------------------------------------------------------------------ */
  startRound() {
    const [a, b] = this.fighters;
    const p1StartHp = (this.mode === 'survival' && this.round === 1 && this.cfg.p1StartHp)
      ? this.cfg.p1StartHp : null;
    a.reset(150, 1, p1StartHp);
    b.reset(330, -1, null, this.bossBattle ? (this.cfg.bossMaxHp || BOSS_CONFIG.maxHp) : null);
    this.world.projectiles.length = 0;
    this.world.hitstop = 0;
    this.world.finisherActive = false;
    this.vfx.clear();
    this.camera.reset();
    this.finisher.reset();
    this.superFreeze.active = false;
    this.superFreeze.frames = 0;
    this.arenaFx = { moonPulse: 0, neonSurge: 0, lavaSurge: 0, stormLightning: 0, stormGust: 0 };
    if (this.ai) this.ai.reset();
    if (this.bossCtrl) this.bossCtrl.reset();
    if (this.trainingCtrl) this.trainingCtrl.reset();
    this.timer = BALANCE.roundTime * 60;
    this.phaseFrame = 0;
    this.koFrames = 0;
    this.announceFrames = 0;
    this.endFrames = 0;
    this.lastSigCombo = null;
    this.koWinner = null;

    if (this.trials && this.trialCtrl) {
      this.phase = 'fight';
      this.trialCtrl.resetPosition();
      this.banner = null;
    } else if (this.training) {
      this.phase = 'fight';
      this.banner = { age: 0, text: 'TRAINING', color: '#00f0ff', scale: 5, sub: 'ATUR DUMMY DI PANEL BAWAH' };
      a.energy = BALANCE.maxEnergy;
      b.energy = BALANCE.maxEnergy;
    } else if (this.round === 1 && !this.cfg.skipIntro) {
      // FASE 5: Intro khusus setiap karakter + Dialog Rivalry di Ronde 1 (bisa di-skip!)
      this.phase = 'charIntro';
      a.setState(STATE.INTRO);
      b.setState(STATE.INTRO);
      a.introFrame = 0;
      b.introFrame = 0;
      this.banner = null;
    } else {
      this.phase = 'intro';
      this.banner = null;
    }
  }

  setBanner(b) { this.banner = { age: 0, ...b }; }

  /** Memicu preview Cinematic Finisher di Training Mode tanpa mengubah Match Mode. */
  triggerFinisherPreview() {
    if (!this.training || this.finisher.active) return false;
    const [f1, f2] = this.fighters;
    const dir = f2.x >= f1.x ? 1 : -1;
    f1.x = Math.max(STAGE.wallLeft + 50, Math.min(STAGE.wallRight - 110, f1.x));
    f2.x = Math.max(STAGE.wallLeft + 50, Math.min(STAGE.wallRight - 50, f1.x + dir * 72));
    this.finisher.start(f1, f2, dir, true);
    this.world.finisherActive = true;
    return true;
  }

  /** Dipanggil saat salah satu petarung K.O. */
  startKO(k0, k1) {
    this.phase = 'ko';
    this.koFrames = KO_LOGIC_FRAMES;
    this.world.projectiles.length = 0;
    this.koWinner = k0 && k1 ? -1 : (k0 ? 1 : 0);
    for (const [i, f] of this.fighters.entries()) {
      if (!(i === 0 ? k0 : k1)) continue;
      this.vfx.explosion(f.x, f.y - 26, f.colors.accent, 80);
    }
    // Interaksi Arena saat K.O. (visual murni)
    if (this.arena.id === 'dojo' || this.arena.id === 'sky_citadel' || this.arena.id === 'cherry_plaza') this.arenaFx.moonPulse = 1.0;
    else if (this.arena.id === 'storm') { this.arenaFx.stormLightning = 1.0; this.arenaFx.stormGust = 1.0; }
    else if (this.arena.id === 'neon' || this.arena.id === 'cyber_grid' || this.arena.id === 'sunset_pier') this.arenaFx.neonSurge = 1.0;
    else if (this.arena.id === 'magma' || this.arena.id === 'glacier_aurora' || this.arena.id === 'canyon_bridge') this.arenaFx.lavaSurge = 1.0;

    this.vfx.startSlowmo(0.2, 1.55);
    this.vfx.flash(1, '#ffffff');
    this.vfx.shake(8, 26);
    this.audio.play('ko');
    this.vibrate(70);
  }

  /** Mengumumkan hasil ronde (K.O. / TIME UP) dan memberi poin + pose Victory / Defeat unik. */
  beginAnnounce(text, winner, color) {
    this.phase = 'announce';
    this.announceT = 0;
    this.announceFrames = 0;
    this.roundWinner = winner;
    if (winner === -1) { this.wins[0]++; this.wins[1]++; } else this.wins[winner]++;
    for (const [i, f] of this.fighters.entries()) {
      if (f.state === STATE.KO) continue;
      f.clearMove();
      if (winner === i) f.setState(STATE.WIN);
      else if (winner !== -1) f.setState(STATE.DEFEAT); // FASE 6: Animasi kekalahan unik saat Time Up
    }
    const sub = winner === -1 ? 'SERI!' : `${this.fighters[winner].name} (${winner === 0 ? 'P1' : (this.pvp ? 'P2' : (this.bossBattle ? 'BOSS' : 'CPU'))}) MENANG RONDE`;
    this.setBanner({ text, color, scale: 8, sub, glow: color });
  }

  finishRound() {
    const need = this.roundsToWin;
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
    this.endFrames = 0;
    this.matchWinner = mw;
    this.vfx.clear();
    if (mw === -1) {
      this.setBanner({ text: 'SERI', color: '#cfd0ff', scale: 8 });
    } else {
      const winSub = this.isReplay
        ? 'REPLAY SELESAI'
        : this.pvp
          ? (mw === 0 ? 'PEMAIN 1 MENANG!' : 'PEMAIN 2 MENANG!')
          : (mw === 0 ? (this.bossBattle ? 'OMEGA CORE DIKALAHKAN!' : 'SELAMAT, KAMU MENANG!') : 'COBA LAGI!');
      this.setBanner({
        text: this.fighters[mw].name + ' MENANG!',
        color: this.fighters[mw].colors.accent,
        scale: 5,
        sub: winSub,
      });
      this.audio.play(mw === 0 || this.pvp ? 'win' : 'lose');
    }
  }

  /* ------------------------------------------------------------------
   * UPDATE LOGIKA (langkah tetap 1/60 detik)
   * ------------------------------------------------------------------ */
  update() {
    if (this.paused) return;
    if (this.replayPlayer && this.replayPlayer.paused) {
      if (this.replayPlayer.stepAllowance <= 0) return;
      this.replayPlayer.stepAllowance--;
    }
    if (this.trainingCtrl && this.trainingCtrl.opts.frameStepPaused) {
      if (this.trainingCtrl.stepAllowance <= 0) return;
      this.trainingCtrl.stepAllowance--;
    }

    this.frameCount++;
    this.world.tick = this.frameCount;
    if (this.banner) this.banner.age++;
    if (this.lastSigCombo && --this.lastSigCombo.timer <= 0) this.lastSigCombo = null;

    // Redupkan intensitas visual reaktif arena secara halus tiap frame
    this.arenaFx.moonPulse = Math.max(0, this.arenaFx.moonPulse - 0.014);
    this.arenaFx.neonSurge = Math.max(0, this.arenaFx.neonSurge - 0.032);
    this.arenaFx.lavaSurge = Math.max(0, this.arenaFx.lavaSurge - 0.02);
    this.arenaFx.stormLightning = Math.max(0, this.arenaFx.stormLightning - 0.045);
    this.arenaFx.stormGust = Math.max(0, this.arenaFx.stormGust - 0.018);

    // SUPER FREEZE & CUT-IN (0.35 detik): bekukan logika tanpa mengubah frame data / hitbox
    if (this.superFreeze.active) {
      if (!this.isReplay) {
        this.input.readPlayer(0);
        if (this.pvp) this.input.readPlayer(1);
      }
      this.vfx.update();
      this.camera.update(this.fighters);
      if (--this.superFreeze.frames <= 0) {
        this.superFreeze.active = false;
        this.superFreeze.fighter = null;
      }
      return;
    }

    // HITSTOP: logika dibekukan beberapa frame saat pukulan kena -> terasa berbobot
    if (this.world.hitstop > 0) {
      this.world.hitstop--;
      this.vfx.update();
      this.camera.update(this.fighters);
      return;
    }

    this.phaseFrame++;
    const [f1, f2] = this.fighters;

    // --- Koreografi Cinematic Finisher (mengambil alih sampai selesai, tanpa double K.O.) ---
    if (this.finisher.active) {
      if (!this.isReplay) {
        this.input.readPlayer(0);
        if (this.pvp) this.input.readPlayer(1);
      }
      const res = this.finisher.update(this);
      this.camera.update(this.fighters);
      if (res && res.done) {
        this.world.finisherActive = false;
        if (res.preview) {
          for (const f of this.fighters) {
            f.hp = f.maxHp; f.hpGhost = f.maxHp;
            f.y = STAGE.floorY; f.onGround = true; f.vx = 0; f.vy = 0;
            f.setState(STATE.IDLE);
          }
          this.camera.reset();
        } else {
          this.startKO(res.loser === f1, res.loser === f2);
        }
      }
      return;
    }

    // --- FASE 5: Character Intro & Rivalry Dialogue (Ronde 1, bisa di-skip) ---
    if (this.phase === 'charIntro') {
      const r1 = this.isReplay ? EMPTY_INPUT : this.input.readPlayer(0);
      const r2 = (!this.isReplay && this.pvp) ? this.input.readPlayer(1) : EMPTY_INPUT;
      if (this.replayPlayer) {
        const sk = this.replayPlayer.data.introSkipFrame;
        if (sk != null && sk >= 0 && this.frameCount >= sk) {
          this.skipIntro(false);
        }
      } else if (this.pendingSkipIntro || (this.phaseFrame > 8 && (r1.punch || r1.kick || r2.punch || r2.kick))) {
        this.skipIntro(false);
      }
      if (this.phase === 'charIntro') {
        f1.update(EMPTY_INPUT, f2, this.world);
        f2.update(EMPTY_INPUT, f1, this.world);
        if (this.phaseFrame === 1) this.camera.focus(f1.x, f1.y - 34, 1.12, 42, 2);
        if (this.phaseFrame === 48) this.camera.focus(f2.x, f2.y - 34, 1.12, 42, 2);
        this.vfx.update();
        this.camera.update(this.fighters);
        if (this.phaseFrame >= CHAR_INTRO_FRAMES) {
          for (const f of this.fighters) if (f.state === STATE.INTRO) f.setState(STATE.IDLE);
          this.phase = 'intro';
          this.phaseFrame = 0;
        }
        return;
      }
    }

    // --- Alur intro ronde (ROUND 1 -> FIGHT!) ---
    if (this.phase === 'intro') {
      if (this.phaseFrame === 1) {
        const title = this.introTitle();
        this.setBanner({ text: title, color: this.cfg.isBoss ? '#ff5a66' : '#ffffff', scale: title.length > 11 ? 4 : 6 });
        this.audio.play('round');
      }
      if (this.phaseFrame === 70) { this.setBanner({ text: 'FIGHT!', color: '#ffe14a', scale: 9, glow: '#ff8a00' }); this.audio.play('fight'); }
      if (this.phaseFrame === 74) this.phase = 'fight';
      if (this.phaseFrame > 74) this.banner = null;
    }
    if (this.phase === 'fight' && this.banner && this.banner.age > 36) this.banner = null;

    // Pastikan tidak ada karakter tertinggal di STATE.INTRO saat pertarungan aktif
    if (this.phase === 'fight') {
      if (f1.state === STATE.INTRO) f1.setState(STATE.IDLE);
      if (f2.state === STATE.INTRO) f2.setState(STATE.IDLE);
    }

    // --- Input Independen P1 & P2 (atau Replay Playback deterministik) ---
    const fighting = this.phase === 'fight';
    let in1 = EMPTY_INPUT;
    let in2 = EMPTY_INPUT;
    if (this.replayPlayer) {
      if (fighting) {
        [in1, in2] = this.replayPlayer.getInputs(this.frameCount);
        if (this.bossCtrl) this.bossCtrl.checkPhaseTransition(this.world);
      }
      this.replayPlayer.verifyChecksum(this.frameCount, this);
    } else {
      const raw1 = this.input.readPlayer(0);
      const raw2 = this.pvp ? this.input.readPlayer(1) : EMPTY_INPUT;
      in1 = fighting ? raw1 : EMPTY_INPUT;
      if (fighting) {
        if (this.pvp) in2 = raw2;
        else if (this.bossCtrl) in2 = this.bossCtrl.update(this.world);
        else if (this.ai) in2 = this.ai.update(this.world);
        else if (this.trainingCtrl) in2 = this.trainingCtrl.getDummyInput(f1, f2, this.world);
        else if (this.trialCtrl) in2 = this.trialCtrl.getDummyInput();
      }
      if (this.recorder && fighting) {
        this.recorder.recordFrame(this.frameCount, in1, in2, this);
      }
    }
    if (this.trainingCtrl && fighting) this.trainingCtrl.recordInput(in1, f1);

    // --- FASE 1: Cek CLASH terlebih dahulu jika kedua hitbox aktif sudah bertabrakan ---
    if (fighting) checkClash(f1, f2, this.world);

    // --- Update petarung, proyektil, tabrakan badan ---
    // Bergantian urutan update tiap frame agar P1 dan P2 adil (0 bias frame pertama!)
    if (this.frameCount & 1) {
      f2.update(in2, f1, this.world);
      if (!this.finisher.active && !this.superFreeze.active) f1.update(in1, f2, this.world);
    } else {
      f1.update(in1, f2, this.world);
      if (!this.finisher.active && !this.superFreeze.active) f2.update(in2, f1, this.world);
    }
    if (this.finisher.active || this.superFreeze.active) {
      this.camera.update(this.fighters);
      return;
    }

    for (const p of this.world.projectiles) p.update(p.owner === f1 ? f2 : f1, this.world);
    this.world.projectiles = this.world.projectiles.filter((p) => !p.dead);
    separateFighters(f1, f2);

    // Kamera mengikuti momen Grab aktif (fokus kedua karakter)
    if (f1.state === STATE.THROW_HOLD || f2.state === STATE.THROW_HOLD) {
      this.camera.track((f1.x + f2.x) / 2, (f1.y + f2.y) / 2 - 32, 1.16, 2);
    }

    this.updateTrails();
    this.vfx.update();
    this.camera.update(this.fighters);

    // --- Training Mode 2.0 / Combo Trials ---
    if (this.trainingCtrl) {
      this.trainingCtrl.postUpdate();
      return;
    }
    if (this.trialCtrl) {
      this.trialCtrl.postUpdate();
      return;
    }

    // --- Transisi K.O., Announce, & Match End berbasis frame tetap (100% deterministik untuk Replay!) ---
    if (this.phase === 'ko') {
      if (--this.koFrames <= 0) {
        this.vfx.slow.remaining = 0;
        this.beginAnnounce('K.O.', this.koWinner, '#ff3b4a');
      }
      return;
    }
    if (this.phase === 'announce') {
      if (++this.announceFrames >= ANNOUNCE_FRAMES) this.finishRound();
      return;
    }
    if (this.phase === 'matchEnd') {
      if (++this.endFrames >= MATCH_END_FRAMES && !this.ended) {
        this.emitMatchEnd();
      }
      return;
    }

    // --- K.O. / waktu habis & intensitas musik klimaks ---
    if (this.phase === 'fight') {
      this.fightFrames++;
      const need = this.roundsToWin;
      const isFinalRound = need > 1 && this.wins[0] === need - 1 && this.wins[1] === need - 1;
      const lowHp = (f1.hp / f1.maxHp) <= 0.30 || (f2.hp / f2.maxHp) <= 0.30;
      this.audio.setBattleTension(isFinalRound || lowHp || !!this.cfg.isBoss);

      const k0 = f1.state === STATE.KO, k1 = f2.state === STATE.KO;
      if ((k0 || k1) && !this.finisher.active) this.startKO(k0, k1);
      else {
        this.timer--;
        if (this.timer <= 0) {
          const r1 = f1.hp / f1.maxHp, r2 = f2.hp / f2.maxHp;
          const w = Math.abs(r1 - r2) < 1e-6 ? -1 : (r1 > r2 ? 0 : 1);
          this.beginAnnounce('TIME UP', w, '#ffe14a');
        }
      }
    } else if (this.phase === 'intro') {
      const need = this.roundsToWin;
      this.audio.setBattleTension((need > 1 && this.wins[0] === need - 1 && this.wins[1] === need - 1) || !!this.cfg.isBoss);
    }
  }

  emitMatchEnd() {
    if (this.ended) return;
    this.ended = true;
    const [f1, f2] = this.fighters;
    const replayData = this.recorder ? this.recorder.finalize(this, this.matchWinner, this.wins) : null;
    if (replayData && this.recorder.introSkipFrame >= 0) {
      replayData.introSkipFrame = this.recorder.introSkipFrame;
    }
    if (this.replayPlayer && this.replayPlayer.data.finalChecksum && !this.replayPlayer.desyncDetected) {
      this.replayPlayer.verifyChecksum(this.frameCount, this);
    }
    if (this.onEnd) this.onEnd({
      mode: this.mode,
      isReplay: this.isReplay,
      bossBattle: this.bossBattle,
      tournamentMode: !!this.cfg.tournamentMode,
      swapped: !!this.cfg.swapped,
      winner: this.matchWinner,
      wins: [...this.wins],
      p1: this.cfg.p1,
      p2: this.cfg.p2,
      p1Palette: f1.paletteIndex,
      p2Palette: f2.paletteIndex,
      arena: this.cfg.arena,
      difficulty: this.cfg.difficulty,
      p1Hp: f1.hp,
      p1HpRatio: f1.hp / Math.max(1, f1.maxHp),
      elapsedSec: Math.round((this.fightFrames / 60) * 10) / 10,
      stats: this.stats.snapshot(),
      replayData,
    });
  }

  introTitle() {
    if (this.mode === 'survival') return `SURVIVAL #${(this.cfg.survivalStreak || 0) + 1}`;
    if (this.bossBattle && this.round === 1) return 'BOSS: OMEGA CORE';
    if (this.cfg.roundTitle && this.round === 1) return this.cfg.roundTitle;
    if (this.mode === 'arcade' && this.cfg.isBoss && this.round === 1) return 'FINAL BOSS';
    const need = this.roundsToWin;
    return (need > 1 && this.wins[0] === need - 1 && this.wins[1] === need - 1) ? 'FINAL ROUND' : 'ROUND ' + this.round;
  }

  /** Jejak partikel selama jurus spesial aktif, charge Unblockable, & proyektil. */
  updateTrails() {
    const vfx = this.vfx;
    for (const f of this.fighters) {
      if (f.modeActive && f.tick % 4 === 0 && f.state !== STATE.KO) {
        vfx.modeAura(f.x, f.y, f.data.id);
      }
      if (f.isAttacking() && f.moveKey === 'unblock' && f.phase() === 'startup') {
        if (f.atkFrame % 2 === 0) {
          const col = f.colors.accent;
          vfx.unblockCharge(f.x, f.y - f.data.body.height * 0.58, col, 2);
        }
        continue;
      }
      if (!f.activeNow || !f.move) continue;
      const m = f.move, c = f.colors;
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
      if (p.age % 2 === 0) vfx.sparkTrail(p.x - p.dir * 8, p.y, p.owner.colors.accent, 1);
    }
  }

  /* ------------------------------------------------------------------
   * EVENT dari Fighter -> MatchStats + VFX + Arena Interaction + Audio + Camera
   * ------------------------------------------------------------------ */
  onEvent(type, e) {
    // Catat statistik pertandingan 100% dari event combat nyata
    this.stats.onEvent(type, e, this.fighters);

    const { vfx, audio } = this;
    const aid = this.arena.id;

    switch (type) {
      case 'jump':
        audio.play('jump');
        vfx.dust(e.fighter.x, e.fighter.y, 4);
        break;
      case 'land':
        if (e.power > 1.5) {
          vfx.dust(e.fighter.x, e.fighter.y, 6);
          audio.play('land');
          // Interaksi Arena saat mendarat / knockdown (visual murni)
          if (aid === 'storm' || aid === 'sunset_pier') vfx.arenaImpactFx(aid, 'land', e.fighter.x, e.fighter.y, e.fighter.facing);
          if ((aid === 'magma' || aid === 'canyon_bridge' || aid === 'glacier_aurora') && (e.fighter.state === STATE.KNOCKDOWN || e.fighter.state === STATE.KO)) {
            vfx.arenaImpactFx(aid, 'knockdown', e.fighter.x, e.fighter.y, e.fighter.facing);
          }
        }
        break;
      case 'dash':
        audio.play('dash');
        vfx.dust(e.fighter.x, e.fighter.y, 7, -e.fighter.dashDir);
        if ((aid === 'neon' || aid === 'sunset_pier') && e.fighter.onGround) vfx.arenaImpactFx(aid, 'splash', e.fighter.x, e.fighter.y, e.fighter.dashDir);
        break;
      case 'techRollStart':
        audio.play('dash');
        vfx.techRollFx(e.fighter.x, e.fighter.y, e.dir, e.fighter.data.id, true);
        if (aid === 'neon') vfx.arenaImpactFx('neon', 'splash', e.fighter.x, e.fighter.y, e.dir);
        break;
      case 'techRollTrail':
        vfx.techRollFx(e.fighter.x, e.fighter.y, e.dir, e.fighter.data.id, false);
        break;
      case 'deny':
        if (this.frameCount - this.lastDeny > 20) { this.lastDeny = this.frameCount; audio.play('deny'); }
        break;
      case 'special': {
        const f = e.fighter, c = f.colors;
        audio.play('special');
        vfx.ring(f.x, f.y - 26, c.accent, 6, 44, 26);
        vfx.explosion(f.x, f.y - 24, c.accent, 22);
        vfx.flash(0.22, c.accent);
        vfx.shake(2, 8);
        // FASE 4: Super Freeze & Cut-In (~0.35s) — tidak mengubah hitbox/frame data/blockability
        this.superFreeze = {
          active: true,
          frames: SUPER_FREEZE_FRAMES,
          total: SUPER_FREEZE_FRAMES,
          fighter: f,
          moveName: (e.move && e.move.name) || 'SPECIAL',
        };
        this.camera.focus(f.x, f.y - 30, 1.18, 22, 4);
        // FASE 5: Arena Interaction saat Special
        if (aid === 'magma' || aid === 'glacier_aurora') this.arenaFx.lavaSurge = 1.0;
        else if (aid === 'neon' || aid === 'cyber_grid' || aid === 'sunset_pier') this.arenaFx.neonSurge = 0.95;
        else if (aid === 'sky_citadel' || aid === 'cherry_plaza') this.arenaFx.moonPulse = 0.9;
        else if (aid === 'storm') this.arenaFx.stormGust = 0.85;
        break;
      }
      case 'modeActivate': {
        const f = e.fighter, mc = e.mode;
        audio.play(mc.sfx || 'special');
        vfx.modeActivate(f.x, f.y - 30, f.data.id, f.colors.accent, mc.name);
        vfx.flash(0.2, f.colors.accent);
        vfx.shake(3, 10);
        this.camera.focus(f.x, f.y - 30, 1.14, 14, 3);
        break;
      }
      case 'modeEnd': {
        const f = e.fighter;
        vfx.ring(f.x, f.y - 26, f.colors.accent, 20, 4, 10);
        break;
      }
      case 'phantomStep': {
        audio.play('dash');
        vfx.techRollFx(e.fighter.x, e.fighter.y, e.dir, 'kaze', true);
        if (aid === 'neon') vfx.arenaImpactFx('neon', 'splash', e.fighter.x, e.fighter.y, e.dir);
        break;
      }
      case 'perfectDodge': {
        const d = e.defender;
        audio.play('perfectDodge');
        vfx.perfectDodge(d.x, d.y - 30, d.colors.accent);
        vfx.flash(0.1, d.colors.accent);
        break;
      }
      case 'reversalStart': {
        const f = e.fighter, m = e.move;
        audio.play('reversal');
        vfx.popup(f.x, f.y - f.data.body.height - 14, m.name + '!', f.colors.accent, 38);
        break;
      }
      case 'finisherKO': {
        if (!this.finisher.active && !this.training) {
          this.finisher.start(e.attacker, e.defender, e.dir, false);
          this.world.finisherActive = true;
        }
        break;
      }
      case 'unblockCharge': {
        const f = e.fighter, col = f.colors.accent;
        audio.play(e.move.chargeSfx || 'unblockCharge');
        vfx.ring(f.x, f.y - f.data.body.height * 0.58, col, 28, 6, 16);
        vfx.unblockCharge(f.x, f.y - f.data.body.height * 0.58, col, 10);
        break;
      }
      case 'feint': {
        const f = e.fighter;
        audio.play('feint');
        vfx.dust(f.x, f.y, 6, f.facing);
        vfx.popup(f.x, f.y - f.data.body.height - 10, 'FEINT!', f.colors.accent, 28);
        break;
      }
      case 'armorHit': {
        audio.play('armorHit');
        vfx.armorSpark(e.point.x, e.point.y);
        vfx.shake(2, 5);
        break;
      }
      case 'grabCatch': {
        audio.play('grabCatch');
        vfx.ring(e.defender.x, e.defender.y - 32, '#ffe14a', 4, 22, 10);
        vfx.popup(e.defender.x, e.defender.y - e.defender.data.body.height - 14, 'J=BREAK!', '#ffe14a', 14);
        break;
      }
      case 'throwBreak': {
        audio.play('throwBreak');
        vfx.throwBreak(e.x, e.y);
        vfx.shake(3, 6);
        vfx.flash(0.14, '#00f0ff');
        break;
      }
      case 'throwMid': {
        const { attacker, defender, move } = e;
        if (move.throwType === 'thunder_suplex') {
          vfx.hitSparks(defender.x, defender.y - 26, attacker.colors.accent2, 1.4, attacker.facing);
        } else if (move.throwType === 'phantom_reversal') {
          vfx.dust(attacker.x, attacker.y, 5, -attacker.facing);
        } else if (move.throwType === 'celestial_spin') {
          vfx.ring(attacker.x, attacker.y - 24, attacker.colors.accent, 4, 24, 10);
        }
        break;
      }
      case 'throwImpact': {
        const { attacker, move, point, dir } = e;
        audio.play(move.heavySlam ? 'throwSlamTitan' : 'throwSlam');
        vfx.throwSlam(point.x, point.y, attacker.colors.accent, {
          heavySlam: move.heavySlam, throwType: move.throwType, dir,
        });
        vfx.shake(move.shake || 5, move.heavySlam ? 20 : 12);
        if (move.heavySlam) vfx.flash(0.26, attacker.colors.accent);
        if (aid === 'dojo') vfx.arenaImpactFx('dojo', 'heavy', point.x, point.y, dir);
        if (aid === 'magma') vfx.arenaImpactFx('magma', 'knockdown', point.x, STAGE.floorY, dir);
        if (aid === 'neon') this.arenaFx.neonSurge = 0.75;
        this.vibrate(move.heavySlam ? 45 : 28);
        break;
      }
      case 'defenseBreak': {
        const d = e.defender;
        vfx.defenseBreak(d.x, d.y - d.data.body.height - 12, e.attacker?.colors?.accent || '#ff5a1a');
        break;
      }
      case 'swing': {
        const f = e.fighter, m = e.move, fx = m.fx;
        audio.play(m.sfx || 'swingLight');
        if (fx) {
          const col = (fx.color === 'accent2') ? f.colors.accent2 : f.colors.accent;
          const oy = fx.oy ?? -32;
          const rev = !m.isLauncher && f.attackAlt === 1 && (m.limb === 'sword' || m.key === 'style');
          vfx.slash(f.x + f.facing * (fx.ox ?? 6), f.y + oy, f.facing, {
            r: fx.radius, from: rev ? fx.to : fx.from, to: rev ? fx.from : fx.to, w: fx.width, color: col, life: fx.life,
          });
          if (fx.ring) vfx.ring(f.x + f.facing * 20, f.y - 6, col, 4, 38, 14);
        }
        if (m.isLauncher) {
          vfx.launcherBurst(f.x + f.facing * 16, f.y - 26, f.facing, m.vfxType, f.colors.accent, false);
          vfx.dust(f.x, f.y, 6, -f.facing);
        }
        if (m.rush || m.dashSpeed) vfx.dust(f.x, f.y, 8, -f.facing);
        break;
      }
      case 'launch': {
        const { attacker, defender, move, point, dir, counterHit, damage } = e;
        if (this.trainingCtrl) this.trainingCtrl.recordHit(attacker, defender, damage);
        if (this.trialCtrl) this.trialCtrl.onHit(attacker, defender, move, damage);
        const col = attacker.colors.accent;
        vfx.launcherBurst(point.x, point.y, dir, move.vfxType, col, true);
        vfx.hitSparks(point.x, point.y, col, 2, dir);
        if (aid === 'dojo') vfx.arenaImpactFx('dojo', 'heavy', point.x, point.y, dir);
        if (counterHit) {
          vfx.counterHit(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 22);
          audio.play('counterHit');
          vfx.shake(7, 13);
          vfx.flash(0.18, '#ffe14a');
          this.camera.focus(point.x, point.y, 1.13, 14, 3);
        } else {
          vfx.popup(defender.x, defender.y - defender.data.body.height - 14, 'LAUNCH!', col, 36);
          audio.play('hitHeavy');
          vfx.shake(move.vfxType === 'titan' ? 6 : 4, 11);
          vfx.flash(0.12, col);
        }
        this.vibrate(30);
        break;
      }
      case 'projectile':
        audio.play('wave');
        break;
      case 'guardbreak': {
        const { attacker, defender, move, point, dir } = e;
        const col = attacker?.colors?.accent || move.color || '#ff5a1a';
        vfx.guardBreak(point.x, point.y, dir, col, defender.x, defender.y - defender.data.body.height - 16);
        if (move.explosionFx) vfx.explosion(point.x, point.y, col, 28);
        audio.play('guardBreak');
        vfx.shake(move.impactShake || 7, 18);
        vfx.flash(0.28, col);
        this.camera.focus(point.x, point.y, 1.16, 16, 3);
        if (aid === 'dojo') vfx.arenaImpactFx('dojo', 'heavy', point.x, point.y, dir);
        if (aid === 'neon') this.arenaFx.neonSurge = 0.85;
        this.vibrate(45);
        break;
      }
      case 'hit': {
        const { attacker, defender, move, point, dir, heavy, counterHit, damage } = e;
        if (this.trainingCtrl) this.trainingCtrl.recordHit(attacker, defender, damage);
        if (this.trialCtrl) this.trialCtrl.onHit(attacker, defender, move, damage);
        const col = attacker.colors.accent;
        vfx.hitSparks(point.x, point.y, col, heavy ? 2 : 1, dir);
        if (move.explosionFx) vfx.explosion(point.x, point.y, col, 26);
        if (heavy || move.unblockable) {
          vfx.arenaImpactFx(aid, 'heavy', point.x, point.y, dir);
          if (aid === 'neon' || aid === 'cyber_grid' || aid === 'sunset_pier') this.arenaFx.neonSurge = Math.max(this.arenaFx.neonSurge, 0.7);
          if (aid === 'storm') this.arenaFx.stormGust = Math.max(this.arenaFx.stormGust, 0.6);
        }
        if (counterHit) {
          vfx.counterHit(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 18);
          audio.play('counterHit');
          vfx.shake(heavy ? 6 : 4, 12);
          vfx.flash(0.16, '#ffe14a');
          this.camera.focus(point.x, point.y, 1.13, 14, 3);
          this.vibrate(32);
        } else {
          audio.play(heavy ? 'hitHeavy' : 'hitLight');
          vfx.shake(move.unblockable ? (move.impactShake || 6) : (heavy ? 4 : 1), heavy ? 11 : 5);
          if (heavy) {
            vfx.flash(move.unblockable ? 0.18 : 0.08, move.unblockable ? col : '#ffffff');
            this.vibrate(24);
          }
          if (move.unblockable) {
            this.camera.focus(point.x, point.y, 1.15, 14, 3);
            vfx.popup(defender.x, defender.y - defender.data.body.height - 16, (move.name || 'UNBLOCKABLE') + '!', col, 44);
          }
        }
        break;
      }
      case 'perfectParry': {
        const { defender, point, dir } = e;
        vfx.perfectParry(point.x, point.y, dir, defender.x, defender.y - defender.data.body.height - 16);
        audio.play('perfectParry');
        vfx.shake(2, 6);
        vfx.flash(0.14, '#00f0ff');
        this.camera.focus(point.x, point.y, 1.14, 14, 3);
        this.vibrate(22);
        break;
      }
      case 'signatureCombo': {
        const { attacker, defender, combo, point, dir } = e;
        const col = attacker.colors.accent;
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
      /* ---- EVENT NEON CLASH 4.0 ---- */
      case 'clash': {
        const { f1, f2, point } = e;
        vfx.clash(point.x, point.y, f1.colors.accent, f2.colors.accent);
        audio.play('clash');
        vfx.shake(4, 10);
        vfx.flash(0.18, '#ffffff');
        this.camera.focus(point.x, point.y, 1.12, 12, 3);
        this.vibrate(25);
        break;
      }
      case 'wallBounce': {
        const { attacker, point, dir } = e;
        vfx.wallImpact(point.x, point.y, -dir, attacker?.colors?.accent || '#ffe14a', true);
        audio.play('wallImpact');
        vfx.shake(5, 11);
        this.camera.focus(point.x, point.y, 1.12, 10, 2);
        this.vibrate(28);
        break;
      }
      case 'wallSplat': {
        const { attacker, point, dir } = e;
        vfx.wallImpact(point.x, point.y, -dir, attacker?.colors?.accent || '#ff8a3a', false);
        audio.play('wallImpact');
        vfx.shake(4, 9);
        this.vibrate(22);
        break;
      }
      case 'burstEscape': {
        const f = e.fighter;
        vfx.burstEscape(f.x, f.y - 28, f.colors.accent);
        audio.play('burst');
        vfx.flash(0.24, f.colors.accent);
        vfx.shake(6, 14);
        this.camera.focus(f.x, f.y - 28, 1.15, 14, 3);
        this.vibrate(35);
        break;
      }
      case 'pushBlock': {
        const f = e.fighter;
        vfx.pushBlock(f.x, f.y - 28, f.facing);
        audio.play('pushBlock');
        vfx.shake(2, 6);
        break;
      }
      case 'delayedWakeup': {
        const f = e.fighter;
        vfx.popup(f.x, f.y - 24, 'DELAY WAKE', '#9aa8ff', 24);
        break;
      }
      case 'bossTelegraph': {
        const b = e.boss;
        audio.play('bossWarn');
        vfx.ring(b.x, b.y - 36, '#ff3b4a', 24, 6, 16);
        break;
      }
      case 'bossPhase2': {
        const b = e.boss;
        audio.play('bossPhase');
        vfx.bossPhase(b.x, b.y - 30);
        vfx.flash(0.32, '#ff3b4a');
        vfx.shake(8, 20);
        this.arenaFx.neonSurge = 1.0;
        this.camera.focus(b.x, b.y - 34, 1.18, 20, 4);
        this.setBanner({ text: 'PHASE 2: OVERDRIVE', color: '#ff3b4a', scale: 4, sub: 'OMEGA CORE MENGAKTIFKAN REAKTOR PENUH!' });
        this.vibrate(50);
        break;
      }
      default: break;
    }
  }

  /* ------------------------------------------------------------------
   * UPDATE WAKTU NYATA (detik)
   * ------------------------------------------------------------------ */
  updateReal(dt) {
    if (this.paused) return;
    if (this.replayPlayer && this.replayPlayer.paused) return;
    this.bgTime += dt * Math.max(0.25, this.timeScale || 0.25);
    this.vfx.updateReal(dt);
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
    this.camera.apply(ctx, sh);
    R.drawArena(ctx, this.arena, this.bgTime, this.arenaFx);

    const [f1, f2] = this.fighters;
    const order = f2.isAttacking() || f2.state === STATE.FINISHER || f1.state === STATE.HITSTUN ? [f1, f2] : [f2, f1];
    for (const f of order) R.drawFighter(ctx, f);
    for (const p of this.world.projectiles) R.drawProjectile(ctx, p, this.frameCount);
    this.vfx.draw(ctx);
    R.drawArenaOverlay(ctx, this.arena, this.bgTime);
    if (this.settings.debug) R.drawDebug(ctx, this);
    ctx.restore();

    // Super Freeze & Cut-In berada di atas dunia & di bawah HUD
    if (this.superFreeze.active) R.drawSuperFreeze(ctx, this.superFreeze);

    // HUD & overlay sinematik selalu di luar transformasi kamera agar HUD tetap stabil
    if (this.finisher.active) R.drawFinisherOverlay(ctx, this.finisher);
    else R.drawHUD(ctx, this);
    if (this.phase === 'charIntro') R.drawIntroOverlay(ctx, this);
    if (this.trials && this.trialCtrl) R.drawTrialsHUD(ctx, this);
    if (this.isReplay && this.replayPlayer) R.drawReplayHUD(ctx, this);
    if (this.banner && !this.superFreeze.active) R.drawBanner(ctx, this.banner);
    this.vfx.drawFlash(ctx, W, H);

    if (this.paused) {
      ctx.fillStyle = 'rgba(0,0,10,0.72)';
      ctx.fillRect(0, 0, W, H);
      drawText(ctx, 'PAUSE', W / 2, 96, { color: '#ffffff', scale: 6, align: 'center', glow: '#00f0ff', shadow: '#000' });
      drawText(ctx, 'TEKAN P / ESC / START UNTUK LANJUT', W / 2, 148, { color: '#9aa0d8', align: 'center' });
    }
  }
}

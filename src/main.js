/* =====================================================================
 * NEON CLASH 3.0 — src/main.js
 * ---------------------------------------------------------------------
 * Titik masuk game:
 *   - Game loop 60 FPS fixed timestep berbasis delta time
 *   - Koordinator seluruh mode: 1P VS AI, 2P Local PvP, Arcade Mode,
 *     Survival Mode, dan Training Mode 2.0
 *   - Integrasi Achievement toast, preferensi mobile (ukuran tombol,
 *     landscape hint, getaran), kontrol sentuh, serta tombol alat HUD.
 * ===================================================================== */

import { AudioEngine } from './engine/audio.js';
import { Input } from './engine/input.js';
import { Renderer } from './engine/renderer.js';
import { Match } from './scenes/match.js';
import { ArcadeRun } from './scenes/arcade.js';
import { SurvivalRun } from './scenes/survival.js';
import { DUMMY_MODES } from './scenes/training.js';
import { storage } from './engine/storage.js';
import { achievements } from './engine/achievements.js';
import { CHARACTERS } from './data/characters.js';
import { Menus } from './ui/menus.js';

const STEP = 1 / 60;
const MAX_STEPS = 5;
const $ = (s) => document.querySelector(s);

/* ---------------- layanan bersama ---------------- */
const audio = new AudioEngine();
const input = new Input(storage);
const renderer = new Renderer();
const settings = { debug: false };

const canvas = $('#game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let match = null;
let arcadeRun = null;
let survivalRun = null;
let trainingDrawerOpen = true;
let acc = 0;
let last = performance.now();

/* ---------------- preferensi mobile & landscape ---------------- */
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
if (isTouchDevice) {
  document.body.classList.add('touch-on');
  trainingDrawerOpen = false; // di mobile mulai tertutup agar arena lega
}

function applyPrefs() {
  const sz = storage.getPrefs().btnSize || 'md';
  document.body.classList.remove('btn-sm', 'btn-md', 'btn-lg');
  document.body.classList.add('btn-' + sz);
}
applyPrefs();

let landscapeDismissed = false;
function checkLandscapeHint() {
  const banner = $('#landscape-banner');
  if (!banner) return;
  const portraitMobile = isTouchDevice && window.innerHeight > window.innerWidth;
  banner.hidden = landscapeDismissed || !portraitMobile;
}
$('#btn-landscape-ok')?.addEventListener('click', () => { landscapeDismissed = true; checkLandscapeHint(); });
window.addEventListener('resize', checkLandscapeHint);
window.addEventListener('orientationchange', checkLandscapeHint);
checkLandscapeHint();

/* ---------------- menu & integrasi seluruh mode ---------------- */
const menus = new Menus({
  audio,
  input,
  renderer,
  onStartMatch: (cfg) => {
    arcadeRun = null;
    survivalRun = null;
    startMatch(cfg);
  },
  onStartArcade: (charId, palette) => {
    survivalRun = null;
    arcadeRun = new ArcadeRun(charId, palette, storage);
    arcadeRun.saveProgress();
    startMatch(arcadeRun.getMatchConfig());
  },
  onResumeArcade: () => {
    survivalRun = null;
    arcadeRun = ArcadeRun.fromSaved(storage);
    if (arcadeRun) startMatch(arcadeRun.getMatchConfig());
  },
  onArcadeNext: () => {
    if (arcadeRun) startMatch(arcadeRun.getMatchConfig());
  },
  onArcadeContinue: () => {
    if (arcadeRun && arcadeRun.useContinue()) startMatch(arcadeRun.getMatchConfig());
  },
  onArcadeGiveUp: () => {
    if (!arcadeRun) { menus.show('title'); return; }
    const go = arcadeRun.giveUp();
    const charId = arcadeRun.charId, pal = arcadeRun.palette;
    arcadeRun = null;
    menus.showResult({
      resultMode: 'arcade_over',
      lastCfg: { p1: charId, p1Palette: pal, mode: 'arcade' },
      charId, palette: pal,
      label: 'ARCADE GAME OVER',
      title: 'GAME OVER',
      scoreText: `SKOR AKHIR: ${go.totalScore}  (REKOR: ${go.highScore})`,
      extraText: `Mencapai Stage ${go.stageReached} / 4`,
      stats: go.journeyStats,
      statsHeading: 'STATISTIK PERJALANAN ARCADE',
      p1Name: CHARACTERS[charId].name,
    });
  },
  onStartSurvival: (charId, palette) => {
    arcadeRun = null;
    survivalRun = new SurvivalRun(charId, palette, storage);
    startMatch(survivalRun.getMatchConfig());
  },
  onSurvivalNext: () => {
    if (survivalRun && !survivalRun.over) startMatch(survivalRun.getMatchConfig());
  },
  onSurvivalRestart: () => {
    if (!survivalRun) { menus.startSelect('survival'); return; }
    const cid = survivalRun.charId, pal = survivalRun.palette;
    survivalRun = new SurvivalRun(cid, pal, storage);
    startMatch(survivalRun.getMatchConfig());
  },
  onPrefsChange: applyPrefs,
  onScreen: (name) => {
    document.body.dataset.screen = name;
    if (name !== 'match') audio.playMusic('lobby');
  },
});

achievements.onUnlock = (a) => menus.showAchievementToast(a);

/* ---------------- alur pertandingan ---------------- */
function startMatch(cfg) {
  audio.unlock();
  menus.lastCfg = cfg;
  if (match) match.destroy();
  match = new Match(cfg, { audio, input, renderer, settings });
  match.onEnd = (res) => {
    endMatch();
    handleMatchResult(res);
  };
  acc = 0;
  input.setEnabled(true);
  menus.show('match');
  updateToolButtons();
}

function handleMatchResult(res) {
  // Catat profil karier & evaluasi Achievement dari event combat nyata
  achievements.recordMatch(res);

  if (res.mode === 'arcade' && arcadeRun) {
    const out = arcadeRun.onMatchEnd(res);
    achievements.evaluate();
    const charId = arcadeRun.charId, pal = arcadeRun.palette;

    if (out.status === 'ending') {
      arcadeRun = null;
      menus.showResult({
        resultMode: 'arcade_ending',
        lastCfg: { p1: charId, p1Palette: pal, mode: 'arcade' },
        charId, palette: pal,
        label: 'ARCADE MODE CLEAR!',
        title: `${CHARACTERS[charId].name} JUARA!`,
        scoreText: `SKOR AKHIR: ${out.totalScore}  (REKOR: ${out.highScore})`,
        extraText: `Continue terpakai: ${out.continuesUsed}`,
        ending: out.ending,
        stats: out.journeyStats,
        statsHeading: 'STATISTIK PERJALANAN ARCADE',
        p1Name: CHARACTERS[charId].name,
      });
      return;
    }
    if (out.status === 'next_stage') {
      menus.showResult({
        resultMode: 'arcade_next',
        lastCfg: { p1: charId, p1Palette: pal, mode: 'arcade' },
        charId, palette: pal,
        label: 'STAGE CLEAR!',
        title: `+${out.stageScore} POIN`,
        scoreText: `TOTAL SKOR: ${out.totalScore}`,
        extraText: `Berikutnya: ${out.nextStage.bossTitle} (${out.nextStage.difficulty.toUpperCase()})`,
        stats: res.stats,
        nextBtnText: out.nextStage.isBoss ? 'LAWAN FINAL BOSS!' : `STAGE ${out.nextStage.stage} >`,
        p1Name: CHARACTERS[charId].name,
      });
      return;
    }
    if (out.status === 'continue_prompt') {
      menus.showResult({
        resultMode: 'arcade_continue',
        lastCfg: { p1: charId, p1Palette: pal, mode: 'arcade' },
        charId, palette: pal,
        label: 'KALAH DI ARCADE',
        title: 'CONTINUE?',
        scoreText: `SKOR: ${out.totalScore}  |  SISA CONTINUE: ${out.continuesLeft}`,
        extraText: `Lawan: ${out.stage.bossTitle}`,
        stats: res.stats,
        continuesLeft: out.continuesLeft,
        p1Name: CHARACTERS[charId].name,
      });
      return;
    }
    const go = arcadeRun.giveUp();
    arcadeRun = null;
    menus.showResult({
      resultMode: 'arcade_over',
      lastCfg: { p1: charId, p1Palette: pal, mode: 'arcade' },
      charId, palette: pal,
      label: 'ARCADE GAME OVER',
      title: 'GAME OVER',
      scoreText: `SKOR AKHIR: ${go.totalScore}  (REKOR: ${go.highScore})`,
      stats: go.journeyStats,
      statsHeading: 'STATISTIK PERJALANAN ARCADE',
      p1Name: CHARACTERS[charId].name,
    });
    return;
  }

  if (res.mode === 'survival' && survivalRun) {
    const out = survivalRun.onMatchEnd(res);
    achievements.evaluate();
    const charId = survivalRun.charId, pal = survivalRun.palette;

    if (out.status === 'continue') {
      menus.showResult({
        resultMode: 'survival_next',
        lastCfg: { p1: charId, p1Palette: pal, mode: 'survival' },
        charId, palette: pal,
        label: 'SURVIVAL VICTORY',
        title: `WIN STREAK: ${out.winStreak}`,
        scoreText: `SKOR: ${out.totalScore} (+${out.gainedScore})  |  BEST: ${out.bestStreak}`,
        extraText: `HP Pulih +${out.healed} -> ${out.nextHp}/${out.maxHp}  |  Lawan berikut: ${survivalRun.nextDifficulty().toUpperCase()}`,
        stats: res.stats,
        p1Name: CHARACTERS[charId].name,
      });
      return;
    }
    menus.showResult({
      resultMode: 'survival_over',
      lastCfg: { p1: charId, p1Palette: pal, mode: 'survival' },
      charId, palette: pal,
      label: 'SURVIVAL GAME OVER',
      title: `STREAK: ${out.winStreak} MENANG`,
      scoreText: `SKOR: ${out.totalScore}  (REKOR: ${out.highScore} | BEST STREAK: ${out.bestStreak})`,
      stats: out.runStats,
      statsHeading: 'STATISTIK TOTAL SURVIVAL',
      p1Name: CHARACTERS[charId].name,
    });
    return;
  }

  // Mode 1P VS AI atau 2P LOCAL PVP
  const isPvp = res.mode === 'pvp';
  const wId = res.winner === 0 ? res.p1 : res.winner === 1 ? res.p2 : res.p1;
  const wPal = res.winner === 0 ? res.p1Palette : res.winner === 1 ? res.p2Palette : res.p1Palette;
  const title = res.winner === -1
    ? 'SERI!'
    : `${CHARACTERS[wId].name}${isPvp ? (res.winner === 0 ? ' (P1)' : ' (P2)') : ''} MENANG!`;
  const sub = isPvp
    ? `RONDE ${res.wins[0]} - ${res.wins[1]}  (2P LOCAL PVP)`
    : `RONDE ${res.wins[0]} - ${res.wins[1]}  ${res.winner === 0 ? '(KAMU MENANG)' : res.winner === 1 ? '(KAMU KALAH)' : ''}`;

  menus.showResult({
    resultMode: 'standard',
    lastCfg: { p1: res.p1, p2: res.p2, p1Palette: res.p1Palette, p2Palette: res.p2Palette, arena: res.arena, difficulty: res.difficulty, mode: res.mode },
    charId: wId,
    palette: wPal,
    label: isPvp ? 'HASIL 2P LOCAL PVP' : 'HASIL PERTANDINGAN',
    title,
    scoreText: sub,
    stats: res.stats,
    isPvp,
    p1Name: CHARACTERS[res.p1].name,
    p2Name: CHARACTERS[res.p2].name,
  });
}

function endMatch() {
  if (match) match.destroy();
  match = null;
  input.setEnabled(false);
}

/* ---------------- tombol alat HUD & Training Mode 2.0 ---------------- */
function updateToolButtons() {
  const fullBtn = $('#btn-full');
  if (fullBtn) fullBtn.classList.toggle('on', !!document.fullscreenElement);
  $('#btn-mute').textContent = audio.muted ? 'BISU' : 'SUARA';
  $('#btn-mute').classList.toggle('on', audio.muted);
  $('#btn-debug').classList.toggle('on', settings.debug);
  $('#btn-touch').classList.toggle('on', document.body.classList.contains('touch-on'));
  $('#btn-pause').classList.toggle('on', !!(match && match.paused));

  const isTr = !!(match && match.training && match.trainingCtrl);
  const trToggle = $('#btn-tr-toggle');
  if (trToggle) {
    trToggle.hidden = !isTr;
    trToggle.classList.toggle('on', isTr && trainingDrawerOpen);
  }
  const drawer = $('#training-drawer');
  if (drawer) {
    drawer.hidden = !(isTr && trainingDrawerOpen);
    if (isTr) {
      const o = match.trainingCtrl.opts;
      const dm = DUMMY_MODES.find((d) => d.id === o.dummyMode) || DUMMY_MODES[0];
      $('#tr-dummy').textContent = 'DUM:' + dm.label;
      $('#tr-infhp').classList.toggle('on', o.infHp);
      $('#tr-infen').classList.toggle('on', o.infEnergy);
      $('#tr-inf').classList.toggle('on', o.infMeter);
      $('#tr-mode').textContent = o.modeEnabled ? 'MODE:ON' : 'MODE:OFF';
      $('#tr-mode').classList.toggle('on', o.modeEnabled);
      $('#tr-step').classList.toggle('on', o.frameStepPaused);
      $('#tr-resume').hidden = !o.frameStepPaused;
      $('#tr-slow').textContent = 'SPD:' + o.slowScale + 'X';
      $('#tr-slow').classList.toggle('on', o.slowScale < 1);
      $('#tr-cam').textContent = o.camEffects ? 'CAM:ON' : 'CAM:OFF';
      $('#tr-cam').classList.toggle('on', o.camEffects);
      $('#tr-vfx').textContent = 'VFX:' + o.vfxIntensity.slice(0, 4).toUpperCase();
    }
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
}
function toggleDebug() { settings.debug = !settings.debug; updateToolButtons(); }
function toggleMute() { audio.unlock(); audio.toggleMute(); updateToolButtons(); }
function togglePause() { if (match) { match.togglePause(); updateToolButtons(); } }
function toggleTouch() { document.body.classList.toggle('touch-on'); updateToolButtons(); }

$('#btn-tr-toggle')?.addEventListener('click', () => { trainingDrawerOpen = !trainingDrawerOpen; updateToolButtons(); });
$('#btn-full')?.addEventListener('click', toggleFullscreen);
$('#btn-mute').addEventListener('click', toggleMute);
$('#btn-debug').addEventListener('click', toggleDebug);
$('#btn-touch').addEventListener('click', toggleTouch);
$('#btn-pause').addEventListener('click', togglePause);
$('#btn-quit').addEventListener('click', () => {
  endMatch();
  menus.show('title');
});

// Kontrol Training Mode 2.0 (100% terisolasi dari Match Mode)
$('#tr-dummy')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.cycleDummyMode();
  updateToolButtons();
});
$('#tr-infhp')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.opts.infHp = !match.trainingCtrl.opts.infHp;
  updateToolButtons();
});
$('#tr-infen')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.opts.infEnergy = !match.trainingCtrl.opts.infEnergy;
  updateToolButtons();
});
$('#tr-inf')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.opts.infMeter = !match.trainingCtrl.opts.infMeter;
  updateToolButtons();
});
$('#tr-mode')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.opts.modeEnabled = !match.trainingCtrl.opts.modeEnabled;
  updateToolButtons();
});
$('#tr-pos')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.resetPositions();
  updateToolButtons();
});
$('#tr-step')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.stepOneFrame();
  match.update();
  updateToolButtons();
});
$('#tr-resume')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.resumeFromFrameStep();
  updateToolButtons();
});
$('#tr-slow')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.cycleSlowMo();
  updateToolButtons();
});
$('#tr-fin')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.resumeFromFrameStep();
  match.triggerFinisherPreview();
  updateToolButtons();
});
$('#tr-cam')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.opts.camEffects = !match.trainingCtrl.opts.camEffects;
  updateToolButtons();
});
$('#tr-vfx')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  const order = ['low', 'normal', 'high'];
  const idx = (order.indexOf(match.trainingCtrl.opts.vfxIntensity) + 1) % order.length;
  match.trainingCtrl.opts.vfxIntensity = order[idx];
  updateToolButtons();
});
$('#tr-rst')?.addEventListener('click', () => {
  if (!match?.trainingCtrl) return;
  match.trainingCtrl.dmgStats.lastHit = 0;
  match.trainingCtrl.dmgStats.comboTotal = 0;
  match.trainingCtrl.dmgStats.normalHit = 0;
  match.trainingCtrl.dmgStats.modeHit = 0;
  match.trainingCtrl.dmgStats.scalingPct = 100;
});

document.addEventListener('fullscreenchange', updateToolButtons);
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('pointerup', () => b.blur()));

input.onHotkey = (name) => {
  if (name === 'debug') toggleDebug();
  else if (name === 'mute') toggleMute();
  else if (name === 'pause') togglePause();
  else if (name === 'fullscreen') toggleFullscreen();
};
audio.onMuteChange = updateToolButtons;

/* ---------------- kontrol sentuh ---------------- */
document.querySelectorAll('.act').forEach((btn) => {
  const act = btn.dataset.act;
  const id = 'touch:' + act;
  const down = (e) => { e.preventDefault(); audio.unlock(); btn.classList.add('on'); input.setVirtual(act, true, id); };
  const up = (e) => { e.preventDefault(); btn.classList.remove('on'); input.setVirtual(act, false, id); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

const dpad = $('#dpad');
const dpadState = { left: false, right: false, down: false, up: false };
let dpadPointer = null;
function dpadUpdate(e) {
  const r = dpad.getBoundingClientRect();
  const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const next = { left: dx < -0.28, right: dx > 0.28, up: dy < -0.4, down: dy > 0.4 };
  const map = { left: 'left', right: 'right', down: 'down', up: 'jump' };
  for (const k in next) {
    if (next[k] !== dpadState[k]) {
      dpadState[k] = next[k];
      input.setVirtual(map[k], next[k], 'touch:dpad-' + k);
      dpad.querySelector(`[data-dir="${k}"]`).classList.toggle('on', next[k]);
    }
  }
}
function dpadRelease() {
  dpadPointer = null;
  for (const k in dpadState) {
    if (dpadState[k]) {
      dpadState[k] = false;
      input.setVirtual(k === 'up' ? 'jump' : k, false, 'touch:dpad-' + k);
      dpad.querySelector(`[data-dir="${k}"]`).classList.remove('on');
    }
  }
}
dpad.addEventListener('pointerdown', (e) => { e.preventDefault(); audio.unlock(); dpadPointer = e.pointerId; dpad.setPointerCapture(e.pointerId); dpadUpdate(e); });
dpad.addEventListener('pointermove', (e) => { if (e.pointerId === dpadPointer) dpadUpdate(e); });
dpad.addEventListener('pointerup', (e) => { if (e.pointerId === dpadPointer) dpadRelease(); });
dpad.addEventListener('pointercancel', dpadRelease);
dpad.addEventListener('contextmenu', (e) => e.preventDefault());

$('#screen-match').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && match && !match.paused) togglePause();
  audio.setSuspended(document.hidden);
  last = performance.now();
});

/* =====================================================================
 * GAME LOOP (Fixed Timestep 60 FPS)
 * ===================================================================== */
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const m = match;
  if (m) {
    m.updateReal(dt);
    acc += dt * m.timeScale;
    let steps = 0;
    while (acc >= STEP && steps < MAX_STEPS) {
      m.update();
      acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0;
    m.render(ctx);
  } else {
    menus.frame(dt);
  }
  requestAnimationFrame(loop);
}

updateToolButtons();
menus.show('title');
requestAnimationFrame(loop);

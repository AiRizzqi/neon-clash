/* =====================================================================
 * NEON CLASH — src/main.js
 * ---------------------------------------------------------------------
 * Titik masuk game:
 *   - Game loop 60 FPS berbasis DELTA TIME dengan "fixed timestep":
 *       waktu nyata dikumpulkan di `acc`, lalu logika dijalankan dalam
 *       langkah tetap 1/60 detik. Hasilnya: kecepatan game sama di layar
 *       60/120/144 Hz, dan slow-motion cukup dengan menskalakan `acc`.
 *   - Perpindahan layar/scene (menu DOM <-> pertarungan canvas).
 *   - Tombol HUD (mute, debug, sentuh, pause) dan kontrol sentuh.
 * ===================================================================== */

import { AudioEngine } from './engine/audio.js';
import { Input } from './engine/input.js';
import { Renderer } from './engine/renderer.js';
import { Match } from './scenes/match.js';
import { Menus } from './ui/menus.js';

const STEP = 1 / 60;       // langkah logika tetap
const MAX_STEPS = 5;       // batasi agar tidak "spiral of death" saat tab lambat

const $ = (s) => document.querySelector(s);

/* ---------------- layanan bersama ---------------- */
const audio = new AudioEngine();
const input = new Input();
const renderer = new Renderer();
const settings = { debug: false };   // dibaca oleh Match.render()

const canvas = $('#game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;   // WAJIB: menjaga piksel tetap tajam

let match = null;
let acc = 0;
let last = performance.now();

/* ---------------- menu ---------------- */
const menus = new Menus({
  audio,
  renderer,
  onStartMatch: startMatch,
  onScreen: (name) => {
    document.body.dataset.screen = name;
    // Putar tema lobby saat berada di menu utama, pilih karakter, pilih arena, atau layar hasil
    if (name !== 'match') audio.playMusic('lobby');
  },
});

/* ---------------- alur pertandingan ---------------- */
function startMatch(cfg) {
  audio.unlock();
  menus.lastCfg = cfg;
  if (match) match.destroy();
  match = new Match(cfg, { audio, input, renderer, settings });
  match.onEnd = (res) => {
    endMatch();
    menus.showResult(res);
  };
  acc = 0;
  input.setEnabled(true);
  menus.show('match');
  updateToolButtons();
}

function endMatch() {
  if (match) match.destroy();
  match = null;
  input.setEnabled(false);
}

/* ---------------- tombol alat di layar pertarungan ---------------- */
function updateToolButtons() {
  const fullBtn = $('#btn-full');
  if (fullBtn) fullBtn.classList.toggle('on', !!document.fullscreenElement);
  $('#btn-mute').textContent = audio.muted ? 'BISU' : 'SUARA';
  $('#btn-mute').classList.toggle('on', audio.muted);
  $('#btn-debug').classList.toggle('on', settings.debug);
  $('#btn-touch').classList.toggle('on', document.body.classList.contains('touch-on'));
  $('#btn-pause').classList.toggle('on', !!(match && match.paused));
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}
function toggleDebug() { settings.debug = !settings.debug; updateToolButtons(); }
function toggleMute() { audio.unlock(); audio.toggleMute(); updateToolButtons(); }
function togglePause() { if (match) { match.togglePause(); updateToolButtons(); } }
function toggleTouch() { document.body.classList.toggle('touch-on'); updateToolButtons(); }

$('#btn-full')?.addEventListener('click', toggleFullscreen);
$('#btn-mute').addEventListener('click', toggleMute);
$('#btn-debug').addEventListener('click', toggleDebug);
$('#btn-touch').addEventListener('click', toggleTouch);
$('#btn-pause').addEventListener('click', togglePause);
$('#btn-quit').addEventListener('click', () => {
  endMatch();
  menus.show('title');
});
document.addEventListener('fullscreenchange', updateToolButtons);
// Jangan biarkan tombol HUD menahan fokus (supaya Spasi/Enter tidak memicu klik ulang)
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('pointerup', () => b.blur()));

input.onHotkey = (name) => {
  if (name === 'debug') toggleDebug();
  else if (name === 'mute') toggleMute();
  else if (name === 'pause') togglePause();
  else if (name === 'fullscreen') toggleFullscreen();
};
audio.onMuteChange = updateToolButtons;

/* ---------------- kontrol sentuh ---------------- */
// Prioritaskan pointer coarse (HP/tablet) agar tombol sentuh tidak otomatis muncul di desktop;
// di desktop tetap bisa dinyalakan manual lewat tombol SENTUH.
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
if (isTouchDevice) document.body.classList.add('touch-on');

// Tombol aksi: DASH, PUNCH (J), KICK (K), STYLE (U), UNBLOCK (I), SPECIAL (L)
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

// D-pad analog: arah dihitung dari posisi jari terhadap pusat -> bisa digeser antar-arah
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

// Cegah zoom/scroll gestur di layar pertarungan
$('#screen-match').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

// Jeda otomatis & hentikan sementara audio saat tab disembunyikan
document.addEventListener('visibilitychange', () => {
  if (document.hidden && match && !match.paused) togglePause();
  audio.setSuspended(document.hidden);
  last = performance.now();
});

/* =====================================================================
 * GAME LOOP
 * ===================================================================== */
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); // batasi lonjakan delta (mis. saat tab lambat)
  last = now;

  const m = match;
  if (m) {
    m.updateReal(dt);                       // timer berbasis waktu nyata
    acc += dt * m.timeScale;                // slow-motion = akumulasi waktu diperlambat
    let steps = 0;
    while (acc >= STEP && steps < MAX_STEPS) {
      m.update();                           // 1 langkah logika = 1/60 detik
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

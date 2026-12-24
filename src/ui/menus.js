/* =====================================================================
 * NEON CLASH 3.0 — src/ui/menus.js
 * ---------------------------------------------------------------------
 * Pengelola seluruh layar menu berbasis DOM:
 *   - Title Screen (1P vs AI, 2P Local PvP, Arcade, Survival, Training 2.0)
 *   - Character Select + Palette Swap (4 warna per karakter, simpan lokal)
 *   - Arena & Kesulitan AI
 *   - Result Screen + Match Statistics (14 metrik) + Arcade Ending / Continue / Survival
 *   - Modal Kontrol, Keyboard Remapping P1/P2, Gamepad & Opsi Mobile
 *   - Galeri Achievement & Statistik Profil Lokal + Toast Popup
 * ===================================================================== */

import { CHARACTERS, CHARACTER_LIST, computeBars, getCharPalette } from '../data/characters.js';
import { ARENA_LIST } from '../data/arenas.js';
import { DIFFICULTY } from '../engine/ai.js';
import { getModeConfig } from '../engine/characterModes.js';
import { FINISHERS } from '../engine/finishers.js';
import { ALL_ACTIONS, formatKeyCode } from '../engine/input.js';
import { storage } from '../engine/storage.js';
import { achievements } from '../engine/achievements.js';
import { dailyChallenges } from '../scenes/daily.js';
import { COMBO_TRIALS } from '../scenes/trials.js';

const $ = (sel, root = document) => root.querySelector(sel);

const DIFF_INFO = {
  easy: 'Reaksi santai, jarang menangkis, dan sering memberi celah untuk belajar kombo. Cocok untuk pemula & pemanasan.',
  normal: 'Tempo seimbang & manusiawi. Menjaga jarak sesuai gaya karakter, menangkis berkala, dan memakai Unblockable bila kamu terlalu sering bertahan.',
  hard: 'Sigap membaca jarak, tangkisan responsif, menyambung kombo & menghukum serangan berat yang meleset, namun tetap adil dan bisa dikalahkan.',
};
const DIFF_LEVELS = { easy: '*', normal: '**', hard: '***' };

const ACTION_LABELS = {
  left: 'Gerak Kiri', right: 'Gerak Kanan', down: 'Jongkok', jump: 'Lompat',
  dash: 'Dash / Tech Roll', punch: 'Tinju / Throw Break', kick: 'Tendang',
  style: 'Khas / Launcher', unblock: 'Unblockable', grab: 'Grab / Banting',
  special: 'Jurus Spesial', mode: 'Character Mode', burst: 'Burst Escape',
};

const STAT_ROWS = [
  ['damageDealt',    'Total Damage Dealt'],
  ['damageReceived', 'Total Damage Received'],
  ['maxComboHits',   'Max Combo Hits'],
  ['maxComboDamage', 'Max Combo Damage'],
  ['sigCombos',      'Signature Combo'],
  ['perfectParries', 'Perfect Parry'],
  ['counterHits',    'Counter Hit'],
  ['grabs',          'Grab Success'],
  ['throwBreaks',    'Throw Break'],
  ['unblockables',   'Unblockable Hit'],
  ['defBreaks',      'Defense Break'],
  ['techRolls',      'Tech Roll'],
  ['clashes',        'Clash Triggered'],
  ['bursts',         'Burst Escape'],
  ['pushBlocks',     'Push Block'],
  ['specials',       'Special Used'],
  ['modes',          'Character Mode'],
];

export class Menus {
  /**
   * @param deps { audio, input, renderer, onStartMatch(cfg), onStartArcade(charId, pal), onResumeArcade(), onStartSurvival(charId, pal), onArcadeNext(), onArcadeContinue(), onArcadeGiveUp(), onSurvivalNext(), onSurvivalRestart(), onScreen(name) }
   */
  constructor(deps) {
    this.audio = deps.audio;
    this.input = deps.input;
    this.renderer = deps.renderer;
    this.deps = deps;
    this.onStartMatch = deps.onStartMatch;
    this.onScreen = deps.onScreen || (() => {});
    this.screen = 'title';
    this.time = 0;

    this.sel = {
      p1: null, p2: null,
      p1Palette: 0, p2Palette: 0,
      arena: 'dojo', difficulty: 'normal', mode: 'versus',
    };
    this.phase = 'p1';
    this.focusChar = CHARACTER_LIST[0].id;
    this.focusPalette = storage.getPalette(this.focusChar);
    this.cards = {};
    this.arenaCards = {};
    this.arenaMoodFilter = 'ALL';
    this.psIndex = 0;            // indeks item aktif pada menu vertikal ala PlayStation
    this.psWheelItems = [];
    this.lastResult = null;
    this.lastReplayData = null;
    this.tournOpts = { size: 4, humans: 1, difficulty: 'normal', picks: ['kaze', 'volt', 'sora', 'titan'] };
    this.resultChar = 'kaze';
    this.resultPalette = 0;

    // Antrean toast Achievement
    this.toastQueue = [];
    this.toastBusy = false;

    this.titleCtx = $('#titleCanvas').getContext('2d');
    this.titleCtx.imageSmoothingEnabled = false;
    this.detailCanvas = null;

    this.buildCharGrid();
    this.buildArenaGrid();
    this.buildDifficulty();
    this.buildOptionsModal();
    this.initPsMenu();
    this.bind();
    this.applyPrefs();
  }

  /* ------------------------------------------------------------------
   * Menu Vertikal Transparan ala PlayStation (geser atas/bawah + scroll/swipe)
   * ------------------------------------------------------------------ */
  initPsMenu() {
    this.psWheelItems = [...document.querySelectorAll('#ps-wheel .ps-item')];
    const menu = $('#ps-menu');
    if (!menu || !this.psWheelItems.length) return;

    this.psWheelItems.forEach((btn) => {
      const acc = btn.dataset.accent || '#00f0ff';
      btn.style.setProperty('--ps-item-accent', acc);
      btn.addEventListener('click', (e) => {
        const visible = this.getVisiblePsItems();
        const idx = visible.indexOf(btn);
        if (idx < 0) return;
        // Jika tombol yang diklik belum berada di tengah, geser mulus ke tengah dulu;
        // jika sudah aktif di tengah, biarkan handler aksi utama langsung berjalan.
        if (idx !== this.psIndex) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.audio.unlock();
          this.audio.play('select');
          this.psIndex = idx;
          this.layoutPsWheel();
        }
      }, true);
    });

    $('#ps-up')?.addEventListener('click', () => { this.audio.unlock(); this.movePsWheel(-1); });
    $('#ps-down')?.addEventListener('click', () => { this.audio.unlock(); this.movePsWheel(1); });

    // Scroll mouse wheel di seluruh layar judul menggeser menu vertikal
    let wheelLock = 0;
    $('#screen-title')?.addEventListener('wheel', (e) => {
      if (this.screen !== 'title' || this.hasOpenTitleModal()) return;
      if (Math.abs(e.deltaY) < 6) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelLock < 95) return;
      wheelLock = now;
      this.audio.unlock();
      this.movePsWheel(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    // Gestur geser (swipe / drag) atas-bawah untuk layar sentuh & pointer
    let dragY = null;
    menu.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ps-arrow')) return;
      dragY = e.clientY;
    });
    menu.addEventListener('pointermove', (e) => {
      if (dragY === null) return;
      const dy = e.clientY - dragY;
      if (Math.abs(dy) >= 28) {
        this.audio.unlock();
        this.movePsWheel(dy < 0 ? 1 : -1);
        dragY = e.clientY;
      }
    });
    const endDrag = () => { dragY = null; };
    menu.addEventListener('pointerup', endDrag);
    menu.addEventListener('pointercancel', endDrag);

    this.layoutPsWheel();
  }

  getVisiblePsItems() {
    return this.psWheelItems.filter((el) => !el.hidden);
  }

  movePsWheel(delta) {
    const visible = this.getVisiblePsItems();
    if (!visible.length) return;
    this.psIndex = ((this.psIndex + delta) % visible.length + visible.length) % visible.length;
    this.audio.play('select');
    this.layoutPsWheel();
  }

  activatePsCurrent() {
    const visible = this.getVisiblePsItems();
    const cur = visible[this.psIndex];
    if (cur) cur.click();
  }

  layoutPsWheel() {
    const visible = this.getVisiblePsItems();
    if (!visible.length) return;
    const n = visible.length;
    if (this.psIndex >= n) this.psIndex = 0;
    const active = visible[this.psIndex];
    const menu = $('#ps-menu');
    if (menu) menu.style.setProperty('--ps-accent', active.dataset.accent || '#00f0ff');
    const desc = $('#ps-desc');
    if (desc) desc.textContent = active.dataset.desc || '';

    visible.forEach((btn, i) => {
      // Jarak melingkar terdekat terhadap item aktif (-floor(n/2) .. +floor(n/2))
      let rel = i - this.psIndex;
      if (rel > n / 2) rel -= n;
      if (rel < -n / 2) rel += n;
      const abs = Math.abs(rel);
      const isAct = rel === 0;
      const dy = rel * 40;
      const sc = isAct ? 1.06 : (abs === 1 ? 0.86 : (abs === 2 ? 0.72 : 0.6));
      const op = isAct ? 1 : (abs === 1 ? 0.58 : (abs === 2 ? 0.24 : 0));
      btn.classList.toggle('active', isAct);
      btn.style.transform = `translate(-50%, calc(-50% + ${dy}px)) scale(${sc})`;
      btn.style.opacity = String(op);
      btn.style.pointerEvents = abs <= 2 ? 'auto' : 'none';
      btn.style.zIndex = String(10 - Math.min(9, abs));
      btn.tabIndex = isAct ? 0 : -1;
    });
  }

  /* ------------------------------------------------------------------
   * Navigasi layar
   * ------------------------------------------------------------------ */
  show(name) {
    this.screen = name;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    if (name === 'title') this.refreshTitleExtras();
    this.onScreen(name);
    const first = document.querySelector('#screen-' + name + ' [data-nav]:not([hidden])');
    if (first && name !== 'match') first.focus({ preventScroll: true });
  }

  refreshTitleExtras() {
    const saved = storage.loadArcadeRun();
    const resumeBtn = $('#btn-arcade-resume');
    if (resumeBtn) {
      resumeBtn.hidden = !saved;
      if (saved) {
        resumeBtn.textContent = `LANJUT ARCADE (${CHARACTERS[saved.charId].name} ${saved.stageIndex + 1}/4)`;
      }
    }
    this.layoutPsWheel();
  }

  hasOpenTitleModal() {
    return !$('#controls-modal')?.hidden || !$('#ach-modal')?.hidden ||
      !$('#daily-modal')?.hidden || !$('#replay-modal')?.hidden;
  }

  /** Mulai alur pilih karakter untuk mode 'versus' | 'pvp' | 'arcade' | 'survival' | 'training' | 'boss' | 'trials'. */
  startSelect(mode = 'versus') {
    this.sel.mode = mode;
    this.phase = 'p1';
    this.sel.p1 = null; this.sel.p2 = null;
    this.setPhaseUI();
    this.show('select');
    this.focusPalette = storage.getPalette(this.focusChar);
    this.setFocusChar(this.focusChar, true);
  }

  setPhaseUI() {
    const p1 = this.phase === 'p1';
    const mode = this.sel.mode;
    const singlePick = mode === 'arcade' || mode === 'survival' || mode === 'boss' || mode === 'trials';
    const titleMap = {
      versus:   p1 ? 'PILIH KARAKTERMU (P1)' : 'PILIH LAWAN (AI)',
      pvp:      p1 ? '2P LOCAL: PILIH KARAKTER P1' : '2P LOCAL: PILIH KARAKTER P2',
      arcade:   'ARCADE MODE: PILIH PETARUNGMU',
      survival: 'SURVIVAL MODE: PILIH PETARUNGMU',
      boss:     'BOSS BATTLE: PILIH PENANTANG OMEGA CORE',
      trials:   'COMBO TRIALS: PILIH KARAKTER (10 TRIAL)',
      training: p1 ? 'TRAINING: PILIH KARAKTERMU' : 'TRAINING: PILIH DUMMY',
    };
    $('#select-title').textContent = titleMap[mode] || 'PILIH KARAKTER';
    $('#select-step').textContent = singlePick ? '1/1' : (p1 ? '1/3' : '2/3');
    $('#btn-random').hidden = p1 || singlePick;
    const singleBtn = {
      arcade: 'MULAI ARCADE',
      survival: 'MULAI SURVIVAL',
      boss: 'TANTANG BOSS!',
      trials: 'MULAI TRIALS',
    };
    $('#btn-confirm').textContent = singlePick
      ? (singleBtn[mode] || 'MULAI')
      : (p1 ? 'PILIH KARAKTER P1' : (mode === 'pvp' ? 'PILIH KARAKTER P2' : (mode === 'training' ? 'PILIH DUMMY' : 'LAWAN INI')));
    for (const id in this.cards) this.cards[id].classList.toggle('is-p1', this.sel.p1 === id && !p1);
  }

  /* ------------------------------------------------------------------
   * Pembangunan DOM
   * ------------------------------------------------------------------ */
  buildCharGrid() {
    const grid = $('#char-grid');
    for (const c of CHARACTER_LIST) {
      const b = document.createElement('button');
      b.className = 'char-card';
      b.dataset.nav = '';
      b.style.setProperty('--accent', c.colors.accent);
      b.innerHTML = `<span class="badge">P1</span><canvas width="96" height="84"></canvas><span class="nm">${c.name}</span><span class="st">${c.style}</span>`;
      b.addEventListener('click', () => this.setFocusChar(c.id));
      b.addEventListener('dblclick', () => { this.setFocusChar(c.id, true); this.confirmChar(); });
      b.addEventListener('focus', () => this.setFocusChar(c.id));
      grid.appendChild(b);
      this.cards[c.id] = b;
    }
  }

  setFocusChar(id, silent = false) {
    if (this.focusChar !== id && !silent) this.audio.play('select');
    this.focusChar = id;
    // Ambil palet tersimpan; jika Mirror Match di fase P2, otomatis geser ke warna berbeda
    let palIdx = storage.getPalette(id);
    if (this.phase === 'p2' && this.sel.p1 === id && palIdx === this.sel.p1Palette) {
      const len = (CHARACTERS[id].palettes || []).length || 4;
      palIdx = (palIdx + 1) % len;
    }
    this.focusPalette = palIdx;
    for (const k in this.cards) this.cards[k].classList.toggle('focused', k === id);
    this.renderDetail(CHARACTERS[id]);
  }

  selectPalette(idx) {
    this.audio.play('select');
    this.focusPalette = idx;
    if (this.phase === 'p1') storage.setPalette(this.focusChar, idx);
    this.renderDetail(CHARACTERS[this.focusChar]);
  }

  renderDetail(c) {
    const el = $('#char-detail');
    const pal = getCharPalette(c, this.focusPalette);
    const palettes = c.palettes || [c.colors];
    el.style.setProperty('--accent', pal.accent);
    const bars = computeBars(c);
    const row = (label, v, shown) =>
      `<div class="bar-row"><span>${label}</span><div class="track"><i style="width:${Math.max(6, Math.round(v * 100))}%"></i></div><b>${shown}</b></div>`;
    const chip = (id, color) => `<span class="chip" style="color:${color}">${CHARACTERS[id].name}</span>`;
    const swatches = palettes.map((p, idx) =>
      `<button type="button" class="pal-swatch${idx === this.focusPalette ? ' on' : ''}" data-pal="${idx}" title="${p.name}" style="--accent:${p.accent}">` +
      `<span style="background:${p.accent}"></span><span style="background:${p.cloth || p.steel || p.dark}"></span></button>`
    ).join('');

    el.innerHTML = `
      <div class="dhead">
        <canvas id="detail-canvas" width="120" height="100"></canvas>
        <div>
          <h3>${c.name}</h3>
          <p class="sub">${c.title} &middot; ${c.style}</p>
          <p class="blurb">${c.blurb}</p>
        </div>
      </div>
      <div class="pal-row">
        <span>WARNA:</span>
        ${swatches}
        <span class="pal-name">${pal.name || 'DEFAULT'}</span>
      </div>
      <div class="bars">
        ${row('HP', bars.hp, c.stats.hp)}
        ${row('KECEPATAN', bars.speed, c.stats.walkSpeed.toFixed(1))}
        ${row('DAMAGE', bars.damage, c.stats.styleDamage)}
        ${row('JANGKAUAN', bars.range, bars.rangeValue)}
      </div>
      <div class="info-block"><span class="tag st">KHAS (U)</span>${c.moves.style.name}</div>
      <div class="info-block"><span class="tag ub">UNBLOCK (I)</span>${c.moves.unblock.name}</div>
      <div class="info-block"><span class="tag sp">SPESIAL (L)</span>${c.moves.special.name}</div>
      <div class="info-block"><span class="tag st">MODE (T)</span>${getModeConfig(c.id).name} &middot; Def: ${getModeConfig(c.id).reversalName}</div>
      <div class="info-block"><span class="tag ub">FINISHER</span>${FINISHERS[c.id].name}</div>
      <div class="info-block"><span class="tag good">COMBO</span>${(c.signatureCombos || []).map((x) => `${x.name} (${x.notation})`).join(' &middot; ')}</div>
      ${this.sel.mode === 'trials' ? `<div class="info-block"><span class="tag sp">TRIALS</span>Selesai: ${(COMBO_TRIALS[c.id] || []).filter((t) => storage.isTrialComplete(t.id)).length} / ${(COMBO_TRIALS[c.id] || []).length}</div>` : ''}
      <div class="info-block">Unggul vs: ${c.info.strongVs.map((i) => chip(i, '#39ff88')).join('')}
        Rentan vs: ${c.info.weakVs.map((i) => chip(i, '#ff5a66')).join('')}</div>`;
    el.querySelectorAll('.pal-swatch').forEach((btn) => {
      btn.addEventListener('click', () => this.selectPalette(Number(btn.dataset.pal)));
    });
    this.detailCanvas = $('#detail-canvas', el);
    this.detailCtx = this.detailCanvas.getContext('2d');
    this.detailCtx.imageSmoothingEnabled = false;
  }

  confirmChar() {
    this.audio.play('confirm');
    if (this.sel.mode === 'arcade') {
      this.sel.p1 = this.focusChar;
      this.sel.p1Palette = this.focusPalette;
      storage.setPalette(this.sel.p1, this.sel.p1Palette);
      this.deps.onStartArcade?.(this.sel.p1, this.sel.p1Palette);
      return;
    }
    if (this.sel.mode === 'survival') {
      this.sel.p1 = this.focusChar;
      this.sel.p1Palette = this.focusPalette;
      storage.setPalette(this.sel.p1, this.sel.p1Palette);
      this.deps.onStartSurvival?.(this.sel.p1, this.sel.p1Palette);
      return;
    }
    if (this.sel.mode === 'boss') {
      this.sel.p1 = this.focusChar;
      this.sel.p1Palette = this.focusPalette;
      storage.setPalette(this.sel.p1, this.sel.p1Palette);
      this.deps.onStartBoss?.(this.sel.p1, this.sel.p1Palette);
      return;
    }
    if (this.sel.mode === 'trials') {
      this.sel.p1 = this.focusChar;
      this.sel.p1Palette = this.focusPalette;
      storage.setPalette(this.sel.p1, this.sel.p1Palette);
      this.deps.onStartTrials?.(this.sel.p1, this.sel.p1Palette);
      return;
    }

    if (this.phase === 'p1') {
      this.sel.p1 = this.focusChar;
      this.sel.p1Palette = this.focusPalette;
      storage.setPalette(this.sel.p1, this.sel.p1Palette);
      this.phase = 'p2';
      this.setPhaseUI();
      // Pada PvP izinkan mirror match dengan mudah; default fokus tetap karakter berbeda
      const other = CHARACTER_LIST.find((c) => c.id !== this.sel.p1);
      this.setFocusChar(other.id, true);
    } else {
      this.sel.p2 = this.focusChar;
      this.sel.p2Palette = this.focusPalette;
      this.toArena();
    }
  }

  toArena() {
    this.updateMatchup();
    const hideDiff = this.sel.mode === 'pvp' || this.sel.mode === 'training';
    $('#diff-panel').hidden = hideDiff;
    $('#arena-title').textContent = hideDiff ? 'PILIH ARENA PERTARUNGAN' : 'PILIH ARENA & KESULITAN AI';
    this.arenaTick = 0;
    this.setArenaFilter('ALL');
    this.show('arena');
    this.focusArena(this.sel.arena, true);
  }

  updateMatchup() {
    const a = CHARACTERS[this.sel.p1], b = CHARACTERS[this.sel.p2];
    const pa = getCharPalette(a, this.sel.p1Palette), pb = getCharPalette(b, this.sel.p2Palette);
    const p2Tag = this.sel.mode === 'pvp' ? 'P2' : (this.sel.mode === 'training' ? 'DUMMY' : 'CPU');
    if (a && b) {
      $('#matchup').innerHTML = `<b style="color:${pa.accent}">${a.name} (P1)</b> VS <b style="color:${pb.accent}">${b.name} (${p2Tag})</b>`;
    }
  }

  buildArenaGrid() {
    const grid = $('#arena-grid');
    for (const a of ARENA_LIST) {
      const b = document.createElement('button');
      b.className = 'arena-card';
      b.dataset.nav = '';
      b.dataset.mood = a.mood || 'MALAM';
      b.style.setProperty('--accent', a.light);
      b.innerHTML = `<span class="mood-tag mood-${a.mood || 'MALAM'}">${a.mood || 'MALAM'}</span><canvas width="480" height="270"></canvas><span class="nm">${a.name}</span><span class="ds">${a.desc}</span>`;
      b.addEventListener('click', () => { this.audio.play('select'); this.focusArena(a.id); });
      grid.appendChild(b);
      this.arenaCards[a.id] = b;
    }
    document.querySelectorAll('#arena-filters .af-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        this.setArenaFilter(btn.dataset.mood || 'ALL');
      });
    });
  }

  setArenaFilter(mood) {
    this.arenaMoodFilter = mood;
    this.arenaTick = 0;
    document.querySelectorAll('#arena-filters .af-btn').forEach((b) => b.classList.toggle('on', b.dataset.mood === mood));
    let firstVisible = null;
    for (const a of ARENA_LIST) {
      const card = this.arenaCards[a.id];
      const show = mood === 'ALL' || a.mood === mood;
      card.hidden = !show;
      if (show && !firstVisible) firstVisible = a.id;
    }
    if (firstVisible && this.arenaCards[this.sel.arena]?.hidden) {
      this.focusArena(firstVisible);
    }
  }

  focusArena(id) {
    this.sel.arena = id;
    for (const k in this.arenaCards) this.arenaCards[k].classList.toggle('focused', k === id);
  }

  buildDifficulty() {
    const g = $('#diff-group');
    for (const key of ['easy', 'normal', 'hard']) {
      const b = document.createElement('button');
      b.className = 'diff-btn';
      b.dataset.nav = '';
      b.dataset.diff = key;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<span>${DIFFICULTY[key].label}</span><span class="lv">${DIFF_LEVELS[key]}</span>`;
      b.addEventListener('click', () => { this.audio.play('select'); this.setDifficulty(key); });
      g.appendChild(b);
    }
    this.setDifficulty(this.sel.difficulty);
  }

  setDifficulty(key) {
    this.sel.difficulty = key;
    document.querySelectorAll('.diff-btn').forEach((b) => {
      const on = b.dataset.diff === key;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on);
    });
    $('#diff-desc').textContent = DIFF_INFO[key];
  }

  /* ------------------------------------------------------------------
   * Modal Kontrol, Keyboard Remapping, Opsi Mobile & Achievement Gallery
   * ------------------------------------------------------------------ */
  buildOptionsModal() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + tab));
        this.cancelRemap();
        if (tab === 'remap-p1') this.renderRemapGrid(0);
        else if (tab === 'remap-p2') this.renderRemapGrid(1);
        else if (tab === 'options') this.refreshOptionsUI();
      });
    });

    document.querySelectorAll('.opt-size').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        storage.setPref('btnSize', btn.dataset.size);
        this.applyPrefs();
        this.refreshOptionsUI();
      });
    });

    $('#opt-vib')?.addEventListener('click', () => {
      this.audio.play('select');
      const cur = storage.getPrefs().vibration !== false;
      storage.setPref('vibration', !cur);
      this.refreshOptionsUI();
    });

    $('#opt-mute')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.toggleMute();
      this.refreshOptionsUI();
    });

    $('#btn-remap-reset')?.addEventListener('click', () => {
      this.audio.play('confirm');
      this.cancelRemap();
      this.input.resetBindings();
      this.renderRemapGrid(0);
      this.renderRemapGrid(1);
      $('#remap-msg').textContent = 'Kontrol P1 & P2 dikembalikan ke pengaturan default.';
    });
  }

  cancelRemap() {
    this.input.remapping = null;
    document.querySelectorAll('.remap-btn.waiting').forEach((b) => b.classList.remove('waiting'));
  }

  renderRemapGrid(playerIdx) {
    const grid = $(playerIdx === 0 ? '#remap-grid-p1' : '#remap-grid-p2');
    if (!grid) return;
    const binds = this.input.getBindings()[playerIdx === 0 ? 'p1' : 'p2'];
    grid.innerHTML = ALL_ACTIONS.map((act) =>
      `<div class="remap-row"><span>${ACTION_LABELS[act] || act}</span>` +
      `<button type="button" class="remap-btn" data-p="${playerIdx}" data-act="${act}">${formatKeyCode(binds[act])}</button></div>`
    ).join('');
    grid.querySelectorAll('.remap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cancelRemap();
        btn.classList.add('waiting');
        btn.textContent = 'TEKAN...';
        $('#remap-msg').textContent = `Tekan tombol baru untuk P${playerIdx + 1} ${ACTION_LABELS[btn.dataset.act]}...`;
        this.input.remapping = (code) => {
          const res = this.input.setBinding(playerIdx, btn.dataset.act, code);
          $('#remap-msg').textContent = res.ok ? `Berhasil diubah ke ${formatKeyCode(code)}.` : res.reason;
          this.renderRemapGrid(playerIdx);
        };
      });
    });
  }

  applyPrefs() {
    const prefs = storage.getPrefs();
    document.body.classList.remove('btn-sm', 'btn-md', 'btn-lg');
    document.body.classList.add('btn-' + (prefs.btnSize || 'md'));
  }

  refreshOptionsUI() {
    const prefs = storage.getPrefs();
    document.querySelectorAll('.opt-size').forEach((b) => b.classList.toggle('on', b.dataset.size === (prefs.btnSize || 'md')));
    const vib = $('#opt-vib');
    if (vib) {
      const on = prefs.vibration !== false;
      vib.textContent = on ? 'ON' : 'OFF';
      vib.classList.toggle('on', on);
    }
    const mt = $('#opt-mute');
    if (mt) {
      mt.textContent = this.audio.muted ? 'BISU' : 'SUARA';
      mt.classList.toggle('on', this.audio.muted);
    }
    const gs = $('#gamepad-status');
    if (gs) {
      this.input.gamepads.refreshList();
      const st = this.input.gamepads.getStatus();
      if (!st.p1 && !st.p2) gs.textContent = 'Tidak ada gamepad terdeteksi (tekan tombol di controller)';
      else gs.textContent = `P1: ${st.p1 ? 'TERHUBUNG' : '-'} | P2: ${st.p2 ? 'TERHUBUNG' : '-'}`;
    }
  }

  openAchievementsModal() {
    const prof = achievements.getProfile();
    const list = achievements.getAll();
    const unlockedCount = list.filter((a) => a.unlocked).length;
    $('#profile-summary').innerHTML = `
      <div class="prof-stat"><span>MATCH / MENANG</span><b>${prof.matchesPlayed} / ${prof.wins}</b></div>
      <div class="prof-stat"><span>ARCADE HIGH</span><b>${prof.arcadeHighScore}</b></div>
      <div class="prof-stat"><span>SURVIVAL STREAK</span><b>${prof.survivalBestStreak}</b></div>
      <div class="prof-stat"><span>ACHIEVEMENT</span><b>${unlockedCount}/${list.length}</b></div>`;
    $('#ach-list').innerHTML = list.map((a) => {
      const pct = Math.min(100, Math.round((a.current / Math.max(1, a.target)) * 100));
      return `<div class="ach-card${a.unlocked ? ' unlocked' : ''}">
        <div class="ach-ico" style="color:${a.color}">${a.badge}</div>
        <div class="ach-info">
          <div class="ach-title">${a.title} ${a.unlocked ? '★' : ''}</div>
          <div class="ach-desc">${a.desc} (${a.current}/${a.target})</div>
          <div class="ach-bar"><i style="width:${pct}%"></i></div>
        </div>
      </div>`;
    }).join('');
    $('#ach-modal').hidden = false;
    $('#btn-ach-close').focus();
  }

  openDailyModal() {
    const today = dailyChallenges.getTodayChallenges();
    $('#daily-date').textContent = `TANGGAL LOKAL: ${today.date}  —  Selesaikan dalam laga nyata (1P VS AI, Arcade, Survival, Boss, atau Tournament).`;
    $('#daily-list').innerHTML = today.items.map((ch) => `
      <div class="daily-card${ch.completed ? ' done' : ''}">
        <div>
          <div class="d-title">${ch.completed ? '★ ' : ''}${ch.title} ${ch.completed ? '[SELESAI]' : ''}</div>
          <div class="d-desc">${ch.desc}</div>
        </div>
        <button type="button" class="btn btn-primary daily-play" data-char="${ch.recommendChar || ''}">${ch.completed ? 'ULANG' : 'MAIN'}</button>
      </div>`).join('');
    $('#daily-list').querySelectorAll('.daily-play').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('confirm');
        $('#daily-modal').hidden = true;
        if (btn.dataset.char) this.focusChar = btn.dataset.char;
        this.startSelect('versus');
      });
    });
    $('#daily-modal').hidden = false;
    $('#btn-daily-close').focus();
  }

  openReplayModal(msg = '') {
    const list = storage.getReplays();
    const wrap = $('#replay-list');
    const msgEl = $('#replay-msg');
    if (msgEl) msgEl.textContent = msg;
    if (!list.length) {
      wrap.innerHTML = '<p class="opt-note">Belum ada replay tersimpan. Selesaikan pertandingan lalu tekan <b>SIMPAN REPLAY</b> di layar hasil, atau klik <b>IMPOR JSON</b>.</p>';
    } else {
      wrap.innerHTML = list.map((r) => {
        const p1 = CHARACTERS[r.cfg?.p1]?.name || r.cfg?.p1;
        const p2 = r.cfg?.isBoss ? 'OMEGA CORE' : (CHARACTERS[r.cfg?.p2]?.name || r.cfg?.p2);
        const dt = new Date(r.createdAt || Date.now()).toLocaleString();
        return `<div class="replay-row">
          <div>
            <div class="r-meta">${p1} VS ${p2} &nbsp;(${r.wins?.[0] ?? 0} - ${r.wins?.[1] ?? 0})</div>
            <div class="r-sub">${(r.cfg?.mode || 'versus').toUpperCase()} &middot; ${r.totalFrames || 0}F &middot; ${(r.events || []).length} input events &middot; ${dt}</div>
          </div>
          <div class="r-btns">
            <button type="button" class="btn btn-primary rep-play" data-id="${r.id}">PUTAR</button>
            <button type="button" class="btn btn-ghost rep-exp" data-id="${r.id}">EKSPOR</button>
            <button type="button" class="btn btn-ghost rep-del" data-id="${r.id}">HAPUS</button>
          </div>
        </div>`;
      }).join('');
      wrap.querySelectorAll('.rep-play').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = storage.getReplays().find((x) => x.id === btn.dataset.id);
          if (!item) return;
          this.audio.play('confirm');
          $('#replay-modal').hidden = true;
          this.deps.onPlayReplay?.(item);
        });
      });
      wrap.querySelectorAll('.rep-exp').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = storage.getReplays().find((x) => x.id === btn.dataset.id);
          if (!item) return;
          this.audio.play('select');
          const blob = new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `neonclash_${item.cfg?.p1 || 'p1'}_vs_${item.cfg?.p2 || 'p2'}_${item.id}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          if (msgEl) msgEl.textContent = 'Replay berhasil diekspor ke file JSON.';
        });
      });
      wrap.querySelectorAll('.rep-del').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.audio.play('back');
          storage.deleteReplay(btn.dataset.id);
          this.openReplayModal('Replay dihapus.');
        });
      });
    }
    $('#replay-modal').hidden = false;
    $('#btn-replay-close').focus();
  }

  /* ------------------------------------------------------------------
   * Local Tournament Setup & Live Bracket UI (FASE 10)
   * ------------------------------------------------------------------ */
  openTournamentSetup() {
    $('#tourn-setup').hidden = false;
    $('#tourn-bracket-wrap').hidden = true;
    $('#tourn-foot').hidden = true;
    $('#tourn-step').textContent = 'SETUP';
    this.renderTournamentPicks();
    this.show('tournament');
  }

  renderTournamentPicks() {
    const wrap = $('#tourn-picks');
    if (!wrap) return;
    const count = Math.min(this.tournOpts.humans, this.tournOpts.size);
    let html = '';
    for (let i = 0; i < count; i++) {
      const cur = this.tournOpts.picks[i] || CHARACTER_LIST[i % CHARACTER_LIST.length].id;
      const opts = CHARACTER_LIST.map((c) => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${c.name}</option>`).join('');
      html += `<div class="tourn-pick"><span>PEMAIN ${i + 1}</span><select data-pidx="${i}">${opts}</select></div>`;
    }
    wrap.innerHTML = html;
    wrap.querySelectorAll('select').forEach((sel) => {
      sel.addEventListener('change', () => {
        this.tournOpts.picks[Number(sel.dataset.pidx)] = sel.value;
      });
    });
  }

  showTournamentBracket(run) {
    $('#tourn-setup').hidden = true;
    $('#tourn-bracket-wrap').hidden = false;
    $('#tourn-foot').hidden = false;
    $('#tourn-step').textContent = run.champion ? 'CHAMPION' : run.roundLabel(run.curRound);

    const champEl = $('#tourn-champ');
    if (run.champion) {
      champEl.hidden = false;
      champEl.textContent = `TOURNAMENT CHAMPION: ${run.champion.name} (${CHARACTERS[run.champion.charId].name})!`;
    } else {
      champEl.hidden = true;
    }

    const br = $('#tourn-bracket');
    br.innerHTML = run.rounds.map((r, rIdx) => {
      const slots = r.map((m, mIdx) => {
        const isCur = !run.champion && rIdx === run.curRound && mIdx === run.curMatch;
        const renderSlot = (p) => {
          if (!p) return '<div class="br-slot"><span>TBD</span></div>';
          const isWin = m.winner && m.winner.id === p.id;
          return `<div class="br-slot${isWin ? ' win' : ''}"><span>${p.name} (${CHARACTERS[p.charId].name})</span>${p.isHuman ? '<span class="tag-h">P</span>' : ''}</div>`;
        };
        return `<div class="br-match${isCur ? ' current' : ''}${m.played ? ' done' : ''}">
          ${renderSlot(m.p1)}
          ${renderSlot(m.p2)}
          ${m.score ? `<div class="br-score">${m.score}</div>` : ''}
        </div>`;
      }).join('');
      return `<div class="br-col"><h4>${run.roundLabel(rIdx)}</h4>${slots}</div>`;
    }).join('');

    const cur = run.currentSlot();
    const bPlay = $('#btn-tourn-play');
    const bSim = $('#btn-tourn-sim');
    const bNew = $('#btn-tourn-new');
    if (run.champion || !cur) {
      $('#tourn-next-info').innerHTML = `<b>TURNAMEN SELESAI</b>`;
      bPlay.hidden = true;
      bSim.hidden = true;
      bNew.hidden = false;
    } else {
      const bothAi = !cur.p1.isHuman && !cur.p2.isHuman;
      $('#tourn-next-info').innerHTML = `<b>${cur.p1.name}</b> (${CHARACTERS[cur.p1.charId].name}) VS <b>${cur.p2.name}</b> (${CHARACTERS[cur.p2.charId].name})`;
      bPlay.hidden = bothAi;
      bSim.hidden = !bothAi;
      bNew.hidden = true;
    }
    this.show('tournament');
  }

  /** Menampilkan toast popup non-intrusif ketika Achievement / Daily Challenge terbuka. */
  showAchievementToast(ach) {
    this.toastQueue.push(ach);
    if (!this.toastBusy) this.pumpToast();
  }

  pumpToast() {
    const el = $('#ach-toast');
    if (!el || !this.toastQueue.length) { this.toastBusy = false; return; }
    this.toastBusy = true;
    const ach = this.toastQueue.shift();
    this.audio.play('confirm');
    el.innerHTML = `<div class="ach-b">${ach.badge}</div><div><div class="ach-t">ACHIEVEMENT: ${ach.title}</div><div class="ach-d">${ach.desc}</div></div>`;
    el.hidden = false;
    setTimeout(() => {
      el.hidden = true;
      setTimeout(() => this.pumpToast(), 250);
    }, 3400);
  }

  /* ------------------------------------------------------------------
   * Event
   * ------------------------------------------------------------------ */
  bind() {
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);

    $('#btn-start').addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('versus'); });
    $('#btn-pvp')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('pvp'); });
    $('#btn-arcade')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('arcade'); });
    $('#btn-arcade-resume')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.deps.onResumeArcade?.(); });
    $('#btn-survival')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('survival'); });
    $('#btn-boss')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('boss'); });
    $('#btn-tournament')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.openTournamentSetup(); });
    $('#btn-trials')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('trials'); });
    $('#btn-daily')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('select'); this.openDailyModal(); });
    $('#btn-replays')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('select'); this.openReplayModal(); });
    $('#btn-training')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('training'); });
    $('#btn-achievements')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('select'); this.openAchievementsModal(); });
    $('#btn-ach-close')?.addEventListener('click', () => { this.audio.play('back'); $('#ach-modal').hidden = true; $('#btn-start').focus(); });
    $('#btn-daily-close')?.addEventListener('click', () => { this.audio.play('back'); $('#daily-modal').hidden = true; });
    $('#btn-replay-close')?.addEventListener('click', () => { this.audio.play('back'); $('#replay-modal').hidden = true; });
    $('#btn-replay-import')?.addEventListener('click', () => {
      this.audio.play('select');
      const inp = $('#replay-file-input');
      if (inp) { inp.value = ''; inp.click(); }
    });
    $('#replay-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = storage.importReplayJson(String(reader.result || ''));
        if (res.ok) {
          this.audio.play('confirm');
          this.openReplayModal('Replay JSON berhasil diimpor!');
        } else {
          this.audio.play('deny');
          this.openReplayModal(res.reason || 'Gagal mengimpor replay.');
        }
      };
      reader.readAsText(file);
    });

    // Kontrol Local Tournament Setup & Bracket
    document.querySelectorAll('.tourn-size').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        this.tournOpts.size = Number(btn.dataset.size);
        document.querySelectorAll('.tourn-size').forEach((b) => b.classList.toggle('on', b === btn));
        this.renderTournamentPicks();
      });
    });
    document.querySelectorAll('.tourn-humans').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        this.tournOpts.humans = Number(btn.dataset.humans);
        document.querySelectorAll('.tourn-humans').forEach((b) => b.classList.toggle('on', b === btn));
        this.renderTournamentPicks();
      });
    });
    document.querySelectorAll('.tourn-diff').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.play('select');
        this.tournOpts.difficulty = btn.dataset.diff;
        document.querySelectorAll('.tourn-diff').forEach((b) => b.classList.toggle('on', b === btn));
      });
    });
    $('#tourn-back')?.addEventListener('click', () => { this.audio.play('back'); this.show('title'); });
    $('#btn-tourn-create')?.addEventListener('click', () => {
      this.audio.play('confirm');
      const count = Math.min(this.tournOpts.humans, this.tournOpts.size);
      const humans = [];
      for (let i = 0; i < count; i++) {
        const cid = this.tournOpts.picks[i] || CHARACTER_LIST[i % CHARACTER_LIST.length].id;
        humans.push({ name: `PEMAIN ${i + 1}`, charId: cid, palette: storage.getPalette(cid) });
      }
      this.deps.onCreateTournament?.(this.tournOpts.size, humans, this.tournOpts.difficulty);
    });
    $('#btn-tourn-play')?.addEventListener('click', () => { this.audio.play('confirm'); this.deps.onTournamentPlay?.(); });
    $('#btn-tourn-sim')?.addEventListener('click', () => { this.audio.play('select'); this.deps.onTournamentSim?.(); });
    $('#btn-tourn-new')?.addEventListener('click', () => { this.audio.play('select'); this.openTournamentSetup(); });

    // Simpan / Putar Replay dari Layar Hasil
    $('#btn-save-replay')?.addEventListener('click', () => {
      if (!this.lastReplayData) return;
      this.audio.play('confirm');
      storage.saveReplay(this.lastReplayData);
      const b = $('#btn-save-replay');
      b.textContent = 'REPLAY TERSIMPAN!';
      b.disabled = true;
    });
    $('#btn-watch-replay')?.addEventListener('click', () => {
      if (!this.lastReplayData) return;
      this.audio.play('confirm');
      this.deps.onPlayReplay?.(this.lastReplayData);
    });

    $('#btn-controls').addEventListener('click', () => {
      this.audio.play('select');
      this.renderRemapGrid(0);
      this.renderRemapGrid(1);
      this.refreshOptionsUI();
      $('#remap-msg').textContent = '';
      $('#controls-modal').hidden = false;
      $('#btn-controls-close').focus();
    });
    $('#btn-controls-close').addEventListener('click', () => {
      this.cancelRemap();
      this.audio.play('back');
      $('#controls-modal').hidden = true;
      $('#btn-start').focus();
    });

    $('#select-back').addEventListener('click', () => {
      this.audio.play('back');
      if (this.phase === 'p2') { this.phase = 'p1'; this.sel.p1 = null; this.setPhaseUI(); this.setFocusChar(this.focusChar, true); }
      else this.show('title');
    });
    $('#btn-confirm').addEventListener('click', () => this.confirmChar());
    $('#btn-random').addEventListener('click', () => {
      const pick = CHARACTER_LIST[Math.floor(Math.random() * CHARACTER_LIST.length)];
      this.audio.play('confirm');
      this.setFocusChar(pick.id, true);
      this.sel.p2 = pick.id;
      this.sel.p2Palette = this.focusPalette;
      setTimeout(() => { if (this.screen === 'select') this.toArena(); }, 450);
    });

    $('#arena-back').addEventListener('click', () => { this.audio.play('back'); this.phase = 'p2'; this.setPhaseUI(); this.show('select'); this.setFocusChar(this.sel.p2 || this.focusChar, true); });
    $('#btn-fight').addEventListener('click', () => {
      this.audio.play('confirm');
      this.onStartMatch({
        p1: this.sel.p1, p2: this.sel.p2,
        p1Palette: this.sel.p1Palette, p2Palette: this.sel.p2Palette,
        arena: this.sel.arena, difficulty: this.sel.difficulty, mode: this.sel.mode,
      });
    });

    $('#btn-next-stage')?.addEventListener('click', () => {
      this.audio.play('confirm');
      if (this.resultMode === 'arcade_next') this.deps.onArcadeNext?.();
      else if (this.resultMode === 'survival_next') this.deps.onSurvivalNext?.();
      else if (this.resultMode === 'tournament_next') this.deps.onTournamentBracket?.();
    });
    $('#btn-continue')?.addEventListener('click', () => {
      this.audio.play('confirm');
      this.deps.onArcadeContinue?.();
    });
    $('#btn-rematch').addEventListener('click', () => {
      this.audio.play('confirm');
      if (this.resultMode === 'arcade_over' || this.resultMode === 'arcade_ending') {
        this.deps.onStartArcade?.(this.sel.p1 || this.resultChar, this.resultPalette);
      } else if (this.resultMode === 'survival_over') {
        this.deps.onSurvivalRestart?.();
      } else if (this.resultMode === 'boss_result') {
        this.deps.onStartBoss?.(this.lastCfg?.p1 || this.resultChar, this.lastCfg?.p1Palette ?? this.resultPalette);
      } else if (this.resultMode === 'replay_done' && this.lastReplayData) {
        this.deps.onPlayReplay?.(this.lastReplayData);
      } else {
        this.onStartMatch({ ...this.lastCfg });
      }
    });
    $('#btn-change').addEventListener('click', () => {
      this.audio.play('select');
      if (this.resultMode === 'arcade_continue') {
        this.deps.onArcadeGiveUp?.();
        return;
      }
      this.startSelect(this.lastCfg?.mode || 'versus');
    });
    $('#btn-menu').addEventListener('click', () => { this.audio.play('back'); this.show('title'); });

    // Navigasi keyboard di menu (termasuk kontrol vertikal roda PS di Layar Judul)
    window.addEventListener('keydown', (e) => {
      if (this.screen === 'match' || this.input.remapping) return;
      if (this.screen === 'title' && !$('#controls-modal').hidden) { if (e.key === 'Escape') $('#btn-controls-close').click(); return; }
      if (this.screen === 'title' && !$('#ach-modal').hidden) { if (e.key === 'Escape') $('#btn-ach-close').click(); return; }
      if (this.screen === 'title' && !$('#daily-modal').hidden) { if (e.key === 'Escape') $('#btn-daily-close').click(); return; }
      if (this.screen === 'title' && !$('#replay-modal').hidden) { if (e.key === 'Escape') $('#btn-replay-close').click(); return; }
      if (this.screen === 'title') {
        if (e.key === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); this.movePsWheel(1); return; }
        if (e.key === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); this.movePsWheel(-1); return; }
        if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); this.activatePsCurrent(); return; }
        return;
      }
      if (e.key === 'Escape') {
        const back = { select: '#select-back', arena: '#arena-back', tournament: '#tourn-back' }[this.screen];
        if (back) $(back).click();
        return;
      }
      const dirs = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      if (!(e.key in dirs)) return;
      const items = [...document.querySelectorAll('#screen-' + this.screen + ' [data-nav]')].filter((n) => !n.hidden);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + dirs[e.key] + items.length) % items.length].focus();
    });
  }

  /* ------------------------------------------------------------------
   * Layar Hasil + Match Statistics (14 metrik) + Arcade/Survival
   * ------------------------------------------------------------------ */
  renderStatsBlock(stats, isPvp, p1Name, p2Name, heading = 'STATISTIK PERTANDINGAN') {
    const el = $('#result-stats');
    if (!stats || (!stats[0] && !stats.damageDealt)) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (isPvp && Array.isArray(stats)) {
      const [s1, s2] = stats;
      const rows = STAT_ROWS.map(([k, lbl]) => `<tr><td>${s1[k] || 0}</td><td>${lbl}</td><td>${s2[k] || 0}</td></tr>`).join('');
      el.innerHTML = `<h4>${heading}</h4><table class="stats-pvp"><thead><tr><th>${p1Name} (P1)</th><th>METRIK</th><th>${p2Name} (P2)</th></tr></thead><tbody>${rows}</tbody></table>`;
    } else {
      const s = Array.isArray(stats) ? stats[0] : stats;
      const rows = STAT_ROWS.map(([k, lbl]) => `<div class="stat-row"><span>${lbl}</span><b>${s[k] || 0}</b></div>`).join('');
      el.innerHTML = `<h4>${heading}</h4><div class="stats-grid">${rows}</div>`;
    }
  }

  /** Menampilkan layar hasil untuk Versus / PvP / Arcade / Survival. */
  showResult(opts) {
    this.resultMode = opts.resultMode || 'standard';
    if (opts.lastCfg) this.lastCfg = opts.lastCfg;
    const screen = $('#screen-result');
    const c = CHARACTERS[opts.charId || 'kaze'];
    const pal = getCharPalette(c, opts.palette || 0);
    screen.style.setProperty('--accent', pal.accent);
    this.resultChar = c.id;
    this.resultPalette = opts.palette || 0;

    $('#result-label').textContent = opts.label || 'HASIL PERTANDINGAN';
    $('#result-title').textContent = opts.title || (c.name + ' MENANG!');
    $('#result-score').textContent = opts.scoreText || '';
    const extraEl = $('#result-extra');
    extraEl.hidden = !opts.extraText;
    extraEl.textContent = opts.extraText || '';

    const endEl = $('#result-ending');
    if (opts.ending) {
      endEl.hidden = false;
      endEl.innerHTML = `<h4>ENDING: ${opts.ending.title}</h4><p style="margin:0">${opts.ending.epilogue}</p>`;
    } else {
      endEl.hidden = true;
    }

    this.renderStatsBlock(opts.stats, !!opts.isPvp, opts.p1Name || 'P1', opts.p2Name || 'P2', opts.statsHeading || 'STATISTIK PERTANDINGAN');

    // Atur tombol aksi sesuai alur mode + tombol Simpan / Putar Replay
    const bNext = $('#btn-next-stage');
    const bCont = $('#btn-continue');
    const bRem = $('#btn-rematch');
    const bChg = $('#btn-change');
    const bSaveRep = $('#btn-save-replay');
    const bWatchRep = $('#btn-watch-replay');
    this.lastReplayData = opts.replayData || null;
    bNext.hidden = true; bCont.hidden = true; bRem.hidden = true; bChg.hidden = false;
    bChg.textContent = 'GANTI KARAKTER';
    if (bSaveRep) {
      bSaveRep.hidden = !opts.replayData || opts.resultMode === 'replay_done';
      bSaveRep.disabled = false;
      bSaveRep.textContent = 'SIMPAN REPLAY';
    }
    if (bWatchRep) bWatchRep.hidden = !opts.replayData || opts.resultMode === 'replay_done';

    if (this.resultMode === 'arcade_next') {
      bNext.hidden = false; bNext.textContent = opts.nextBtnText || 'STAGE BERIKUTNYA';
      bChg.hidden = true;
    } else if (this.resultMode === 'arcade_continue') {
      bCont.hidden = false; bCont.textContent = `CONTINUE (${opts.continuesLeft} SISA)`;
      bChg.hidden = false; bChg.textContent = 'MENYERAH (GAME OVER)';
    } else if (this.resultMode === 'arcade_ending' || this.resultMode === 'arcade_over') {
      bRem.hidden = false; bRem.textContent = 'MAIN ARCADE LAGI';
      bChg.hidden = true;
    } else if (this.resultMode === 'survival_next') {
      bNext.hidden = false; bNext.textContent = 'LAWAN BERIKUTNYA';
      bChg.hidden = true;
    } else if (this.resultMode === 'survival_over') {
      bRem.hidden = false; bRem.textContent = 'RESTART SURVIVAL';
      bChg.hidden = false;
    } else if (this.resultMode === 'tournament_next') {
      bNext.hidden = false; bNext.textContent = 'LIHAT BRACKET >';
      bChg.hidden = true;
    } else if (this.resultMode === 'boss_result') {
      bRem.hidden = false; bRem.textContent = 'TANTANG BOSS LAGI';
      bChg.hidden = false;
    } else if (this.resultMode === 'replay_done') {
      bRem.hidden = false; bRem.textContent = 'PUTAR ULANG REPLAY';
      bChg.hidden = true;
    } else {
      bRem.hidden = false; bRem.textContent = 'TANDING ULANG';
      bChg.hidden = false;
    }

    this.resultCtx = this.resultCtx || $('#result-canvas').getContext('2d');
    this.resultCtx.imageSmoothingEnabled = false;
    this.show('result');
  }

  /* ------------------------------------------------------------------
   * Animasi layar menu (dipanggil tiap frame render oleh main.js)
   * ------------------------------------------------------------------ */
  frame(dt) {
    this.time += dt;
    const R = this.renderer;
    const fr = this.time * 60;
    if (this.screen === 'title') {
      R.drawTitle(this.titleCtx, this.time);
    } else if (this.screen === 'select') {
      for (const c of CHARACTER_LIST) {
        const cv = this.cards[c.id].querySelector('canvas');
        const cx = cv.getContext('2d');
        cx.imageSmoothingEnabled = false;
        const pIdx = c.id === this.focusChar ? this.focusPalette : storage.getPalette(c.id);
        R.drawCharPreview(cx, c.id, c.id === this.focusChar ? fr : 20, 96, 84, pIdx);
      }
      if (this.detailCtx) R.drawCharPreview(this.detailCtx, this.focusChar, fr, 120, 100, this.focusPalette);
    } else if (this.screen === 'arena') {
      // Optimasi 10 arena: gambar penuh pada tick pertama lalu update bergantian 2 arena per frame + arena terpilih
      const tick = (this.arenaTick = (this.arenaTick || 0) + 1);
      const visibleArenas = ARENA_LIST.filter((a) => !this.arenaCards[a.id].hidden);
      const initAll = tick <= 2;
      for (let idx = 0; idx < visibleArenas.length; idx++) {
        const a = visibleArenas[idx];
        const isFocused = a.id === this.sel.arena;
        if (!initAll && !isFocused && (idx % 4 !== tick % 4)) continue;
        if (!initAll && isFocused && tick % 2 !== 0) continue;
        const cv = this.arenaCards[a.id].querySelector('canvas');
        const cx = cv.getContext('2d');
        cx.imageSmoothingEnabled = false;
        R.drawArena(cx, a, this.time);
        R.drawArenaOverlay(cx, a, this.time);
      }
    } else if (this.screen === 'result' && this.resultCtx) {
      R.drawCharPreview(this.resultCtx, this.resultChar, fr, 120, 100, this.resultPalette);
    }
  }
}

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
  special: 'Jurus Spesial', mode: 'Character Mode',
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
    this.lastResult = null;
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
    this.bind();
    this.applyPrefs();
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
        resumeBtn.textContent = `LANJUT ARCADE (${CHARACTERS[saved.charId].name} STG ${(saved.stageIndex || 0) + 1}/4)`;
      }
    }
  }

  /** Mulai alur pilih karakter untuk mode 'versus' | 'pvp' | 'arcade' | 'survival' | 'training'. */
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
    const singlePick = mode === 'arcade' || mode === 'survival';
    const titleMap = {
      versus:   p1 ? 'PILIH KARAKTERMU (P1)' : 'PILIH LAWAN (AI)',
      pvp:      p1 ? '2P LOCAL: PILIH KARAKTER P1' : '2P LOCAL: PILIH KARAKTER P2',
      arcade:   'ARCADE MODE: PILIH PETARUNGMU',
      survival: 'SURVIVAL MODE: PILIH PETARUNGMU',
      training: p1 ? 'TRAINING: PILIH KARAKTERMU' : 'TRAINING: PILIH DUMMY',
    };
    $('#select-title').textContent = titleMap[mode] || 'PILIH KARAKTER';
    $('#select-step').textContent = singlePick ? '1/1' : (p1 ? '1/3' : '2/3');
    $('#btn-random').hidden = p1 || singlePick;
    $('#btn-confirm').textContent = singlePick
      ? (mode === 'arcade' ? 'MULAI ARCADE' : 'MULAI SURVIVAL')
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
      b.style.setProperty('--accent', a.light);
      b.innerHTML = `<canvas width="480" height="270"></canvas><span class="nm">${a.name}</span><span class="ds">${a.desc}</span>`;
      b.addEventListener('click', () => { this.audio.play('select'); this.focusArena(a.id); });
      grid.appendChild(b);
      this.arenaCards[a.id] = b;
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

  /** Menampilkan toast popup non-intrusif ketika Achievement terbuka. */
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
    $('#btn-training')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('training'); });
    $('#btn-achievements')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('select'); this.openAchievementsModal(); });
    $('#btn-ach-close')?.addEventListener('click', () => { this.audio.play('back'); $('#ach-modal').hidden = true; $('#btn-start').focus(); });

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

    // Navigasi keyboard di menu
    window.addEventListener('keydown', (e) => {
      if (this.screen === 'match' || this.input.remapping) return;
      if (this.screen === 'title' && !$('#controls-modal').hidden) { if (e.key === 'Escape') $('#btn-controls-close').click(); return; }
      if (this.screen === 'title' && !$('#ach-modal').hidden) { if (e.key === 'Escape') $('#btn-ach-close').click(); return; }
      if (e.key === 'Escape') {
        const back = { select: '#select-back', arena: '#arena-back' }[this.screen];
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

    // Atur tombol aksi sesuai alur mode
    const bNext = $('#btn-next-stage');
    const bCont = $('#btn-continue');
    const bRem = $('#btn-rematch');
    const bChg = $('#btn-change');
    bNext.hidden = true; bCont.hidden = true; bRem.hidden = true; bChg.hidden = false;
    bChg.textContent = 'GANTI KARAKTER';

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
      if ((this.arenaTick = (this.arenaTick || 0) + 1) % 3 === 0) {
        for (const a of ARENA_LIST) {
          const cv = this.arenaCards[a.id].querySelector('canvas');
          const cx = cv.getContext('2d');
          cx.imageSmoothingEnabled = false;
          R.drawArena(cx, a, this.time);
          R.drawArenaOverlay(cx, a, this.time);
        }
      }
    } else if (this.screen === 'result' && this.resultCtx) {
      R.drawCharPreview(this.resultCtx, this.resultChar, fr, 120, 100, this.resultPalette);
    }
  }
}

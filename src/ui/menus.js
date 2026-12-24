/* =====================================================================
 * NEON CLASH — src/ui/menus.js
 * ---------------------------------------------------------------------
 * Layar menu berbasis DOM: Judul -> Pilih Karakter -> Pilih Arena &
 * Kesulitan -> (Pertarungan) -> Hasil. Preview karakter & arena digambar
 * oleh renderer.js pada canvas kecil.
 * ===================================================================== */

import { CHARACTERS, CHARACTER_LIST, computeBars } from '../data/characters.js';
import { ARENA_LIST } from '../data/arenas.js';
import { DIFFICULTY } from '../engine/ai.js';

const $ = (sel, root = document) => root.querySelector(sel);

const DIFF_INFO = {
  easy: 'Reaksi santai, jarang menangkis, dan sering memberi celah untuk belajar kombo. Cocok untuk pemula & pemanasan.',
  normal: 'Tempo seimbang & manusiawi. Menjaga jarak sesuai gaya karakter, menangkis berkala, dan memakai Unblockable bila kamu terlalu sering bertahan.',
  hard: 'Sigap membaca jarak, tangkisan responsif, menyambung kombo & menghukum serangan berat yang meleset, namun tetap adil dan bisa dikalahkan.',
};
const DIFF_LEVELS = { easy: '*', normal: '**', hard: '***' };

export class Menus {
  /**
   * @param deps { audio, renderer, onStartMatch(cfg), onScreen(name) }
   */
  constructor(deps) {
    this.audio = deps.audio;
    this.renderer = deps.renderer;
    this.onStartMatch = deps.onStartMatch;
    this.onScreen = deps.onScreen || (() => {});
    this.screen = 'title';
    this.time = 0;

    this.sel = { p1: null, p2: null, arena: 'dojo', difficulty: 'normal', mode: 'versus' };
    this.phase = 'p1';           // sedang memilih 'p1' atau 'p2'
    this.focusChar = CHARACTER_LIST[0].id;
    this.cards = {};
    this.arenaCards = {};
    this.lastResult = null;

    this.titleCtx = $('#titleCanvas').getContext('2d');
    this.titleCtx.imageSmoothingEnabled = false;
    this.detailCanvas = null;

    this.buildCharGrid();
    this.buildArenaGrid();
    this.buildDifficulty();
    this.bind();
  }

  /* ------------------------------------------------------------------
   * Navigasi layar
   * ------------------------------------------------------------------ */
  show(name) {
    this.screen = name;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    this.onScreen(name);
    const first = document.querySelector('#screen-' + name + ' [data-nav]');
    if (first && name !== 'match') first.focus({ preventScroll: true });
  }

  /** Mulai alur pilih karakter dari awal (mode: 'versus' | 'training'). */
  startSelect(mode = 'versus') {
    this.sel.mode = mode;
    this.phase = 'p1';
    this.sel.p1 = null; this.sel.p2 = null;
    this.setPhaseUI();
    this.show('select');
    this.setFocusChar(this.focusChar, true);
  }

  setPhaseUI() {
    const p1 = this.phase === 'p1';
    const tr = this.sel.mode === 'training';
    $('#select-title').textContent = p1 ? (tr ? 'TRAINING: PILIH KARAKTERMU' : 'PILIH KARAKTERMU') : (tr ? 'TRAINING: PILIH DUMMY' : 'PILIH LAWAN (AI)');
    $('#select-step').textContent = p1 ? '1/3' : '2/3';
    $('#btn-random').hidden = p1;
    $('#btn-confirm').textContent = p1 ? 'PILIH KARAKTER INI' : (tr ? 'PILIH DUMMY INI' : 'LAWAN INI');
    for (const id in this.cards) this.cards[id].classList.toggle('is-p1', this.sel.p1 === id);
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
      // Klik tunggal hanya menyorot/memilih kartu; lanjut lewat tombol PILIH atau klik ganda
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
    for (const k in this.cards) this.cards[k].classList.toggle('focused', k === id);
    this.renderDetail(CHARACTERS[id]);
  }

  renderDetail(c) {
    const el = $('#char-detail');
    el.style.setProperty('--accent', c.colors.accent);
    const bars = computeBars(c);
    const row = (label, v, shown) =>
      `<div class="bar-row"><span>${label}</span><div class="track"><i style="width:${Math.max(6, Math.round(v * 100))}%"></i></div><b>${shown}</b></div>`;
    const chip = (id, color) => `<span class="chip" style="color:${color}">${CHARACTERS[id].name}</span>`;
    el.innerHTML = `
      <div class="dhead">
        <canvas id="detail-canvas" width="120" height="100"></canvas>
        <div>
          <h3>${c.name}</h3>
          <p class="sub">${c.title} &middot; ${c.style}</p>
          <p class="blurb">${c.blurb}</p>
        </div>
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
      <div class="info-block"><span class="tag good">COMBO</span>${(c.signatureCombos || []).map((x) => `${x.name} (${x.notation})`).join(' &middot; ')}</div>
      <div class="info-block"><span class="tag good">KUAT</span>${c.info.strengths}</div>
      <div class="info-block"><span class="tag bad">LEMAH</span>${c.info.weaknesses}</div>
      <div class="info-block">Unggul vs: ${c.info.strongVs.map((i) => chip(i, '#39ff88')).join('')}
        Rentan vs: ${c.info.weakVs.map((i) => chip(i, '#ff5a66')).join('')}</div>`;
    this.detailCanvas = $('#detail-canvas', el);
    this.detailCtx = this.detailCanvas.getContext('2d');
    this.detailCtx.imageSmoothingEnabled = false;
  }

  confirmChar() {
    this.audio.play('confirm');
    if (this.phase === 'p1') {
      this.sel.p1 = this.focusChar;
      this.phase = 'p2';
      this.setPhaseUI();
      // default fokus lawan: karakter pertama yang bukan pilihan P1
      const other = CHARACTER_LIST.find((c) => c.id !== this.sel.p1);
      this.setFocusChar(other.id, true);
    } else {
      this.sel.p2 = this.focusChar;
      this.toArena();
    }
  }

  toArena() {
    this.updateMatchup();
    this.show('arena');
    this.focusArena(this.sel.arena, true);
  }

  updateMatchup() {
    const a = CHARACTERS[this.sel.p1], b = CHARACTERS[this.sel.p2];
    if (a && b) $('#matchup').innerHTML = `<b style="color:${a.colors.accent}">${a.name}</b> VS <b style="color:${b.colors.accent}">${b.name}</b>`;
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
   * Event
   * ------------------------------------------------------------------ */
  bind() {
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);

    $('#btn-start').addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('versus'); });
    $('#btn-training')?.addEventListener('click', () => { this.audio.unlock(); this.audio.play('confirm'); this.startSelect('training'); });
    $('#btn-controls').addEventListener('click', () => { this.audio.play('select'); $('#controls-modal').hidden = false; $('#btn-controls-close').focus(); });
    $('#btn-controls-close').addEventListener('click', () => { this.audio.play('back'); $('#controls-modal').hidden = true; $('#btn-start').focus(); });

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
      setTimeout(() => { if (this.screen === 'select') this.toArena(); }, 550);
    });

    $('#arena-back').addEventListener('click', () => { this.audio.play('back'); this.phase = 'p2'; this.setPhaseUI(); this.show('select'); this.setFocusChar(this.sel.p2 || this.focusChar, true); });
    $('#btn-fight').addEventListener('click', () => {
      this.audio.play('confirm');
      this.onStartMatch({ p1: this.sel.p1, p2: this.sel.p2, arena: this.sel.arena, difficulty: this.sel.difficulty, mode: this.sel.mode });
    });

    $('#btn-rematch').addEventListener('click', () => { this.audio.play('confirm'); this.onStartMatch({ ...this.lastCfg }); });
    $('#btn-change').addEventListener('click', () => { this.audio.play('select'); this.startSelect(); });
    $('#btn-menu').addEventListener('click', () => { this.audio.play('back'); this.show('title'); });

    // Navigasi keyboard di menu: panah kiri/kanan/atas/bawah memindahkan fokus; Esc = kembali
    window.addEventListener('keydown', (e) => {
      if (this.screen === 'match') return;
      if (this.screen === 'title' && !$('#controls-modal').hidden) { if (e.key === 'Escape') $('#btn-controls-close').click(); return; }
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

  /** Menampilkan layar hasil pertandingan. */
  showResult(res) {
    this.lastResult = res;
    this.lastCfg = { p1: res.p1, p2: res.p2, arena: res.arena, difficulty: res.difficulty };
    const wId = res.winner === 0 ? res.p1 : res.winner === 1 ? res.p2 : null;
    const title = $('#result-title');
    const screen = $('#screen-result');
    if (wId) {
      const c = CHARACTERS[wId];
      screen.style.setProperty('--accent', c.colors.accent);
      title.textContent = c.name + ' MENANG!';
      this.resultChar = wId;
    } else {
      screen.style.setProperty('--accent', '#cfd0ff');
      title.textContent = 'SERI!';
      this.resultChar = res.p1;
    }
    $('#result-score').textContent = `RONDE ${res.wins[0]} - ${res.wins[1]}  ${res.winner === 0 ? '(KAMU MENANG)' : res.winner === 1 ? '(KAMU KALAH)' : ''}`;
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
        R.drawCharPreview(cx, c.id, c.id === this.focusChar ? fr : fr * 0.0 + 20, 96, 84);
      }
      if (this.detailCtx) R.drawCharPreview(this.detailCtx, this.focusChar, fr, 120, 100);
    } else if (this.screen === 'arena') {
      // pratinjau arena animasi (dibatasi ~20 fps agar hemat)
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
      R.drawCharPreview(this.resultCtx, this.resultChar, fr, 120, 100);
    }
  }
}

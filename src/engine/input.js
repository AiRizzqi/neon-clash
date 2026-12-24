/* =====================================================================
 * NEON CLASH 3.0 — src/engine/input.js
 * ---------------------------------------------------------------------
 * Satu pintu masuk untuk SEMUA kontrol:
 *   - Keyboard Pemain 1 & Pemain 2 independen (dengan Keyboard Remapping)
 *   - Dukungan Gamepad API hingga 2 controller (P1 & P2)
 *   - Tombol sentuh mobile (untuk P1)
 *
 * ATURAN ANTI-KONFLIK PvP:
 *   - Saat mode PvP aktif (pvpMode = true): P1 dan P2 memiliki kanal
 *     terpisah penuh. Tidak ada tombol P1 yang bisa mengendalikan P2
 *     maupun sebaliknya.
 *   - Saat mode 1P (pvpMode = false): tombol panah tetap nyaman dipakai
 *     sebagai alternatif gerak P1 selama tidak bentrok dengan remap P1.
 *   - Saat pause/blur/disable: releaseAll() membersihkan seluruh state
 *     sehingga tidak ada tombol tertahan.
 * ===================================================================== */

import { DEFAULT_KEYBINDS, P2_ALT_KEYS, storage } from './storage.js';
import { GamepadManager } from './gamepad.js';

const HOTKEYS = { KeyH: 'debug', KeyM: 'mute', KeyP: 'pause', KeyF: 'fullscreen', Escape: 'pause' };
export const HELD_ACTIONS = ['left', 'right', 'down'];
export const PRESS_ACTIONS = ['jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'special', 'grab', 'mode', 'burst'];
export const ALL_ACTIONS = [...HELD_ACTIONS, ...PRESS_ACTIONS];

const P1_EXTRA_KEYS = { KeyG: 'grab' }; // G tetap menjadi alias Grab untuk P1

/** Memformat kode tombol DOM menjadi label ringkas untuk UI. */
export function formatKeyCode(code) {
  if (!code) return '-';
  const map = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
    ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT',
    Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', NumpadSubtract: 'NUM-', Space: 'SPACE',
  };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'NUM' + code.slice(6);
  return code.toUpperCase();
}

function makeChannel() {
  const sources = {};
  for (const a of ALL_ACTIONS) sources[a] = new Set();
  return { sources, pressed: new Set(), dirPressed: new Set() };
}

export class Input {
  constructor(store = storage) {
    this.store = store;
    this.channels = [makeChannel(), makeChannel()];
    this.enabled = false;
    this.pvpMode = false;          // true saat 2P Local Multiplayer
    this.remapping = null;         // callback(code) saat menunggu tombol baru di menu Remap
    this.onHotkey = null;
    this.onChange = null;
    this.gamepads = new GamepadManager();

    this.codeMapP1 = {};
    this.codeMapP2 = {};
    this.rebuildKeyMaps();

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (e) => this.keyDown(e));
      window.addEventListener('keyup', (e) => this.keyUp(e));
      window.addEventListener('blur', () => this.releaseAll());
    }
  }

  /** Membangun peta keyCode -> aksi untuk P1 dan P2 dari storage tanpa konflik. */
  rebuildKeyMaps() {
    const kb = this.store.getKeybinds();
    this.codeMapP1 = {};
    this.codeMapP2 = {};
    for (const a of ALL_ACTIONS) {
      if (kb.p1[a]) this.codeMapP1[kb.p1[a]] = a;
      if (kb.p2[a]) this.codeMapP2[kb.p2[a]] = a;
    }
    // Alias G untuk P1 Grab bila tidak dipakai tombol lain
    for (const code in P1_EXTRA_KEYS) {
      if (!this.codeMapP1[code] && !this.codeMapP2[code]) this.codeMapP1[code] = P1_EXTRA_KEYS[code];
    }
    // Alias tombol laptop kanan (, . / ; ' [ ]) untuk P2 bila belum dipakai P1/P2
    for (const code in P2_ALT_KEYS) {
      if (!this.codeMapP1[code] && !this.codeMapP2[code]) this.codeMapP2[code] = P2_ALT_KEYS[code];
    }
  }

  /**
   * Mengubah tombol untuk pemain `playerIdx` (0/1) dan `action`.
   * Menolak tombol hotkey sistem & mencegah konflik antar aksi/pemain.
   */
  setBinding(playerIdx, action, code) {
    if (!ALL_ACTIONS.includes(action)) return { ok: false, reason: 'Aksi tidak valid' };
    if (HOTKEYS[code]) return { ok: false, reason: 'Tombol dipakai hotkey sistem (H/M/P/F/ESC)' };
    const kb = this.store.getKeybinds();
    // Cek bentrok pada P1 & P2
    for (const [pIdx, key] of [[0, 'p1'], [1, 'p2']]) {
      for (const act of ALL_ACTIONS) {
        if (pIdx === playerIdx && act === action) continue;
        if (kb[key][act] === code) {
          return { ok: false, reason: `Bentrok dengan P${pIdx + 1} ${act.toUpperCase()}` };
        }
      }
    }
    this.store.setKeybind(playerIdx, action, code);
    this.rebuildKeyMaps();
    return { ok: true };
  }

  resetBindings() {
    this.store.resetKeybinds();
    this.rebuildKeyMaps();
  }

  getBindings() {
    return this.store.getKeybinds();
  }

  setPvpMode(on) {
    this.pvpMode = !!on;
    this.releaseAll();
  }

  resolveKey(code) {
    if (this.codeMapP1[code]) return { player: 0, action: this.codeMapP1[code] };
    if (this.pvpMode) {
      if (this.codeMapP2[code]) return { player: 1, action: this.codeMapP2[code] };
      return null;
    }
    // Di mode 1P: tombol panah & ShiftRight tetap bisa membantu P1 bila bukan konflik
    const fallback1P = {
      ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'jump', ShiftRight: 'dash',
    };
    if (fallback1P[code]) return { player: 0, action: fallback1P[code] };
    return null;
  }

  keyDown(e) {
    // Mode tangkap tombol untuk UI Keyboard Remapping
    if (this.remapping) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.remapping;
      this.remapping = null;
      cb(e.code);
      return;
    }
    const hot = HOTKEYS[e.code];
    if (hot && !e.repeat && (this.enabled || hot === 'mute' || hot === 'fullscreen')) {
      e.preventDefault();
      if (this.onHotkey) this.onHotkey(hot);
      return;
    }
    if (!this.enabled) return;
    const target = this.resolveKey(e.code);
    if (!target) return;
    e.preventDefault();
    if (e.repeat) return;
    this.press(target.action, 'kb:' + e.code, target.player);
  }

  keyUp(e) {
    // Lepas di kedua kanal agar perubahan pvpMode/remap tidak menyisakan tombol tertahan
    for (let p = 0; p < 2; p++) {
      const map = p === 0 ? this.codeMapP1 : this.codeMapP2;
      const act = map[e.code];
      if (act) this.release(act, 'kb:' + e.code, p);
    }
    const fb = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'jump', ShiftRight: 'dash' }[e.code];
    if (fb) this.release(fb, 'kb:' + e.code, 0);
  }

  /** Menekan aksi pada kanal pemain `playerIdx` (0 = P1, 1 = P2). */
  press(action, source, playerIdx = 0) {
    const ch = this.channels[playerIdx];
    const set = ch && ch.sources[action];
    if (!set) return;
    const wasEmpty = set.size === 0;
    set.add(source);
    if (wasEmpty && PRESS_ACTIONS.includes(action)) ch.pressed.add(action);
    if (wasEmpty && (action === 'left' || action === 'right')) ch.dirPressed.add(action);
    if (playerIdx === 0 && this.onChange) this.onChange(action, true);
  }

  release(action, source, playerIdx = 0) {
    const ch = this.channels[playerIdx];
    const set = ch && ch.sources[action];
    if (!set) return;
    set.delete(source);
    if (playerIdx === 0 && this.onChange) this.onChange(action, set.size > 0);
  }

  /** Dipanggil oleh kontrol sentuh mobile (mengendalikan P1). */
  setVirtual(action, down, id = 'touch') {
    if (down) this.press(action, id, 0);
    else this.release(action, id, 0);
  }

  /** Bersihkan seluruh input tertahan (saat pause, unpause, blur, atau pindah layar). */
  releaseAll() {
    for (const ch of this.channels) {
      for (const k in ch.sources) ch.sources[k].clear();
      ch.pressed.clear();
      ch.dirPressed.clear();
    }
    this.gamepads.resetState();
  }

  /**
   * Membaca input satu frame untuk pemain `playerIdx` (0 = P1, 1 = P2).
   * Menggabungkan Keyboard + Gamepad + Virtual Touch (khusus P1) tanpa konflik.
   */
  readPlayer(playerIdx = 0) {
    const ch = this.channels[playerIdx] || this.channels[0];
    const gp = this.gamepads.poll(playerIdx);
    if (gp.pausePressed && this.enabled && this.onHotkey) {
      this.onHotkey('pause');
    }

    const inp = {
      left: ch.sources.left.size > 0 || gp.held.left,
      right: ch.sources.right.size > 0 || gp.held.right,
      down: ch.sources.down.size > 0 || gp.held.down,
      leftPressed: ch.dirPressed.has('left') || gp.dirPressed.has('left'),
      rightPressed: ch.dirPressed.has('right') || gp.dirPressed.has('right'),
    };
    for (const a of PRESS_ACTIONS) {
      inp[a] = ch.pressed.has(a) || gp.pressed.has(a);
    }
    ch.pressed.clear();
    ch.dirPressed.clear();
    return inp;
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.releaseAll();
  }
}

export { DEFAULT_KEYBINDS };

/* =====================================================================
 * NEON CLASH — src/engine/input.js
 * ---------------------------------------------------------------------
 * Satu pintu masuk untuk SEMUA kontrol: keyboard dan tombol sentuh.
 *
 * Aksi arah (left/right/down) bersifat "ditahan" (held).
 * Aksi lain (jump/dash/light/heavy/special) bersifat "sekali tekan"
 * (edge): disimpan dalam antrean sampai frame logika berikutnya
 * mengambilnya lewat readPlayer(). Dengan begitu tidak ada tombol yang
 * terlewat walau FPS layar turun.
 * ===================================================================== */

const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyS: 'down', ArrowDown: 'down',
  KeyW: 'jump', ArrowUp: 'jump',
  ShiftLeft: 'dash', ShiftRight: 'dash',
  KeyJ: 'punch',      // Tinju (S+J = jongkok, di udara = Air Punch, juga Throw Break)
  KeyK: 'kick',       // Tendang (S+K = sapuan bawah, di udara = Air Kick)
  KeyU: 'style',      // Serangan Khas / Senjata (S+U di tanah = Launcher)
  KeyI: 'unblock',    // Unblockable (bisa juga J + K bersamaan)
  KeyL: 'special',    // Jurus Spesial (energi 100%)
  KeyO: 'grab',       // Grab / Bantingan jarak dekat (juga tombol G)
  KeyG: 'grab',
};

const HOTKEYS = { KeyH: 'debug', KeyM: 'mute', KeyP: 'pause', KeyF: 'fullscreen', Escape: 'pause' };
const HELD_ACTIONS = ['left', 'right', 'down'];
const PRESS_ACTIONS = ['jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'special', 'grab'];

export class Input {
  constructor() {
    // sources[aksi] = himpunan sumber yang sedang menahan ("kb:KeyA", "touch:dpad", ...)
    this.sources = {};
    for (const a of [...HELD_ACTIONS, ...PRESS_ACTIONS]) this.sources[a] = new Set();
    this.pressed = new Set();      // aksi "sekali tekan" yang menunggu dibaca
    this.dirPressed = new Set();   // deteksi input arah BARU (edge-trigger) untuk Perfect Parry
    this.enabled = false;          // hanya menangkap tombol saat match berjalan
    this.onHotkey = null;          // callback(nama) untuk H/M/P
    this.onChange = null;          // callback saat aksi arah berubah (untuk UI sentuh)

    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keyUp(e));
    window.addEventListener('blur', () => this.releaseAll());
  }

  keyDown(e) {
    const hot = HOTKEYS[e.code];
    // Izinkan Mute (M) dan Fullscreen (F) tetap berfungsi di lobby/menu utama
    if (hot && !e.repeat && (this.enabled || hot === 'mute' || hot === 'fullscreen')) {
      e.preventDefault();
      if (this.onHotkey) this.onHotkey(hot);
      return;
    }
    const action = KEYMAP[e.code];
    if (!action || !this.enabled) return;
    e.preventDefault();
    if (e.repeat) return;
    this.press(action, 'kb:' + e.code);
  }

  keyUp(e) {
    const action = KEYMAP[e.code];
    if (action) this.release(action, 'kb:' + e.code);
  }

  /** Menekan aksi dari sebuah sumber (keyboard / tombol sentuh). */
  press(action, source) {
    const set = this.sources[action];
    if (!set) return;
    const wasEmpty = set.size === 0;
    set.add(source);
    if (wasEmpty && PRESS_ACTIONS.includes(action)) this.pressed.add(action);
    if (wasEmpty && (action === 'left' || action === 'right')) this.dirPressed.add(action);
    if (this.onChange) this.onChange(action, true);
  }

  release(action, source) {
    const set = this.sources[action];
    if (!set) return;
    set.delete(source);
    if (this.onChange) this.onChange(action, set.size > 0);
  }

  /** Dipanggil oleh kontrol sentuh (D-pad, tombol aksi). */
  setVirtual(action, down, id = 'touch') {
    if (down) this.press(action, id);
    else this.release(action, id);
  }

  releaseAll() {
    for (const k in this.sources) this.sources[k].clear();
    this.pressed.clear();
    this.dirPressed.clear();
  }

  /** Membaca input Pemain 1 untuk satu frame logika (dan mengosongkan antrean). */
  readPlayer() {
    const inp = {
      left: this.sources.left.size > 0,
      right: this.sources.right.size > 0,
      down: this.sources.down.size > 0,
      leftPressed: this.dirPressed.has('left'),
      rightPressed: this.dirPressed.has('right'),
    };
    for (const a of PRESS_ACTIONS) inp[a] = this.pressed.has(a);
    this.pressed.clear();
    this.dirPressed.clear();
    return inp;
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.releaseAll();
  }
}

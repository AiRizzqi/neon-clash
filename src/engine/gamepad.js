/* =====================================================================
 * NEON CLASH 3.0 — src/engine/gamepad.js
 * ---------------------------------------------------------------------
 * Integrasi Gamepad API (mendukung hingga 2 controller untuk 1P & 2P).
 * - Aman di browser yang belum mendukung Gamepad API maupun Node.js.
 * - Menangani disconnect dengan bersih sehingga tombol tidak pernah macet.
 * - Menyediakan utilitas getaran (vibration / haptics) opsional.
 *
 * Pemetaan Standard Gamepad:
 *   D-Pad / Left Stick : Gerak / Lompat / Jongkok
 *   X (2)              : Tinju (J)
 *   A (0)              : Tendang (K)
 *   Y (3)              : Serangan Khas / Launcher (U)
 *   B (1)              : Jurus Spesial (L)
 *   LB (4)             : Dash / Tech Roll (Shift)
 *   RB (5)             : Unblockable (I)
 *   LT (6)             : Grab (O)
 *   RT (7)             : Character Mode (T)
 *   Start (9)          : Pause (P)
 * ===================================================================== */

const DEADZONE = 0.36;
const BUTTON_MAP = {
  2: 'punch',
  0: 'kick',
  3: 'style',
  1: 'special',
  4: 'dash',
  5: 'unblock',
  6: 'grab',
  7: 'mode',
  8: 'burst',
};

const ALL_ACTIONS = ['left', 'right', 'down', 'jump', 'dash', 'punch', 'kick', 'style', 'unblock', 'grab', 'special', 'mode', 'burst'];

export class GamepadManager {
  constructor() {
    this.prev = [new Set(), new Set()];
    this.prevPause = [false, false];
    this.connected = [false, false];
    this.names = ['', ''];
    this.onChange = null;

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', () => this.refreshList());
      window.addEventListener('gamepaddisconnected', (e) => {
        // Segera bersihkan status agar disconnect tidak meninggalkan input tertahan
        const idx = e.gamepad ? e.gamepad.index : -1;
        if (idx === 0 || idx === 1) {
          this.prev[idx].clear();
          this.prevPause[idx] = false;
          this.connected[idx] = false;
          this.names[idx] = '';
        }
        this.refreshList();
      });
    }
  }

  /** Membaca daftar gamepad aktif dari browser (atau array kosong di Node). */
  getRawPads() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
    try {
      const list = navigator.getGamepads();
      const active = [];
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].connected) active.push(list[i]);
      }
      return active;
    } catch {
      return [];
    }
  }

  refreshList() {
    const pads = this.getRawPads();
    for (let p = 0; p < 2; p++) {
      const pad = pads[p] || null;
      this.connected[p] = !!pad;
      this.names[p] = pad ? (pad.id || `Gamepad ${p + 1}`) : '';
      if (!pad) {
        this.prev[p].clear();
        this.prevPause[p] = false;
      }
    }
    if (this.onChange) this.onChange(this.getStatus());
  }

  getStatus() {
    return { p1: this.connected[0], p2: this.connected[1], names: [...this.names] };
  }

  resetState() {
    this.prev[0].clear();
    this.prev[1].clear();
    this.prevPause[0] = false;
    this.prevPause[1] = false;
  }

  /**
   * Membaca 1 frame input untuk pemain `playerIdx` (0 = P1, 1 = P2).
   * Mengembalikan { held, pressed, dirPressed, pausePressed }.
   */
  poll(playerIdx) {
    const pads = this.getRawPads();
    const pad = pads[playerIdx] || null;
    const prevSet = this.prev[playerIdx];
    const held = {};
    const pressed = new Set();
    const dirPressed = new Set();
    for (const a of ALL_ACTIONS) held[a] = false;

    if (!pad) {
      if (this.connected[playerIdx]) {
        this.connected[playerIdx] = false;
        this.names[playerIdx] = '';
        if (this.onChange) this.onChange(this.getStatus());
      }
      prevSet.clear();
      this.prevPause[playerIdx] = false;
      return { held, pressed, dirPressed, pausePressed: false };
    }

    if (!this.connected[playerIdx]) {
      this.connected[playerIdx] = true;
      this.names[playerIdx] = pad.id || `Gamepad ${playerIdx + 1}`;
      if (this.onChange) this.onChange(this.getStatus());
    }

    const btn = (i) => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.45));
    const ax0 = pad.axes[0] || 0;
    const ax1 = pad.axes[1] || 0;

    held.left = ax0 < -DEADZONE || btn(14);
    held.right = ax0 > DEADZONE || btn(15);
    held.down = ax1 > DEADZONE || btn(13);
    held.jump = ax1 < -DEADZONE || btn(12);

    for (const idx in BUTTON_MAP) {
      if (btn(Number(idx))) held[BUTTON_MAP[idx]] = true;
    }

    const nextSet = new Set();
    for (const a of ALL_ACTIONS) {
      if (held[a]) {
        nextSet.add(a);
        if (!prevSet.has(a)) {
          pressed.add(a);
          if (a === 'left' || a === 'right') dirPressed.add(a);
        }
      }
    }
    this.prev[playerIdx] = nextSet;

    const pauseNow = btn(9);
    const pausePressed = pauseNow && !this.prevPause[playerIdx];
    this.prevPause[playerIdx] = pauseNow;

    return { held, pressed, dirPressed, pausePressed };
  }
}

/** Getaran ringan di perangkat mobile / gamepad bila fitur aktif. */
export function triggerVibration(ms = 24, enabled = true) {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch { /* abaikan */ }
}

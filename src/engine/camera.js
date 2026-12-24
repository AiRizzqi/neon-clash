/* =====================================================================
 * NEON CLASH 2.0 — src/engine/camera.js
 * ---------------------------------------------------------------------
 * Sistem Kamera Dinamis (fixed timestep 60 FPS):
 *   - Hanya diterapkan saat render dunia/arena/karakter/VFX.
 *   - TIDAK PERNAH menggeser HUD.
 *   - TIDAK PERNAH mengubah koordinat hitbox / hurtbox / fisika.
 *   - Ter-clamp tegas terhadap dimensi 480x270 sehingga tidak menampilkan
 *     area kosong di luar arena dan tidak membuat karakter keluar layar.
 * ===================================================================== */

export class Camera {
  constructor(width = 480, height = 270) {
    this.w = width;
    this.h = height;
    this.enabled = true;
    this.reset();
  }

  reset() {
    this.zoom = 1;
    this.targetZoom = 1;
    this.x = this.w / 2;
    this.y = this.h / 2;
    this.targetX = this.w / 2;
    this.targetY = this.h / 2;
    this.holdFrames = 0;     // berapa lama zoom ditahan sebelum kembali ke 1.0
    this.speed = 0.2;
    this.priority = 0;       // momen penting (Finisher/Ultimate) tidak ditimpa momen kecil
    this.floorShake = 0;     // getaran lantai visual khusus (mis. Reactor Annihilation)
  }

  /**
   * Memicu zoom/fokus kamera sesaat pada momen penting.
   * Mendukung 2 bentuk pemanggilan:
   *   focus({ zoom, x, y, hold, speed, priority })
   *   focus(x, y, zoom, hold, priority, speed)
   */
  focus(a, b, c, d, e, f) {
    if (!this.enabled) return;
    let x = this.w / 2, y = this.h / 2, zoom = 1.12, hold = 12, priority = 1, speed = 0.24;
    if (a && typeof a === 'object') {
      ({ zoom = 1.12, x = this.w / 2, y = this.h / 2, hold = 12, speed = 0.24, priority = 1 } = a);
    } else if (typeof a === 'number') {
      x = a;
      if (typeof b === 'number') y = b;
      if (typeof c === 'number') zoom = c;
      if (typeof d === 'number') hold = d;
      if (typeof e === 'number') priority = e;
      if (typeof f === 'number') speed = f;
    }
    if (priority < this.priority && this.holdFrames > 0) return;
    this.targetZoom = Math.max(1, Math.min(1.38, zoom));
    this.targetX = x;
    this.targetY = y;
    this.holdFrames = Math.max(hold, 1);
    this.speed = speed;
    this.priority = priority;
  }

  /** Mengunci kamera agar mengikuti target secara kontinyu (Grab / Finisher / Ultimate). */
  track(x, y, zoom = 1.16, priority = 2) {
    if (!this.enabled) return;
    if (priority < this.priority && this.holdFrames > 0) return;
    this.targetZoom = Math.max(1, Math.min(1.38, zoom));
    this.targetX = x;
    this.targetY = y;
    this.holdFrames = 4;
    this.speed = 0.22;
    this.priority = priority;
  }

  /** Update 1 langkah logika (1/60 detik). */
  update(fighters) {
    if (this.floorShake > 0) this.floorShake--;
    if (!this.enabled) {
      this.zoom = 1;
      this.x = this.w / 2;
      this.y = this.h / 2;
      this.holdFrames = 0;
      this.priority = 0;
      return;
    }

    if (this.holdFrames > 0) {
      this.holdFrames--;
      if (this.holdFrames === 0) {
        this.targetZoom = 1;
        this.targetX = this.w / 2;
        this.targetY = this.h / 2;
        this.priority = 0;
        this.speed = 0.14;
      }
    }

    // Jaga agar kedua karakter tetap di dalam tampilan kamera saat zoom aktif (kecuali Finisher prioritas >= 4)
    if (this.targetZoom > 1.01 && fighters && fighters.length === 2 && this.priority < 4) {
      const [a, b] = fighters;
      const spanX = Math.abs(a.x - b.x) + 120;
      const maxSafeZoom = Math.max(1, Math.min(this.targetZoom, this.w / spanX));
      this.targetZoom = maxSafeZoom;
    }

    this.zoom += (this.targetZoom - this.zoom) * this.speed;
    this.x += (this.targetX - this.x) * this.speed;
    this.y += (this.targetY - this.y) * this.speed;

    if (Math.abs(this.zoom - 1) < 0.003 && this.holdFrames <= 0) {
      this.zoom = 1;
      this.x = this.w / 2;
      this.y = this.h / 2;
    }

    // Clamp agar kamera tidak pernah menampilkan area kosong di luar arena 480x270
    const halfW = this.w / (2 * this.zoom);
    const halfH = this.h / (2 * this.zoom);
    this.x = Math.max(halfW, Math.min(this.w - halfW, this.x));
    this.y = Math.max(halfH, Math.min(this.h - halfH, this.y));
  }

  /** Menerapkan transformasi kamera ke canvas context (hanya dunia, bukan HUD). */
  apply(ctx, shake = { x: 0, y: 0 }) {
    const sy = this.floorShake > 0 ? ((this.floorShake % 2) ? 2 : -2) : 0;
    if (this.zoom <= 1.001) {
      ctx.translate(shake.x, shake.y + sy);
      return;
    }
    ctx.translate(this.w / 2 + shake.x, this.h / 2 + shake.y + sy);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }
}

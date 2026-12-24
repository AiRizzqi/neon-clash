/* =====================================================================
 * NEON CLASH — src/engine/vfx.js
 * ---------------------------------------------------------------------
 * Sistem efek visual:
 *   - Partikel piksel (percikan hit, tangkis, debu, ledakan)
 *   - Slash arc  : lengkung cahaya tajam mengikuti arah serangan
 *   - Ring       : gelombang kejut melebar
 *   - Flash layar, screen shake, dan SLOW-MOTION saat K.O.
 *
 * Semua update berjalan per FRAME LOGIKA (1/60 detik), kecuali timer
 * slow-motion yang memakai waktu nyata (detik) lewat updateReal().
 * ===================================================================== */

import { drawText } from './pixelfont.js';

const DEG = Math.PI / 180;
const MAX_PARTICLES = 700;

export class VFX {
  constructor() {
    this.particles = [];
    this.slashes = [];
    this.rings = [];
    this.texts = [];       // teks mengambang (mis. GUARD BREAK!)
    this.flashAlpha = 0;
    this.flashColor = '#ffffff';
    this.shakeAmp = 0;
    this.shakeFrames = 0;
    this.slow = { remaining: 0, total: 0, scale: 1 };
  }

  clear() {
    this.particles.length = 0;
    this.slashes.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.flashAlpha = 0;
    this.shakeAmp = 0;
    this.shakeFrames = 0;
    this.slow.remaining = 0;
  }

  /* ---------------- kontrol waktu & kamera ---------------- */

  /** Faktor kecepatan game (1 = normal, <1 = slow-motion). */
  get timeScale() {
    const s = this.slow;
    if (s.remaining <= 0) return 1;
    // 0.35 detik terakhir: kembali ke kecepatan normal secara halus
    const k = Math.min(1, s.remaining / 0.35);
    return 1 - (1 - s.scale) * k;
  }

  startSlowmo(scale, seconds) {
    this.slow = { remaining: seconds, total: seconds, scale };
  }

  get slowmoActive() { return this.slow.remaining > 0; }

  /** Dipanggil tiap frame render dengan dt waktu NYATA (detik). */
  updateReal(dt) {
    if (this.slow.remaining > 0) this.slow.remaining = Math.max(0, this.slow.remaining - dt);
  }

  flash(alpha = 0.8, color = '#ffffff') {
    this.flashAlpha = alpha;
    this.flashColor = color;
  }

  shake(amp, frames = 8) {
    if (amp >= this.shakeAmp) { this.shakeAmp = amp; this.shakeFrames = frames; }
  }

  /** Offset kamera saat shake (bilangan bulat agar tetap tajam). */
  getShakeOffset() {
    if (this.shakeFrames <= 0) return { x: 0, y: 0 };
    const a = this.shakeAmp * (this.shakeFrames / 10 > 1 ? 1 : this.shakeFrames / 10 + 0.3);
    return { x: Math.round((Math.random() * 2 - 1) * a), y: Math.round((Math.random() * 2 - 1) * a) };
  }

  /* ---------------- pembuat efek ---------------- */

  particle(p) {
    if (this.particles.length > MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      x: p.x, y: p.y, vx: p.vx || 0, vy: p.vy || 0, g: p.g || 0, drag: p.drag ?? 0.96,
      life: p.life, maxLife: p.life, size: p.size || 1, color: p.color, glow: !!p.glow,
    });
  }

  /** Percikan piksel saat serangan mengenai. power: 1 = ringan, 2 = berat. */
  hitSparks(x, y, color, power = 1, dir = 1) {
    const n = 10 + power * 8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (1 + Math.random() * 3.2) * (0.8 + power * 0.45);
      this.particle({
        x, y, vx: Math.cos(a) * sp + dir * power * 0.8, vy: Math.sin(a) * sp - 0.4, g: 0.08,
        life: 14 + Math.random() * 14, size: Math.random() < 0.3 ? 2 : 1,
        color: Math.random() < 0.45 ? '#ffffff' : color, glow: true,
      });
    }
    this.ring(x, y, color, 3, 12 + power * 8, 10 + power * 2);
    // garis cahaya tajam (spark lines)
    for (let i = 0; i < 4 + power * 2; i++) {
      const a = (Math.random() - 0.5) * 2.4 + (dir > 0 ? 0 : Math.PI);
      this.slashes.push({
        kind: 'line', x, y, ang: a, len: 14 + Math.random() * 14 * power,
        life: 7, maxLife: 7, color, w: 2,
      });
    }
  }

  /** Percikan biru saat serangan ditangkis. */
  blockSparks(x, y, dir) {
    for (let i = 0; i < 14; i++) {
      const a = (Math.random() - 0.5) * 2.6 + (dir > 0 ? Math.PI : 0); // memantul ke arah penyerang
      const sp = 1 + Math.random() * 3;
      this.particle({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.3, g: 0.06,
        life: 12 + Math.random() * 10, size: Math.random() < 0.3 ? 2 : 1,
        color: Math.random() < 0.4 ? '#ffffff' : '#35a7ff', glow: true,
      });
    }
    this.ring(x, y, '#35a7ff', 2, 14, 9);
  }

  dust(x, y, count = 5, dir = 0) {
    for (let i = 0; i < count; i++) {
      this.particle({
        x: x + (Math.random() - 0.5) * 10, y: y - 1,
        vx: (Math.random() - 0.5) * 1.4 + dir * 0.6, vy: -Math.random() * 0.8,
        g: -0.01, drag: 0.93, life: 16 + Math.random() * 10, size: 2, color: '#6d6d88',
      });
    }
  }

  /** Ledakan partikel besar (K.O., jurus spesial). */
  explosion(x, y, color, count = 70) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 5;
      this.particle({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, g: 0.06, drag: 0.97,
        life: 30 + Math.random() * 40, size: Math.random() < 0.35 ? 3 : 2,
        color: Math.random() < 0.3 ? '#ffffff' : (Math.random() < 0.5 ? color : '#ffd36a'), glow: true,
      });
    }
    this.ring(x, y, color, 4, 60, 22);
    this.ring(x, y, '#ffffff', 2, 36, 14);
  }

  /** Aura listrik / percikan jejak (dipakai Thunder Rush, Hyper Beam). */
  sparkTrail(x, y, color, count = 2) {
    for (let i = 0; i < count; i++) {
      this.particle({
        x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 22,
        vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6,
        life: 8 + Math.random() * 8, size: Math.random() < 0.4 ? 2 : 1,
        color: Math.random() < 0.5 ? '#ffffff' : color, glow: true,
      });
    }
  }

  /** Partikel energi sesuai warna karakter yang tersedot ke tubuh saat charge Unblockable. */
  unblockCharge(x, y, color = '#ff5a1a', count = 3) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 20 + Math.random() * 18;
      const life = 10 + Math.floor(Math.random() * 6);
      this.particle({
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist * 0.9,
        vx: -Math.cos(a) * (dist / life) * 1.1,
        vy: -Math.sin(a) * (dist / life) * 0.9,
        drag: 0.98,
        life,
        size: Math.random() < 0.45 ? 2 : 1,
        color: Math.random() < 0.25 ? '#ffffff' : color,
        glow: true,
      });
    }
  }

  /** Pecahan perisai biru & ledakan energi warna karakter saat Guard Break. */
  guardBreak(x, y, dir, color = '#ff5a1a', textX, textY) {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.4 + Math.random() * 4.4;
      this.particle({
        x, y,
        vx: Math.cos(a) * sp + dir * 1.2,
        vy: Math.sin(a) * sp - 1.2,
        g: 0.12, drag: 0.96,
        life: 20 + Math.random() * 18,
        size: Math.random() < 0.45 ? 3 : 2,
        color: i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? '#35a7ff' : color),
        glow: true,
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      this.slashes.push({
        kind: 'line', x, y, ang: a, len: 20 + Math.random() * 16,
        life: 10, maxLife: 10, color: i % 2 ? '#35a7ff' : color, w: 2,
      });
    }
    this.ring(x, y, '#35a7ff', 4, 34, 14);
    this.ring(x, y, color, 6, 48, 18);
    this.popup(textX ?? x, textY ?? (y - 24), 'GUARD BREAK!', color, 54);
  }

  /** Percikan baja saat Super Armor Titan-X menahan serangan ringan. */
  armorSpark(x, y) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 2.8;
      this.particle({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.5, g: 0.08,
        life: 12 + Math.random() * 8, size: 2,
        color: i % 2 ? '#ffffff' : '#ff3b30', glow: true,
      });
    }
    this.ring(x, y, '#ff3b30', 3, 20, 10);
    this.popup(x, y - 22, 'ARMOR!', '#ff3b30', 30);
  }

  /** Efek tolakan saat korban berhasil melakukan Throw Break (menekan J). */
  throwBreak(x, y) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      this.particle({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 0.94,
        life: 14 + Math.random() * 10, size: 2,
        color: i % 2 ? '#ffffff' : '#00f0ff', glow: true,
      });
    }
    this.ring(x, y, '#ffffff', 4, 32, 12);
    this.ring(x, y, '#00f0ff', 2, 22, 10);
    this.popup(x, y - 26, 'THROW BREAK!', '#00f0ff', 46);
  }

  /** Efek benturan bantingan di momen THROW_IMPACT (berbeda tiap karakter). */
  throwSlam(x, y, color, opts = {}) {
    const heavySlam = typeof opts === 'boolean' ? opts : !!opts.heavySlam;
    const type = typeof opts === 'object' ? opts.throwType : null;
    const dir = typeof opts === 'object' ? (opts.dir || 1) : 1;
    const n = heavySlam ? 46 : type === 'thunder_suplex' ? 28 : 20;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + Math.random() * Math.PI;
      const sp = (heavySlam ? 2.2 : 1.3) + Math.random() * (heavySlam ? 5.0 : 3.0);
      this.particle({
        x: x + (Math.random() - 0.5) * 14, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.14, drag: 0.96,
        life: (heavySlam ? 26 : 16) + Math.random() * 16,
        size: heavySlam && i % 3 === 0 ? 3 : 2,
        color: i % 4 === 0 ? '#ffffff' : color, glow: true,
      });
    }
    this.ring(x, y, color, 6, heavySlam ? 64 : 36, heavySlam ? 22 : 13);
    if (type === 'phantom_reversal') {
      // Tebasan energi cyan penutup
      this.slash(x, y - 16, dir, { r: 42, from: -110, to: 40, w: 6, color: '#00f0ff', life: 13 });
      this.popup(x, y - 34, 'REVERSAL!', '#00f0ff', 36);
    } else if (type === 'thunder_suplex') {
      // Percikan listrik kuning di sekitar suplex
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        this.slashes.push({ kind: 'line', x, y: y - 8, ang: a, len: 14 + Math.random() * 14, life: 9, maxLife: 9, color: i % 2 ? '#ffffff' : '#ffe14a', w: 2 });
      }
      this.popup(x, y - 36, 'SUPLEX!', '#ffe14a', 36);
    } else if (type === 'celestial_spin') {
      // Tendangan penutup magenta
      this.slash(x, y - 18, dir, { r: 40, from: 70, to: -60, w: 6, color: '#ff2bd6', life: 13 });
      this.popup(x, y - 34, 'SPIN!', '#ff2bd6', 34);
    } else if (heavySlam) {
      // TITAN-X: shockwave merah masif
      this.ring(x, y, '#ff3b30', 10, 78, 26);
      this.ring(x, y, '#ffffff', 4, 42, 14);
      this.dust(x, y, 16, 0);
      this.popup(x, y - 40, 'CRUSH!', '#ff3b30', 42);
    }
  }

  /** Efek popup & cincin saat Defense Break aktif. */
  defenseBreak(x, y, color = '#ff5a1a') {
    this.ring(x, y, '#ff5a1a', 4, 30, 14);
    this.popup(x, y - 16, 'DEFENSE BROKEN!', color, 58);
  }

  /** Efek benturan khusus COUNTER HIT (percikan merah-emas tajam + popup "COUNTER HIT!"). */
  counterHit(x, y, dir, textX, textY) {
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.6 + Math.random() * 4.4;
      this.particle({
        x, y, vx: Math.cos(a) * sp + dir * 1.3, vy: Math.sin(a) * sp - 0.5, g: 0.07, drag: 0.95,
        life: 16 + Math.random() * 14, size: i % 3 === 0 ? 3 : 2,
        color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#ffe14a' : '#ff3b30'), glow: true,
      });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      this.slashes.push({
        kind: 'line', x, y, ang: a, len: 18 + Math.random() * 16,
        life: 9, maxLife: 9, color: i % 2 ? '#ffe14a' : '#ff3b30', w: 2,
      });
    }
    this.ring(x, y, '#ff3b30', 3, 32, 13);
    this.ring(x, y, '#ffe14a', 2, 20, 10);
    this.popup(textX ?? x, textY ?? (y - 24), 'COUNTER HIT!', '#ffe14a', 46);
  }

  /** Efek perisai cyan & kilau tajam saat PERFECT PARRY berhasil. */
  perfectParry(x, y, dir, textX, textY) {
    for (let i = 0; i < 22; i++) {
      const a = (Math.random() - 0.5) * 2.8 + (dir > 0 ? Math.PI : 0);
      const sp = 1.5 + Math.random() * 4.0;
      this.particle({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.4, g: 0.04, drag: 0.94,
        life: 14 + Math.random() * 12, size: i % 3 === 0 ? 3 : 2,
        color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#00f0ff' : '#b6fbff'), glow: true,
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.slashes.push({
        kind: 'line', x, y, ang: a, len: 16 + Math.random() * 12,
        life: 8, maxLife: 8, color: i % 2 ? '#ffffff' : '#00f0ff', w: 2,
      });
    }
    this.ring(x, y, '#00f0ff', 4, 34, 14);
    this.ring(x, y, '#ffffff', 2, 22, 10);
    this.popup(textX ?? x, textY ?? (y - 26), 'PERFECT PARRY!', '#00f0ff', 48);
  }

  /**
   * Finisher visual unik Signature Combo sesuai warna karakter + popup nama combo:
   *   kaze  : Cross-Slash cyan ganda
   *   volt  : Ledakan petir kuning melingkar
   *   sora  : Pusaran lengkung ganda magenta
   *   titan : Gelombang kejut plasma merah-hijau masif
   */
  signatureFinisher(x, y, dir, charId, color, comboName, textX, textY) {
    if (charId === 'kaze') {
      this.slash(x, y, dir, { r: 52, from: -120, to: 55, w: 8, color: '#00f0ff', life: 16 });
      this.slash(x, y, dir, { r: 44, from: 60, to: -110, w: 6, color: '#b6fbff', life: 15 });
      this.ring(x, y, '#00f0ff', 4, 42, 15);
    } else if (charId === 'volt') {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
        this.slashes.push({ kind: 'line', x, y, ang, len: 20 + Math.random() * 18, life: 11, maxLife: 11, color: i % 2 ? '#ffffff' : '#ffe14a', w: 2 });
      }
      this.ring(x, y, '#ffe14a', 5, 44, 15);
      this.ring(x, y, '#ffae00', 3, 28, 12);
    } else if (charId === 'sora') {
      this.slash(x, y, dir, { r: 46, from: 110, to: -120, w: 7, color: '#ff2bd6', life: 16 });
      this.slash(x, y - 6, dir, { r: 34, from: -140, to: 80, w: 5, color: '#c77dff', life: 14 });
      this.ring(x, y, '#ff2bd6', 4, 46, 16);
    } else {
      // TITAN-X: gelombang kejut merah-hijau plasma
      this.ring(x, y, '#ff3b30', 6, 56, 18);
      this.ring(x, y, '#39ff88', 4, 36, 14);
      this.ring(x, y, '#ffffff', 2, 22, 10);
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.6 + Math.random() * 4.6;
      this.particle({
        x, y, vx: Math.cos(a) * sp + dir * 1.1, vy: Math.sin(a) * sp - 0.8, g: 0.07, drag: 0.96,
        life: 18 + Math.random() * 16, size: i % 3 === 0 ? 3 : 2,
        color: i % 4 === 0 ? '#ffffff' : color, glow: true,
      });
    }
    this.popup(textX ?? x, textY ?? (y - 30), comboName + '!', color, 62);
  }

  /**
   * Efek visual unik Tech Roll per karakter:
   *   kaze  : Quick Roll dengan jejak cyan tajam
   *   volt  : Shoulder Roll dengan percikan listrik kuning
   *   sora  : Acrobat Roll dengan jejak & cahaya magenta
   *   titan : Mechanical Roll dengan debu & bara merah berat
   */
  techRollFx(x, y, dir, charId, start = false) {
    if (charId === 'kaze') {
      const n = start ? 8 : 4;
      for (let i = 0; i < n; i++) {
        this.particle({
          x: x - dir * (2 + Math.random() * 10), y: y - 4 - Math.random() * 14,
          vx: -dir * (0.8 + Math.random() * 1.6), vy: -Math.random() * 0.6,
          drag: 0.94, life: 10 + Math.random() * 8, size: i % 3 === 0 ? 2 : 1,
          color: i % 3 === 0 ? '#b6fbff' : '#00f0ff', glow: true,
        });
      }
      if (start) this.slashes.push({ kind: 'line', x, y: y - 10, ang: dir > 0 ? Math.PI : 0, len: 18, life: 8, maxLife: 8, color: '#00f0ff', w: 2 });
    } else if (charId === 'volt') {
      const n = start ? 8 : 4;
      for (let i = 0; i < n; i++) {
        this.particle({
          x: x + (Math.random() - 0.5) * 12, y: y - 4 - Math.random() * 14,
          vx: -dir * (0.6 + Math.random() * 1.4), vy: -(0.4 + Math.random() * 1.2),
          g: 0.05, drag: 0.94, life: 9 + Math.random() * 7, size: i % 2 ? 2 : 1,
          color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#ffe14a' : '#ffae00'), glow: true,
        });
      }
      if (start) {
        for (let i = 0; i < 4; i++) {
          this.slashes.push({ kind: 'line', x, y: y - 10, ang: Math.random() * Math.PI * 2, len: 10 + Math.random() * 8, life: 7, maxLife: 7, color: '#ffe14a', w: 2 });
        }
      }
    } else if (charId === 'sora') {
      const n = start ? 9 : 4;
      for (let i = 0; i < n; i++) {
        this.particle({
          x: x - dir * (Math.random() * 10), y: y - 6 - Math.random() * 16,
          vx: -dir * (0.6 + Math.random() * 1.3), vy: -(0.3 + Math.random() * 0.9),
          drag: 0.95, life: 12 + Math.random() * 8, size: i % 2 ? 2 : 1,
          color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#ff2bd6' : '#c77dff'), glow: true,
        });
      }
      if (start) this.ring(x, y - 12, '#ff2bd6', 4, 22, 10);
    } else {
      // TITAN-X: Mechanical Roll dengan debu & percikan merah berat
      const n = start ? 10 : 5;
      for (let i = 0; i < n; i++) {
        this.particle({
          x: x + (Math.random() - 0.5) * 14, y: y - 2 - Math.random() * 8,
          vx: -dir * (0.5 + Math.random() * 1.4), vy: -(0.4 + Math.random() * 1.2),
          g: 0.06, drag: 0.93, life: 14 + Math.random() * 10, size: i % 2 ? 3 : 2,
          color: i % 3 === 0 ? '#ff3b30' : (i % 2 ? '#8a2020' : '#6d6d88'), glow: i % 3 === 0,
        });
      }
      if (start) this.ring(x, y - 6, '#ff3b30', 3, 20, 10);
    }
  }

  /**
   * Efek visual khusus Launcher per karakter (mengikuti arah hadap & warna unik):
   *   kaze  : tebasan cyan vertikal ke atas
   *   volt  : percikan listrik kuning menyembur ke atas
   *   sora  : putaran & pusaran cahaya magenta ke atas
   *   titan : hentakan piston merah masif ke atas
   */
  launcherBurst(x, y, facing, vfxType, color, hit = false) {
    const count = hit ? 22 : 11;
    if (vfxType === 'kaze') {
      // Tebasan cyan ke atas + partikel kilau vertikal
      this.slash(x, y, facing, { r: 44, from: 60, to: -100, w: hit ? 8 : 6, color: '#b6fbff', life: 13 });
      for (let i = 0; i < count; i++) {
        this.particle({
          x: x + facing * (Math.random() * 18), y: y + (Math.random() - 0.5) * 16,
          vx: facing * (0.4 + Math.random() * 1.4), vy: -(2.0 + Math.random() * 3.8),
          g: 0.05, drag: 0.96, life: 14 + Math.random() * 12, size: i % 3 === 0 ? 2 : 1,
          color: i % 3 === 0 ? '#ffffff' : '#00f0ff', glow: true,
        });
      }
    } else if (vfxType === 'volt') {
      // Percikan listrik kuning menyambar ke atas
      const bolts = hit ? 9 : 5;
      for (let i = 0; i < bolts; i++) {
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.0 + facing * 0.2;
        this.slashes.push({
          kind: 'line', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14,
          ang, len: 16 + Math.random() * 18, life: 9, maxLife: 9,
          color: i % 2 ? '#ffffff' : '#ffe14a', w: 2,
        });
      }
      for (let i = 0; i < count; i++) {
        this.particle({
          x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 2.4 + facing * 0.6, vy: -(2.2 + Math.random() * 4.2),
          g: 0.06, drag: 0.95, life: 12 + Math.random() * 12, size: i % 2 ? 2 : 1,
          color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#ffe14a' : '#ffae00'), glow: true,
        });
      }
      if (hit) this.ring(x, y - 8, '#ffe14a', 4, 34, 13);
    } else if (vfxType === 'sora') {
      // Putaran magenta ke atas (lengkung ganda berputar)
      this.slash(x, y - 4, facing, { r: 34, from: 110, to: -130, w: 6, color: '#ff2bd6', life: 13 });
      this.slash(x, y - 12, facing, { r: 24, from: 80, to: -150, w: 4, color: '#c77dff', life: 11 });
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        this.particle({
          x: x + Math.cos(a) * 10, y: y + Math.sin(a) * 10,
          vx: Math.cos(a) * 1.4 + facing * 0.8, vy: -(1.8 + Math.random() * 3.4),
          g: 0.04, drag: 0.96, life: 14 + Math.random() * 12, size: i % 3 === 0 ? 2 : 1,
          color: i % 3 === 0 ? '#ffffff' : (i % 2 ? '#ff2bd6' : '#c77dff'), glow: true,
        });
      }
      if (hit) this.ring(x, y - 6, '#ff2bd6', 4, 36, 13);
    } else {
      // TITAN-X: hentakan piston merah masif ke atas + shockwave
      this.ring(x, y, '#ff3b30', 5, hit ? 48 : 30, hit ? 16 : 11);
      if (hit) this.ring(x, y - 10, '#ffffff', 3, 28, 10);
      for (let i = 0; i < count + 6; i++) {
        this.particle({
          x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 12,
          vx: (Math.random() - 0.5) * 2.6 + facing * 0.9, vy: -(2.4 + Math.random() * 4.4),
          g: 0.09, drag: 0.95, life: 16 + Math.random() * 14, size: i % 2 ? 3 : 2,
          color: i % 4 === 0 ? '#ffffff' : (i % 3 === 0 ? '#39ff88' : '#ff3b30'), glow: true,
        });
      }
    }
  }

  /** Teks popup mengambang di atas karakter (mis. GUARD BREAK!, THROW BREAK!). */
  popup(x, y, text, color = '#ffe14a', life = 48) {
    this.texts.push({ x, y, vy: -0.35, text, color, life, maxLife: life });
  }

  /**
   * Garis tebasan (slash arc).
   * @param x,y   pusat lengkung
   * @param facing arah (1 kanan / -1 kiri) — sudut dicerminkan otomatis
   * @param o     { r: radius, from/to: sudut derajat (0 = lurus ke depan, + = ke bawah), w: tebal, color, life }
   */
  slash(x, y, facing, o) {
    this.slashes.push({
      kind: 'arc', x, y, facing, r: o.r, a0: o.from * DEG, a1: o.to * DEG,
      w: o.w || 5, color: o.color, life: o.life || 12, maxLife: o.life || 12,
    });
  }

  ring(x, y, color, r0, r1, life) {
    this.rings.push({ x, y, color, r0, r1, life, maxLife: life });
  }

  /* ---------------- update per frame logika ---------------- */
  update() {
    for (const p of this.particles) {
      p.vx *= p.drag; p.vy = p.vy * p.drag + p.g;
      p.x += p.vx; p.y += p.vy;
      p.life--;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const s of this.slashes) s.life--;
    this.slashes = this.slashes.filter((s) => s.life > 0);
    for (const r of this.rings) r.life--;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const tx of this.texts) { tx.y += tx.vy; tx.vy *= 0.94; tx.life--; }
    this.texts = this.texts.filter((tx) => tx.life > 0);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - 0.045);
    if (this.shakeFrames > 0 && --this.shakeFrames === 0) this.shakeAmp = 0;
  }

  /* ---------------- menggambar ---------------- */
  draw(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; // blending aditif = efek bercahaya

    // Ring gelombang kejut
    for (const r of this.rings) {
      const t = 1 - r.life / r.maxLife;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - t) * (1 - t));
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.fillStyle = r.color;
      const n = Math.max(12, Math.floor(rad * 1.6));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        ctx.fillRect(Math.round(r.x + Math.cos(a) * rad), Math.round(r.y + Math.sin(a) * rad * 0.8), 2, 2);
      }
    }

    // Slash arc & garis
    for (const s of this.slashes) {
      const p = 1 - s.life / s.maxLife; // 0 -> 1
      if (s.kind === 'line') this.drawLine(ctx, s, p);
      else this.drawArc(ctx, s, p);
    }

    // Partikel
    for (const p of this.particles) {
      const k = p.life / p.maxLife;
      const sz = p.size;
      if (p.glow) {
        ctx.globalAlpha = k * 0.25;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, sz + 2, sz + 2);
      }
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), sz, sz);
    }
    ctx.restore();

    // Teks popup (digambar di atas partikel tanpa blending aditif agar tetap tajam)
    for (const tx of this.texts) {
      const fade = Math.min(1, (tx.life / tx.maxLife) * 2.5);
      ctx.save();
      ctx.globalAlpha = fade;
      drawText(ctx, tx.text, Math.max(44, Math.min(436, tx.x)), tx.y, {
        color: tx.life > tx.maxLife - 8 ? '#ffffff' : tx.color,
        scale: 1, align: 'center', shadow: '#000', glow: tx.color,
      });
      ctx.restore();
    }
  }

  drawArc(ctx, s, p) {
    // kepala tebasan menyapu cepat di awal, ekor menyusul -> kesan kecepatan
    const headT = Math.min(1, p / 0.4);
    const tailT = Math.max(0, (p - 0.12) / 0.88);
    const ease = (t) => 1 - (1 - t) * (1 - t);
    const head = s.a0 + (s.a1 - s.a0) * ease(headT);
    const tail = s.a0 + (s.a1 - s.a0) * ease(tailT) * 0.98;
    const span = Math.abs(head - tail);
    if (span < 0.02) return;
    const arcLen = span * s.r;
    const n = Math.max(6, Math.ceil(arcLen / 1.5));
    const fade = 1 - p * p;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i <= n; i++) {
        const t = i / n;                       // 0 = ekor, 1 = kepala
        const ang = tail + (head - tail) * t;
        const taper = Math.pow(t, 0.8);        // makin ke ekor makin tipis
        const th = s.w * taper * (1 - p * 0.5);
        if (th < 0.6) continue;
        const px = s.x + s.facing * Math.cos(ang) * s.r;
        const py = s.y + Math.sin(ang) * s.r * 0.85;
        if (pass === 0) { // glow lebar
          ctx.globalAlpha = 0.16 * fade;
          ctx.fillStyle = s.color;
          const g = Math.round(th * 2 + 4);
          ctx.fillRect(Math.round(px - g / 2), Math.round(py - g / 2), g, g);
        } else if (pass === 1) { // badan warna
          ctx.globalAlpha = 0.9 * fade;
          ctx.fillStyle = s.color;
          const g = Math.max(1, Math.round(th));
          ctx.fillRect(Math.round(px - g / 2), Math.round(py - g / 2), g, g);
        } else if (th > 2.2) { // inti putih
          ctx.globalAlpha = fade;
          ctx.fillStyle = '#ffffff';
          const g = Math.max(1, Math.round(th * 0.4));
          ctx.fillRect(Math.round(px - g / 2), Math.round(py - g / 2), g, g);
        }
      }
    }
  }

  drawLine(ctx, s, p) {
    const len = s.len * (0.4 + p * 0.9);
    const start = len * 0.3 * p;
    ctx.globalAlpha = (1 - p) * 0.95;
    ctx.fillStyle = p < 0.3 ? '#ffffff' : s.color;
    const steps = Math.ceil(len - start);
    for (let i = 0; i < steps; i++) {
      const d = start + i;
      ctx.fillRect(Math.round(s.x + Math.cos(s.ang) * d), Math.round(s.y + Math.sin(s.ang) * d), 1, 1);
    }
  }

  /** Kilatan layar penuh (dipanggil setelah semua digambar). */
  drawFlash(ctx, w, h) {
    if (this.flashAlpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, this.flashAlpha);
    ctx.fillStyle = this.flashColor;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

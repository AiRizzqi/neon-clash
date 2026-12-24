/* =====================================================================
 * NEON CLASH — src/engine/audio.js
 * ---------------------------------------------------------------------
 * Audio retro 100% dihasilkan oleh Web Audio API (tanpa file mp3/wav):
 *   - SFX   : osilator (square/saw/triangle) + noise berfilter
 *   - Musik : sequencer chiptune sederhana (bass + arpeggio + drum)
 *
 * Browser memblokir audio sebelum ada interaksi pengguna, jadi
 * AudioContext dibuat/di-resume lewat unlock() pada klik/tekan pertama.
 * ===================================================================== */

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.noiseBuf = null;
    this.muted = false;
    try { this.muted = localStorage.getItem('neonclash_muted') === '1'; } catch (e) { /* abaikan */ }
    this.onMuteChange = null;

    // status musik
    this.musicTimer = null;
    this.musicPlaying = false;
    this.theme = { bpm: 128, root: 0 };
    this.step = 0;
    this.nextTime = 0;
  }

  /** Membuat / melanjutkan AudioContext (harus dari gestur pengguna). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.9;
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.28; // musik dibuat pelan agar tidak mengganggu
      this.musicGain.connect(this.master);

      // buffer noise putih 1 detik untuk efek desis/ledakan
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('neonclash_muted', m ? '1' : '0'); } catch (e) { /* abaikan */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
    if (this.onMuteChange) this.onMuteChange(m);
  }

  toggleMute() { this.setMuted(!this.muted); return this.muted; }

  /* ------------------ primitif suara ------------------ */

  /** Nada dengan envelope; frekuensi bisa meluncur dari freq -> freq2. */
  tone({ freq = 440, freq2 = null, type = 'square', dur = 0.1, vol = 0.2, delay = 0, bus = null }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freq2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq2), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(bus || this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Noise berfilter (untuk ayunan, pukulan, ledakan). */
  noise({ dur = 0.1, vol = 0.2, delay = 0, type = 'bandpass', f1 = 1000, f2 = null, q = 1, bus = null }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(f1, t0);
    if (f2) filt.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(bus || this.sfxGain);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  /* ------------------ daftar SFX ------------------ */
  play(name) {
    if (!this.ctx || this.muted) return;
    const fn = this.sfx[name];
    if (fn) fn.call(this);
  }

  get sfx() {
    return {
      select: () => { this.tone({ freq: 880, freq2: 1320, dur: 0.05, vol: 0.12 }); },
      confirm: () => {
        [523, 659, 784].forEach((f, i) => this.tone({ freq: f, dur: 0.07, vol: 0.14, delay: i * 0.06 }));
      },
      back: () => { this.tone({ freq: 440, freq2: 280, dur: 0.08, vol: 0.12 }); },
      deny: () => { this.tone({ freq: 140, freq2: 100, dur: 0.07, vol: 0.12 }); },
      swingLight: () => { this.noise({ dur: 0.09, vol: 0.18, f1: 1800, f2: 4200, q: 1.5 }); },
      // Ayunan sedang untuk tendangan universal
      swingMid: () => {
        this.noise({ dur: 0.14, vol: 0.23, f1: 1100, f2: 3400, q: 1.2 });
        this.tone({ freq: 290, freq2: 120, type: 'triangle', dur: 0.11, vol: 0.08 });
      },
      swingHeavy: () => {
        this.noise({ dur: 0.2, vol: 0.28, f1: 700, f2: 3000, q: 1 });
        this.tone({ freq: 220, freq2: 70, type: 'sawtooth', dur: 0.18, vol: 0.1 });
      },
      // Suara charge Unblockable yang berbeda untuk setiap karakter
      unblockCharge: () => {
        this.tone({ freq: 140, freq2: 680, type: 'sawtooth', dur: 0.42, vol: 0.14 });
        this.noise({ dur: 0.35, vol: 0.12, type: 'bandpass', f1: 400, f2: 2400, q: 2 });
      },
      // Kaze: desingan energi cyan cepat & tajam
      unblockChargeKaze: () => {
        this.tone({ freq: 520, freq2: 1680, type: 'triangle', dur: 0.24, vol: 0.16 });
        this.noise({ dur: 0.22, vol: 0.14, type: 'highpass', f1: 2200, f2: 5200 });
      },
      // Volt: percikan listrik kuning yang meninggi
      unblockChargeVolt: () => {
        this.tone({ freq: 220, freq2: 980, type: 'square', dur: 0.36, vol: 0.12 });
        [620, 880, 1240].forEach((f, i) => this.tone({ freq: f, dur: 0.05, vol: 0.09, delay: i * 0.08 }));
        this.noise({ dur: 0.34, vol: 0.14, type: 'bandpass', f1: 1600, f2: 4200, q: 3 });
      },
      // Sora: dengung resonansi magenta meluncur
      unblockChargeSora: () => {
        this.tone({ freq: 340, freq2: 1180, type: 'sine', dur: 0.32, vol: 0.16 });
        this.tone({ freq: 680, freq2: 1520, type: 'triangle', dur: 0.28, vol: 0.09, delay: 0.04 });
      },
      // Titan-X: deru hidrolik berat + alarm peringatan inti merah
      unblockChargeTitan: () => {
        this.tone({ freq: 75, freq2: 260, type: 'sawtooth', dur: 0.58, vol: 0.2 });
        this.tone({ freq: 440, freq2: 330, type: 'square', dur: 0.12, vol: 0.1, delay: 0.12 });
        this.tone({ freq: 520, freq2: 390, type: 'square', dur: 0.12, vol: 0.11, delay: 0.32 });
        this.noise({ dur: 0.52, vol: 0.18, type: 'lowpass', f1: 1200, f2: 350 });
      },
      // Phantom Feint (Kaze)
      feint: () => {
        this.noise({ dur: 0.1, vol: 0.18, type: 'highpass', f1: 2600 });
        this.tone({ freq: 760, freq2: 380, type: 'triangle', dur: 0.09, vol: 0.11 });
      },
      // Super Armor Titan-X menahan pukulan ringan (suara benturan baja)
      armorHit: () => {
        this.tone({ freq: 320, freq2: 180, type: 'square', dur: 0.09, vol: 0.18 });
        this.tone({ freq: 980, freq2: 640, type: 'triangle', dur: 0.07, vol: 0.14 });
        this.noise({ dur: 0.07, vol: 0.22, type: 'bandpass', f1: 1800, q: 2.5 });
      },
      // Grab menangkap target
      grabCatch: () => {
        this.tone({ freq: 190, freq2: 310, type: 'square', dur: 0.07, vol: 0.16 });
        this.noise({ dur: 0.06, vol: 0.16, type: 'lowpass', f1: 900 });
      },
      // Throw Break berhasil (tolakan tajam)
      throwBreak: () => {
        this.tone({ freq: 780, freq2: 1420, type: 'square', dur: 0.12, vol: 0.18 });
        this.tone({ freq: 520, freq2: 1040, type: 'triangle', dur: 0.14, vol: 0.14, delay: 0.02 });
        this.noise({ dur: 0.1, vol: 0.24, type: 'highpass', f1: 2800 });
      },
      // Bantingan biasa (THROW_IMPACT)
      throwSlam: () => {
        this.noise({ dur: 0.22, vol: 0.45, type: 'lowpass', f1: 2200, f2: 180 });
        this.tone({ freq: 140, freq2: 38, type: 'sawtooth', dur: 0.24, vol: 0.3 });
      },
      // Bantingan masif Titan-X (Seismic Crusher)
      throwSlamTitan: () => {
        this.noise({ dur: 0.42, vol: 0.6, type: 'lowpass', f1: 3200, f2: 110 });
        this.tone({ freq: 110, freq2: 28, type: 'sawtooth', dur: 0.42, vol: 0.38 });
        this.tone({ freq: 65, freq2: 26, type: 'sine', dur: 0.45, vol: 0.45 });
        this.tone({ freq: 420, freq2: 120, type: 'square', dur: 0.16, vol: 0.16, delay: 0.03 });
      },
      // Suara pecahnya tangkisan (Guard Break): dentuman berat + pecahan kaca/perisai tajam
      guardBreak: () => {
        this.noise({ dur: 0.28, vol: 0.52, type: 'highpass', f1: 2200, f2: 600 });
        this.noise({ dur: 0.32, vol: 0.45, type: 'lowpass', f1: 1800, f2: 140 });
        [1480, 1120, 740, 420].forEach((f, i) => {
          this.tone({ freq: f, freq2: f * 0.45, type: 'square', dur: 0.09, vol: 0.16, delay: i * 0.03 });
        });
        this.tone({ freq: 110, freq2: 32, type: 'sawtooth', dur: 0.35, vol: 0.32 });
      },
      hitLight: () => {
        this.noise({ dur: 0.07, vol: 0.3, type: 'highpass', f1: 1500 });
        this.tone({ freq: 260, freq2: 110, dur: 0.08, vol: 0.2 });
      },
      hitHeavy: () => {
        this.noise({ dur: 0.18, vol: 0.5, type: 'lowpass', f1: 3000, f2: 200 });
        this.tone({ freq: 160, freq2: 40, dur: 0.22, vol: 0.32 });
        this.tone({ freq: 70, freq2: 35, type: 'sine', dur: 0.25, vol: 0.4 });
      },
      block: () => {
        this.tone({ freq: 900, freq2: 700, dur: 0.06, vol: 0.14 });
        this.tone({ freq: 1350, dur: 0.05, vol: 0.08, delay: 0.01 });
        this.noise({ dur: 0.05, vol: 0.18, type: 'highpass', f1: 3000 });
      },
      dash: () => { this.noise({ dur: 0.14, vol: 0.22, f1: 500, f2: 2800, q: 2 }); },
      jump: () => { this.tone({ freq: 280, freq2: 620, dur: 0.09, vol: 0.1 }); },
      land: () => { this.noise({ dur: 0.05, vol: 0.12, type: 'lowpass', f1: 800 }); },
      special: () => { // pengisian jurus spesial: sapuan naik
        this.tone({ freq: 200, freq2: 1400, type: 'sawtooth', dur: 0.35, vol: 0.12 });
        this.tone({ freq: 400, freq2: 2000, type: 'square', dur: 0.3, vol: 0.06, delay: 0.05 });
      },
      wave: () => { this.tone({ freq: 900, freq2: 260, type: 'sawtooth', dur: 0.28, vol: 0.14 }); },
      beam: () => {
        this.tone({ freq: 110, freq2: 90, type: 'sawtooth', dur: 0.7, vol: 0.2 });
        this.tone({ freq: 440, freq2: 330, type: 'square', dur: 0.6, vol: 0.07 });
        this.noise({ dur: 0.7, vol: 0.2, f1: 2500, f2: 600, q: 0.8 });
      },
      ko: () => {
        this.noise({ dur: 0.7, vol: 0.55, type: 'lowpass', f1: 5000, f2: 120 });
        this.tone({ freq: 500, freq2: 40, type: 'sawtooth', dur: 0.9, vol: 0.28 });
        this.tone({ freq: 60, freq2: 30, type: 'sine', dur: 0.8, vol: 0.5 });
      },
      round: () => {
        this.tone({ freq: 392, dur: 0.12, vol: 0.14 });
        this.tone({ freq: 392, dur: 0.12, vol: 0.14, delay: 0.16 });
      },
      fight: () => {
        this.tone({ freq: 523, freq2: 1046, dur: 0.18, vol: 0.18 });
        this.tone({ freq: 784, dur: 0.22, vol: 0.14, delay: 0.1 });
      },
      win: () => {
        [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.14, vol: 0.14, delay: i * 0.11 }));
      },
      lose: () => {
        [392, 330, 262, 196].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.2, vol: 0.2, delay: i * 0.16 }));
      },
    };
  }

  /* ------------------ musik chiptune ------------------ */

  /** Memulai musik. theme = { bpm, root } (root = geser nada dalam semiton). */
  startMusic(theme) {
    if (!this.ctx) return;
    this.stopMusic();
    this.theme = theme || this.theme;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.musicPlaying = true;
    // Penjadwal "lookahead": setiap 25 ms menjadwalkan nada untuk ~120 ms ke depan
    this.musicTimer = setInterval(() => this.scheduler(), 25);
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  scheduler() {
    if (!this.ctx || !this.musicPlaying) return;
    const stepDur = 60 / this.theme.bpm / 4; // durasi 1/16 nada
    while (this.nextTime < this.ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  /** Satu langkah 1/16. Pola 4 birama: Am - F - G - E (minor gelap). */
  playStep(step, t) {
    const s = step % 64;
    const bar = Math.floor(s / 16);
    const i = s % 16;
    const base = 45 + this.theme.root; // A2
    const chords = [
      { r: 0, third: 3 },   // Am
      { r: -4, third: 4 },  // F
      { r: -2, third: 4 },  // G
      { r: -5, third: 4 },  // E (dominan, memberi ketegangan)
    ];
    const ch = chords[bar];
    const dur = 60 / this.theme.bpm / 4;

    // Bass (square) — nada 8-an dengan loncatan oktaf
    if (i % 2 === 0) {
      const oct = (i === 6 || i === 14) ? 12 : 0;
      this.musicNote(midiToFreq(base + ch.r + oct), dur * 1.7, 0.16, 'square', t);
    }
    // Arpeggio (pulse/triangle) — 16-an naik turun
    const tones = [0, ch.third, 7, 12, 7, ch.third];
    const arp = tones[i % tones.length];
    this.musicNote(midiToFreq(base + 24 + ch.r + arp), dur * 0.9, 0.06, 'triangle', t);
    // Melodi tipis di akhir birama (sinkopasi)
    if (i === 10 || i === 13) this.musicNote(midiToFreq(base + 36 + ch.r + (i === 10 ? 7 : 3)), dur * 1.5, 0.05, 'square', t);

    // Drum: kick, snare, hi-hat
    if (i === 0 || i === 8 || i === 10) this.kick(t);
    if (i === 4 || i === 12) this.snare(t);
    if (i % 2 === 0) this.hat(t, i % 4 === 2 ? 0.05 : 0.03);
  }

  musicNote(freq, dur, vol, type, t) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  kick(t) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  snare(t) { this.musicNoise(t, 0.12, 0.16, 'highpass', 1800); }
  hat(t, v) { this.musicNoise(t, 0.04, v, 'highpass', 7000); }

  musicNoise(t, dur, vol, type, freq) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.musicGain);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

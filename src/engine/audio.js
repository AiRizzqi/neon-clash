/* =====================================================================
 * NEON CLASH — src/engine/audio.js
 * ---------------------------------------------------------------------
 * Audio retro/synthwave 100% dihasilkan oleh Web Audio API (tanpa mp3/wav):
 *   - SFX   : osilator (square/saw/triangle/sine) + noise berfilter
 *   - Musik : sequencer multi-layer dengan 2 aransemen penuh yang berbeda:
 *       1) 'lobby'  : Neon Horizon — synthwave stylish, pad hangat, bass
 *                     groovy, pluck kaca, & melodi santai untuk menu utama.
 *       2) 'battle' : Overdrive Clash — musik pertarungan agresif & tegang
 *                     (8 birama A/B, bass gallop, power stab, lead tajam,
 *                     drum fill, + eskalasi klimaks saat HP kritis/Final Round).
 *
 * Browser memblokir audio sebelum ada interaksi pengguna, jadi
 * AudioContext dibuat/di-resume lewat unlock() pada klik/tekan pertama,
 * lalu otomatis memutar musik lobby yang sudah antre dengan fade-in halus.
 * ===================================================================== */

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

const BASE_MUSIC_VOL = 0.34;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.noiseBuf = null;
    this.muted = false;
    try { this.muted = localStorage.getItem('neonclash_muted') === '1'; } catch (e) { /* abaikan */ }
    this.onMuteChange = null;

    // status musik
    this.musicTimer = null;
    this.musicPlaying = false;
    this.musicMode = null;          // 'lobby' | 'battle' | null
    this.pendingTrack = null;       // antrean musik sebelum AudioContext di-unlock
    this.theme = { bpm: 128, root: 0 };
    this.step = 0;
    this.nextTime = 0;
    this.musicDucked = false;       // diredupkan halus saat pause
    this.battleTension = false;     // mode klimaks (HP kritis / Final Round)
    this.tabHidden = false;
  }

  /** Membuat / melanjutkan AudioContext (harus dari gestur pengguna). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      // Kompresor ringan agar lapisan synth + SFX berat tidak pernah pecah/clipping
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.12;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.82;
      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.92;
      this.sfxGain.connect(this.compressor);

      // Bus musik dengan lowpass filter (bisa diredam halus saat Pause)
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 14000;
      this.musicFilter.Q.value = 0.7;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = BASE_MUSIC_VOL;
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.compressor);

      // Buffer noise putih 1 detik untuk drum, ayunan, & ledakan
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }

    if (this.ctx.state === 'suspended' && !this.tabHidden) {
      this.ctx.resume().catch(() => {});
    }

    // Jika ada musik yang sudah dijadwalkan (mis. lobby saat halaman baru dibuka), langsung mulai
    if (this.pendingTrack && !this.musicPlaying) {
      const { mode, theme } = this.pendingTrack;
      this.pendingTrack = null;
      this.playMusic(mode, theme);
    }
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('neonclash_muted', m ? '1' : '0'); } catch (e) { /* abaikan */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.82, this.ctx.currentTime, 0.02);
    if (this.onMuteChange) this.onMuteChange(m);
  }

  toggleMute() { this.setMuted(!this.muted); return this.muted; }

  /** Meredam & melembutkan musik saat game dijeda (pause). */
  setMusicDuck(ducked) {
    this.musicDucked = !!ducked;
    if (!this.ctx || !this.musicGain || !this.musicFilter) return;
    const now = this.ctx.currentTime;
    const targetVol = this.musicDucked ? BASE_MUSIC_VOL * 0.32 : BASE_MUSIC_VOL;
    const targetFreq = this.musicDucked ? 950 : 14000;
    this.musicGain.gain.setTargetAtTime(targetVol, now, 0.08);
    this.musicFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
  }

  /** Mengaktifkan intensitas klimaks musik pertarungan (Final Round / HP kritis). */
  setBattleTension(active) {
    this.battleTension = !!active;
  }

  /** Menjeda / melanjutkan audio otomatis saat tab browser disembunyikan. */
  setSuspended(hidden) {
    this.tabHidden = !!hidden;
    if (!this.ctx) return;
    if (hidden) {
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
        if (this.musicPlaying) this.nextTime = this.ctx.currentTime + 0.08;
      }
    }
  }

  /* ------------------ primitif suara SFX ------------------ */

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
      // Denting kristal tajam saat Perfect Parry berhasil
      perfectParry: () => {
        this.tone({ freq: 1480, freq2: 2220, type: 'triangle', dur: 0.14, vol: 0.2 });
        this.tone({ freq: 2093, dur: 0.12, type: 'sine', vol: 0.14, delay: 0.025 });
        this.noise({ dur: 0.06, vol: 0.16, type: 'highpass', f1: 4200 });
      },
      // Benturan ekstra berat saat Counter Hit
      counterHit: () => {
        this.noise({ dur: 0.2, vol: 0.55, type: 'lowpass', f1: 3600, f2: 240 });
        this.tone({ freq: 240, freq2: 52, type: 'sawtooth', dur: 0.22, vol: 0.28 });
        this.tone({ freq: 880, freq2: 440, type: 'square', dur: 0.1, vol: 0.14 });
        this.tone({ freq: 72, freq2: 34, type: 'sine', dur: 0.26, vol: 0.42 });
      },
      // Efek suara aktivasi Character Mode unik tiap karakter (NEON CLASH 2.0)
      modeKaze: () => {
        this.tone({ freq: 880, freq2: 1760, type: 'triangle', dur: 0.22, vol: 0.16 });
        this.tone({ freq: 1320, freq2: 2640, type: 'sine', dur: 0.18, vol: 0.12, delay: 0.05 });
        this.noise({ dur: 0.18, vol: 0.18, type: 'highpass', f1: 3200 });
      },
      modeVolt: () => {
        [330, 523, 784, 1175].forEach((f, i) => this.tone({ freq: f, type: 'square', dur: 0.09, vol: 0.12, delay: i * 0.045 }));
        this.noise({ dur: 0.26, vol: 0.18, type: 'bandpass', f1: 1800, f2: 4600, q: 2.5 });
      },
      modeSora: () => {
        [523, 659, 987, 1318].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.12, vol: 0.14, delay: i * 0.04 }));
        this.noise({ dur: 0.2, vol: 0.14, type: 'bandpass', f1: 2200, f2: 5200, q: 1.8 });
      },
      modeTitan: () => {
        this.tone({ freq: 65, freq2: 190, type: 'sawtooth', dur: 0.36, vol: 0.24 });
        this.tone({ freq: 130, freq2: 260, type: 'square', dur: 0.28, vol: 0.14, delay: 0.06 });
        this.noise({ dur: 0.3, vol: 0.24, type: 'lowpass', f1: 1400, f2: 320 });
      },
      perfectDodge: () => {
        this.tone({ freq: 980, freq2: 1680, type: 'sine', dur: 0.11, vol: 0.15 });
        this.noise({ dur: 0.08, vol: 0.14, type: 'highpass', f1: 3400 });
      },
      reversal: () => {
        this.tone({ freq: 660, freq2: 1320, type: 'square', dur: 0.1, vol: 0.16 });
        this.tone({ freq: 1046, dur: 0.09, type: 'triangle', vol: 0.14, delay: 0.03 });
      },
      // Efek suara Cinematic Finisher unik tiap karakter
      finisherKaze: () => {
        this.tone({ freq: 440, freq2: 2200, type: 'triangle', dur: 0.55, vol: 0.18 });
        this.tone({ freq: 880, freq2: 440, type: 'sawtooth', dur: 0.45, vol: 0.1, delay: 0.2 });
        this.noise({ dur: 0.35, vol: 0.2, type: 'highpass', f1: 2800 });
      },
      finisherVolt: () => {
        this.tone({ freq: 140, freq2: 960, type: 'sawtooth', dur: 0.55, vol: 0.2 });
        [440, 660, 880, 1320, 1760].forEach((f, i) => this.tone({ freq: f, type: 'square', dur: 0.08, vol: 0.11, delay: i * 0.07 }));
        this.noise({ dur: 0.5, vol: 0.24, type: 'bandpass', f1: 1200, f2: 4800, q: 2 });
      },
      finisherSora: () => {
        [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.14, vol: 0.14, delay: i * 0.06 }));
        this.tone({ freq: 260, freq2: 1480, type: 'sine', dur: 0.55, vol: 0.14 });
      },
      finisherTitan: () => {
        this.tone({ freq: 55, freq2: 240, type: 'sawtooth', dur: 0.68, vol: 0.28 });
        this.tone({ freq: 110, freq2: 55, type: 'sine', dur: 0.72, vol: 0.34, delay: 0.1 });
        this.noise({ dur: 0.6, vol: 0.28, type: 'lowpass', f1: 1800, f2: 200 });
      },
      // SFX NEON CLASH 4.0: Clash, Wall Splat/Bounce, Burst Escape, Push Block, Boss Warning, Trial Clear
      clash: () => {
        this.tone({ freq: 1320, freq2: 2640, type: 'square', dur: 0.14, vol: 0.2 });
        this.tone({ freq: 980, freq2: 1960, type: 'triangle', dur: 0.16, vol: 0.18, delay: 0.02 });
        this.noise({ dur: 0.14, vol: 0.28, type: 'highpass', f1: 3000 });
      },
      wallImpact: () => {
        this.noise({ dur: 0.2, vol: 0.42, type: 'lowpass', f1: 1900, f2: 160 });
        this.tone({ freq: 130, freq2: 42, type: 'sawtooth', dur: 0.22, vol: 0.28 });
      },
      burst: () => {
        this.tone({ freq: 220, freq2: 1560, type: 'sawtooth', dur: 0.28, vol: 0.2 });
        this.tone({ freq: 110, freq2: 55, type: 'sine', dur: 0.32, vol: 0.34 });
        this.noise({ dur: 0.26, vol: 0.36, type: 'bandpass', f1: 1600, f2: 4200, q: 1.5 });
      },
      pushBlock: () => {
        this.tone({ freq: 720, freq2: 1380, type: 'triangle', dur: 0.12, vol: 0.18 });
        this.noise({ dur: 0.1, vol: 0.22, type: 'bandpass', f1: 2400, f2: 4200, q: 2 });
      },
      bossWarn: () => {
        this.tone({ freq: 520, freq2: 390, type: 'square', dur: 0.12, vol: 0.18 });
        this.tone({ freq: 520, freq2: 390, type: 'square', dur: 0.12, vol: 0.18, delay: 0.14 });
      },
      bossPhase: () => {
        this.tone({ freq: 82, freq2: 260, type: 'sawtooth', dur: 0.45, vol: 0.28 });
        this.tone({ freq: 164, freq2: 440, type: 'square', dur: 0.35, vol: 0.16, delay: 0.08 });
        this.noise({ dur: 0.4, vol: 0.34, type: 'lowpass', f1: 2400, f2: 260 });
      },
      trialClear: () => {
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.14, vol: 0.16, delay: i * 0.07 }));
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

  /* ===================================================================
   * SISTEM MUSIK (LOBBY vs PERTARUNGAN)
   * =================================================================== */

  /**
   * Memutar musik sesuai mode:
   *   - 'lobby'  : tema synthwave atmosferik untuk menu utama / pilih karakter / arena / hasil.
   *                Tidak mereset lagu jika sudah sedang memutar 'lobby'.
   *   - 'battle' : tema pertarungan agresif & menegangkan dengan BPM/nada dasar arena.
   */
  playMusic(mode, theme = null) {
    const resolvedTheme = mode === 'lobby'
      ? { bpm: 104, root: 0 }
      : { bpm: (theme?.bpm || 132) + 10, root: theme?.root || 0 };

    // Jika AudioContext belum dibuka (menunggu klik/tekan pertama), simpan sebagai antrean
    if (!this.ctx) {
      this.pendingTrack = { mode, theme };
      return;
    }

    // Jika sudah memutar mode lobby yang sama, lanjutkan mulus tanpa mengulang dari awal
    if (this.musicPlaying && this.musicMode === mode && mode === 'lobby') return;

    this.stopMusic();
    this.musicMode = mode;
    this.theme = resolvedTheme;
    this.step = 0;
    this.battleTension = false;
    this.musicDucked = false;

    const now = this.ctx.currentTime;
    // Fade-in halus agar pergantian lagu terasa rapi dan sinematik
    this.musicFilter.frequency.cancelScheduledValues(now);
    this.musicFilter.frequency.setValueAtTime(14000, now);
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0.001, now);
    this.musicGain.gain.linearRampToValueAtTime(BASE_MUSIC_VOL, now + (mode === 'lobby' ? 0.45 : 0.18));

    this.nextTime = now + 0.08;
    this.musicPlaying = true;
    // Penjadwal lookahead 25 ms -> menjadwalkan 140 ms ke depan agar ritme presisi
    this.musicTimer = setInterval(() => this.scheduler(), 25);
  }

  /** Alias kompatibilitas untuk memutar musik pertarungan. */
  startMusic(theme) {
    this.playMusic('battle', theme);
  }

  stopMusic() {
    this.musicPlaying = false;
    this.musicMode = null;
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  currentBpm() {
    const base = this.theme.bpm || 128;
    return (this.musicMode === 'battle' && this.battleTension) ? base + 8 : base;
  }

  scheduler() {
    if (!this.ctx || !this.musicPlaying || this.tabHidden) return;
    if (this.ctx.state === 'suspended') return;
    const stepDur = 60 / this.currentBpm() / 4; // durasi 1/16 nada
    while (this.nextTime < this.ctx.currentTime + 0.14) {
      if (this.musicMode === 'lobby') {
        this.playLobbyStep(this.step, this.nextTime, stepDur);
      } else {
        this.playBattleStep(this.step, this.nextTime, stepDur);
      }
      this.nextTime += stepDur;
      this.step++;
    }
  }

  /* -------------------------------------------------------------------
   * 1. ARANSEMEN LOBBY / MENU UTAMA — "NEON HORIZON" (104 BPM, 8 birama)
   *    Nuansa: cyberpunk arcade modern, hangat, stylish, enak didengar lama
   * ------------------------------------------------------------------- */
  playLobbyStep(step, t, dur) {
    const s = step % 128;              // siklus 8 birama (128 langkah 1/16)
    const bar = Math.floor(s / 16);    // 0..7
    const i = s % 16;                  // 0..15 dalam birama

    // Progresi akor 8 birama: Am9 - Fmaj7 - Dm9 - Em7 | Am9 - Fmaj7 - G6 - E7sus4->E7
    const chords = [
      { root: 45, pad: [57, 60, 64, 67, 71], arp: [0, 3, 7, 10, 14, 12, 10, 7] }, // Am9
      { root: 41, pad: [53, 57, 60, 64, 67], arp: [0, 4, 7, 11, 14, 11, 7, 4] },  // Fmaj7
      { root: 38, pad: [50, 53, 57, 60, 64], arp: [0, 3, 7, 10, 14, 12, 10, 7] }, // Dm9
      { root: 40, pad: [52, 55, 59, 62, 67], arp: [0, 3, 7, 10, 12, 10, 7, 3] },  // Em7
      { root: 45, pad: [57, 60, 64, 67, 71], arp: [0, 3, 7, 10, 14, 12, 10, 7] }, // Am9
      { root: 41, pad: [53, 57, 60, 64, 69], arp: [0, 4, 7, 11, 16, 12, 11, 7] }, // Fmaj7
      { root: 43, pad: [55, 59, 62, 64, 67], arp: [0, 4, 7, 9, 12, 9, 7, 4] },    // G6
      { root: 40, pad: [52, 56, 59, 62, 64], arp: [0, 4, 7, 10, 12, 10, 7, 4] },  // E7 (mengantar kembali ke Am9)
    ];
    const ch = chords[bar];

    // 1) Synth Pad hangat (masuk di awal setiap birama)
    if (i === 0) {
      this.synthPad(ch.pad, dur * 15.6, 0.052, t, 1050);
    }

    // 2) Bass synthwave groovy (pola sinkopasi halus dengan loncatan oktaf)
    if (i === 0 || i === 3 || i === 6 || i === 8 || i === 11 || i === 14) {
      const oct = (i === 6 || i === 14) ? 12 : 0;
      const bLen = (i === 0 || i === 8) ? dur * 2.4 : dur * 1.6;
      this.synthBass(midiToFreq(ch.root + oct), bLen, 0.16, t, 520, 130, 'sawtooth');
    }

    // 3) Pluck arpeggio neon berkilau (tiap ketukan 8-an + gema lembut)
    if (i % 2 === 0) {
      const idx = Math.floor(i / 2);
      const arpNote = ch.root + 24 + ch.arp[idx % ch.arp.length];
      this.synthPluck(midiToFreq(arpNote), dur * 1.9, 0.055, t, 1.0);
      // Gema halus (dotted-8th delay tiruan)
      this.synthPluck(midiToFreq(arpNote), dur * 1.5, 0.02, t + dur * 3, 0.7);
    }

    // 4) Melodi utama lobby (frasa call-and-response yang catchy & tidak bising)
    const lobbyMelody = [
      // Bar 0 (Am9)
      { 0: 76, 3: 79, 6: 81, 10: 79, 12: 76 },
      // Bar 1 (Fmaj7)
      { 0: 72, 4: 76, 8: 74, 12: 72 },
      // Bar 2 (Dm9)
      { 0: 74, 3: 76, 6: 77, 10: 76, 14: 74 },
      // Bar 3 (Em7) — jeda bernapas
      { 0: 71, 6: 74, 12: 76 },
      // Bar 4 (Am9) — naik lebih cerah
      { 0: 81, 3: 83, 6: 84, 10: 83, 12: 81 },
      // Bar 5 (Fmaj7)
      { 0: 79, 4: 81, 8: 76, 12: 79 },
      // Bar 6 (G6)
      { 0: 79, 3: 81, 6: 83, 10: 81, 14: 79 },
      // Bar 7 (E7) — resolusi halus kembali ke awal
      { 0: 76, 4: 79, 8: 76, 12: 75 },
    ];
    const melNote = lobbyMelody[bar][i];
    if (melNote !== undefined) {
      this.synthLead(midiToFreq(melNote), dur * 3.1, 0.075, t, 'chill');
    }

    // 5) Drum elektronik santai & rapi
    if (i === 0 || i === 6 || i === 8 || (bar % 2 === 1 && i === 14)) {
      this.kick(t, false);
    }
    if (i === 4 || i === 12) {
      this.snare(t, false);
    }
    if (i % 2 === 0) {
      this.hat(t, i === 14 ? 0.048 : (i % 4 === 2 ? 0.036 : 0.02), i === 14);
    } else if (i === 7 || i === 15) {
      this.hat(t, 0.014, false);
    }
    // Crash lembut di awal siklus 4 birama
    if (i === 0 && (bar === 0 || bar === 4)) {
      this.crash(t, 0.05);
    }
  }

  /* -------------------------------------------------------------------
   * 2. ARANSEMEN PERTARUNGAN — "OVERDRIVE CLASH" (130-168 BPM, 8 birama)
   *    Nuansa: intens, gelap, agresif, penuh ketegangan duel fighting game
   * ------------------------------------------------------------------- */
  playBattleStep(step, t, dur) {
    const s = step % 128;              // siklus 8 birama (Bagian A: 0..3, Klimaks B: 4..7)
    const bar = Math.floor(s / 16);    // 0..7
    const i = s % 16;                  // 0..15
    const base = 45 + (this.theme.root || 0); // A2 digeser sesuai karakter arena
    const tense = this.battleTension;

    // Progresi minor/Phrygian yang penuh ketegangan:
    // Bagian A (0..3): Am - F - G - E7
    // Bagian B (4..7): F - G - Am - Bb/E7 (tegangan Phrygian klimaks)
    const chords = [
      { r: 0, third: 3, fifth: 7 },    // Bar 0: Am
      { r: -4, third: 4, fifth: 7 },   // Bar 1: F
      { r: -2, third: 4, fifth: 7 },   // Bar 2: G
      { r: -5, third: 4, fifth: 7 },   // Bar 3: E (dominan tegang)
      { r: -4, third: 4, fifth: 7 },   // Bar 4: F (angkat dramatis)
      { r: -2, third: 4, fifth: 7 },   // Bar 5: G
      { r: 0, third: 3, fifth: 7 },    // Bar 6: Am (puncak heroik)
      { r: i < 8 ? 1 : -5, third: 4, fifth: 7 }, // Bar 7: Bb -> E7 (tegangan bos!)
    ];
    const ch = chords[bar];
    const rootMidi = base + ch.r;

    // 1) Bass gallop agresif 16-an (menggerakkan tempo pertarungan)
    const bassHit = (i % 2 === 0) || i === 3 || i === 11 || i === 15;
    if (bassHit) {
      let offset = 0;
      if (i === 6 || i === 14) offset = 12;          // loncatan oktaf tajam
      else if (i === 15) offset = 10;                // passing tone flat-7
      else if (i === 11) offset = 7;                 // fifth drive
      this.synthBass(
        midiToFreq(rootMidi + offset),
        dur * (i % 2 === 0 ? 1.25 : 0.85),
        tense ? 0.21 : 0.18,
        t,
        tense ? 1650 : 1250,
        240,
        'sawtooth'
      );
    }

    // 2) Power Chord Synth Brass Stabs (aksen hentakan pertarungan)
    const stabSteps = bar < 4 ? (i === 0 || i === 6 || i === 10) : (i === 0 || i === 3 || i === 8 || i === 12);
    if (stabSteps) {
      const stabNotes = [rootMidi + 12, rootMidi + 12 + ch.fifth, rootMidi + 24];
      this.powerStab(stabNotes, dur * (i === 0 ? 2.4 : 1.5), bar >= 4 ? 0.085 : 0.07, t);
    }

    // 3) Arpeggio cepat 16-an yang membangun rasa terdesak
    const arpPattern = [0, ch.third, ch.fifth, 12, ch.fifth, ch.third, 12, ch.fifth];
    const arpSemi = arpPattern[i % arpPattern.length];
    this.musicNote(
      midiToFreq(rootMidi + 24 + arpSemi),
      dur * 0.82,
      (bar >= 4 || tense) ? 0.058 : 0.044,
      'square',
      t
    );

    // 4) Melodi Lead Pertarungan (Bagian A: riff tajam; Bagian B: klimaks dramatis)
    const battleRiff = [
      // Bar 0 (Am) — riff staccato cepat
      { 0: 12, 2: 12, 3: 15, 6: 14, 8: 12, 10: 10, 12: 12, 14: 15 },
      // Bar 1 (F)
      { 0: 14, 3: 12, 6: 10, 8: 8, 10: 10, 12: 12, 14: 10 },
      // Bar 2 (G)
      { 0: 10, 2: 10, 3: 12, 6: 14, 8: 15, 10: 14, 12: 12, 14: 10 },
      // Bar 3 (E7) — aksen Phrygian menggigit
      { 0: 11, 3: 12, 6: 11, 8: 7, 10: 11, 12: 14, 14: 16 },
      // Bar 4 (F) — Bagian B: melodi tinggi penuh urgensi
      { 0: 17, 4: 19, 6: 20, 8: 19, 10: 17, 12: 15, 14: 17 },
      // Bar 5 (G)
      { 0: 19, 3: 20, 6: 22, 8: 20, 10: 19, 12: 17, 14: 19 },
      // Bar 6 (Am) — puncak duel
      { 0: 24, 3: 22, 6: 20, 8: 19, 10: 20, 12: 22, 14: 24 },
      // Bar 7 (Bb -> E7) — klimaks menanjak sebelum loop
      { 0: 25, 4: 24, 6: 22, 8: 23, 10: 20, 12: 19, 14: 23 },
    ];
    const rel = battleRiff[bar][i];
    if (rel !== undefined) {
      const leadMidi = base + 12 + rel;
      const leadDur = (i === 0 || i === 8) ? dur * 2.1 : dur * 1.35;
      const slide = (i === 6 || i === 14) ? midiToFreq(leadMidi - 2) : null;
      this.synthLead(midiToFreq(leadMidi), leadDur, bar >= 4 ? 0.1 : 0.085, t, 'fierce', slide);
      // Saat HP kritis / Final Round: tambah harmoni oktaf tinggi untuk adrenalin ekstra
      if (tense && (i === 0 || i === 6 || i === 8 || i === 12)) {
        this.synthLead(midiToFreq(leadMidi + 12), leadDur * 0.85, 0.042, t, 'fierce');
      }
    }

    // 5) Drum Pertarungan Berat (Kick ganda, snare tajam, hi-hat cepat, & drum fill)
    const isFillBar = (bar === 3 || bar === 7);
    if (i === 0 && (bar === 0 || bar === 4)) {
      this.crash(t, 0.11);
    }

    if (isFillBar && i >= 12) {
      // Drum fill cepat di akhir birama 3 & 7 (snare + tom turun)
      if (i === 12) this.snare(t, true);
      else if (i === 13) this.tom(t, 240);
      else if (i === 14) this.tom(t, 170);
      else if (i === 15) { this.tom(t, 120); this.kick(t, true); }
    } else {
      // Kick bertenaga (double-kick di mode tense / bagian B)
      const kickHit = i === 0 || i === 3 || i === 8 || i === 10
        || (bar >= 4 && i === 6)
        || (tense && (i === 14 || i === 15));
      if (kickHit) this.kick(t, true);

      // Snare tajam di ketukan 2 & 4
      if (i === 4 || i === 12) this.snare(t, true);
    }

    // Hi-hat 16-an rapat untuk tempo cepat & mendesak
    if (i % 2 === 0) {
      const open = (i === 6 || i === 14) && !isFillBar;
      this.hat(t, open ? 0.065 : (i % 4 === 2 ? 0.05 : 0.032), open);
    } else if (bar >= 4 || tense) {
      this.hat(t, 0.022, false);
    }
  }

  /* -------------------------------------------------------------------
   * INSTRUMEN SYNTH & DRUM (terhubung ke musicFilter -> musicGain)
   * ------------------------------------------------------------------- */

  /** Nada sederhana untuk arpeggio cepat. */
  musicNote(freq, dur, vol, type, t) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Pad synthwave hangat ber-detune (untuk atmosfer lobby). */
  synthPad(midiNotes, dur, vol, t, cutoff = 1000) {
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 0.8;
    filt.frequency.setValueAtTime(cutoff * 0.65, t);
    filt.frequency.linearRampToValueAtTime(cutoff * 1.25, t + dur * 0.45);
    filt.frequency.linearRampToValueAtTime(cutoff * 0.75, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.28, dur * 0.25));
    g.gain.setValueAtTime(vol * 0.88, t + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    filt.connect(g);
    g.connect(this.musicFilter);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (let idx = 0; idx < midiNotes.length; idx++) {
      const f = midiToFreq(midiNotes[idx]);
      const osc = this.ctx.createOscillator();
      const vg = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -6 : 6, t);
      vg.gain.value = perVoice;
      osc.connect(vg);
      vg.connect(filt);
      osc.start(t);
      osc.stop(t + dur + 0.04);
    }
  }

  /** Bass berfilter + lapisan sub-sine agar dalam dan tidak cempreng. */
  synthBass(freq, dur, vol, t, cutoffStart = 700, cutoffEnd = 160, wave = 'sawtooth') {
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 2.6;
    filt.frequency.setValueAtTime(cutoffStart, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, cutoffEnd), t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    osc.connect(filt);
    filt.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + dur + 0.02);

    // Lapisan sub-bass sine lembut untuk bobot rendah
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, t);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(vol * 0.45, t + 0.01);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    sub.connect(sg);
    sg.connect(this.musicFilter);
    sub.start(t);
    sub.stop(t + dur + 0.02);
  }

  /** Pluck neon berkilau (untuk arpeggio lobby). */
  synthPluck(freq, dur, vol, t, bright = 1) {
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 1.4;
    filt.frequency.setValueAtTime(2800 * bright, t);
    filt.frequency.exponentialRampToValueAtTime(420, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.connect(filt);
    filt.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Synth lead ekspresif (mode 'chill' untuk lobby, 'fierce' untuk pertarungan). */
  synthLead(freq, dur, vol, t, style = 'chill', slideFrom = null) {
    const fierce = style === 'fierce';
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = fierce ? 2.8 : 1.2;
    filt.frequency.setValueAtTime(fierce ? 3600 : 1900, t);
    filt.frequency.exponentialRampToValueAtTime(fierce ? 1200 : 620, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (fierce ? 0.008 : 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const osc1 = this.ctx.createOscillator();
    osc1.type = fierce ? 'sawtooth' : 'triangle';
    if (slideFrom) {
      osc1.frequency.setValueAtTime(slideFrom, t);
      osc1.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.055, dur * 0.35));
    } else {
      osc1.frequency.setValueAtTime(freq, t);
    }

    const osc2 = this.ctx.createOscillator();
    osc2.type = fierce ? 'square' : 'sawtooth';
    osc2.frequency.setValueAtTime(freq, t);
    osc2.detune.setValueAtTime(fierce ? 7 : -5, t);
    const g2 = this.ctx.createGain();
    g2.gain.value = fierce ? 0.45 : 0.25;

    osc1.connect(filt);
    osc2.connect(g2);
    g2.connect(filt);
    filt.connect(g);
    g.connect(this.musicFilter);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
  }

  /** Power chord stab tajam untuk aksen pertarungan. */
  powerStab(midiNotes, dur, vol, t) {
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 1.8;
    filt.frequency.setValueAtTime(2800, t);
    filt.frequency.exponentialRampToValueAtTime(420, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    filt.connect(g);
    g.connect(this.musicFilter);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (let idx = 0; idx < midiNotes.length; idx++) {
      const osc = this.ctx.createOscillator();
      const vg = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(midiNotes[idx]), t);
      osc.detune.setValueAtTime((idx - 1) * 8, t);
      vg.gain.value = perVoice;
      osc.connect(vg);
      vg.connect(filt);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  /** Kick drum: hangat di lobby, berat & menghantam di pertarungan. */
  kick(t, heavy = true) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 175 : 118, t);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 42, t + (heavy ? 0.11 : 0.14));
    g.gain.setValueAtTime(heavy ? 0.56 : 0.38, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (heavy ? 0.16 : 0.18));
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + 0.22);

    if (heavy) {
      // Transient click singkat agar kick terasa nendang di speaker kecil
      this.musicNoise(t, 0.02, 0.09, 'bandpass', 2400);
    }
  }

  /** Snare berlapis: body tonal + desis noise renyah. */
  snare(t, heavy = true) {
    this.musicNoise(t, heavy ? 0.13 : 0.1, heavy ? 0.2 : 0.11, 'highpass', heavy ? 1600 : 2200);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 215 : 185, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.07);
    g.gain.setValueAtTime(heavy ? 0.18 : 0.1, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  /** Hi-hat tertutup / terbuka. */
  hat(t, vol, open = false) {
    this.musicNoise(t, open ? 0.13 : 0.038, vol, 'highpass', open ? 6200 : 7600);
  }

  /** Tom untuk drum fill transisi birama. */
  tom(t, freq = 180) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.48, t + 0.12);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  /** Crash cymbal halus di pergantian bagian musik. */
  crash(t, vol = 0.09) {
    this.musicNoise(t, 0.45, vol, 'highpass', 4800);
  }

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
    g.connect(this.musicFilter);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

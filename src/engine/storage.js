/* =====================================================================
 * NEON CLASH 3.0 — src/engine/storage.js
 * ---------------------------------------------------------------------
 * Penyimpanan lokal terpusat berbasis localStorage dengan fallback memori
 * (aman saat dijalankan di browser privat maupun pengujian headless Node).
 * Menyimpan:
 *   - Profil statistik karier & pencapaian (Achievement)
 *   - Progres & High Score Arcade Mode (Save/Load)
 *   - Best Streak & High Score Survival Mode
 *   - Pilihan Palette Swap tiap karakter
 *   - Keybinding P1/P2 & preferensi kontrol mobile
 * ===================================================================== */

const STORAGE_KEY = 'neonclash_v3_save';

/** Daftar pemetaan tombol baku (P1 kiri keyboard, P2 kanan keyboard — 0 konflik). */
export const DEFAULT_KEYBINDS = {
  p1: {
    left: 'KeyA',
    right: 'KeyD',
    down: 'KeyS',
    jump: 'KeyW',
    dash: 'ShiftLeft',
    punch: 'KeyJ',
    kick: 'KeyK',
    style: 'KeyU',
    unblock: 'KeyI',
    grab: 'KeyO',
    special: 'KeyL',
    mode: 'KeyT',
    burst: 'KeyB',
  },
  p2: {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    down: 'ArrowDown',
    jump: 'ArrowUp',
    dash: 'ShiftRight',
    punch: 'Numpad1',
    kick: 'Numpad2',
    style: 'Numpad4',
    unblock: 'Numpad5',
    grab: 'Numpad6',
    special: 'Numpad3',
    mode: 'Numpad0',
    burst: 'NumpadSubtract',
  },
};

/** Tombol cadangan tambahan untuk laptop tanpa Numpad (tidak bentrok dengan P1). */
export const P2_ALT_KEYS = {
  Comma: 'punch',
  Period: 'kick',
  Slash: 'style',
  Semicolon: 'unblock',
  Quote: 'grab',
  BracketLeft: 'special',
  BracketRight: 'mode',
  Backslash: 'burst',
};

export function createDefaultData() {
  return {
    version: 3,
    profile: {
      matchesPlayed: 0,
      wins: 0,
      pvpMatches: 0,
      totalDamageDealt: 0,
      totalDamageReceived: 0,
      maxComboHits: 0,
      maxComboDamage: 0,
      sigCombos: 0,
      perfectParries: 0,
      counterHits: 0,
      grabs: 0,
      throwBreaks: 0,
      unblockables: 0,
      defBreaks: 0,
      techRolls: 0,
      specials: 0,
      modes: 0,
      finishers: 0,
      arcadeClears: 0,
      survivalBestStreak: 0,
      bossClears: 0,
      tournamentWins: 0,
      clashes: 0,
      bursts: 0,
      pushBlocks: 0,
    },
    achievements: {},          // { [id]: { unlockedAt } }
    arcade: {
      highScore: 0,
      bestChar: null,
      clearsByChar: {},
      savedRun: null,          // { charId, palette, stage, score, continues, journeyStats }
    },
    survival: {
      bestStreak: 0,
      highScore: 0,
      totalRuns: 0,
      totalWins: 0,
    },
    trials: {},                // { [trialId]: true } progres Combo Trials selesai
    replays: [],               // daftar maks 8 replay ringan berbasis input
    daily: {                   // progres Daily Challenge per tanggal lokal YYYY-MM-DD
      date: '',
      completed: {},
    },
    boss: {
      clears: 0,
      bestTimeSec: 0,
    },
    palettes: { kaze: 0, volt: 0, sora: 0, titan: 0 },
    keybinds: {
      p1: { ...DEFAULT_KEYBINDS.p1 },
      p2: { ...DEFAULT_KEYBINDS.p2 },
    },
    prefs: {
      btnSize: 'md',           // 'sm' | 'md' | 'lg'
      vibration: true,
    },
  };
}

function safeGetStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.getItem('__nc_test');
      return globalThis.localStorage;
    }
  } catch { /* fallback ke memori */ }
  return null;
}

function mergeDeep(base, saved) {
  if (!saved || typeof saved !== 'object') return base;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k in base) {
    if (!(k in saved)) continue;
    const bv = base[k], sv = saved[k];
    if (bv && typeof bv === 'object' && !Array.isArray(bv) && sv && typeof sv === 'object' && !Array.isArray(sv)) {
      out[k] = mergeDeep(bv, sv);
    } else if (sv !== undefined) {
      out[k] = sv;
    }
  }
  // Pertahankan kunci dinamis (achievements, clearsByChar, trials, replays, daily)
  if (saved.achievements && typeof saved.achievements === 'object') out.achievements = { ...saved.achievements };
  if (saved.trials && typeof saved.trials === 'object') out.trials = { ...saved.trials };
  if (Array.isArray(saved.replays)) out.replays = saved.replays.slice(0, 8);
  if (saved.daily && typeof saved.daily === 'object') {
    out.daily = { date: saved.daily.date || '', completed: { ...(saved.daily.completed || {}) } };
  }
  if (saved.arcade?.clearsByChar && typeof saved.arcade.clearsByChar === 'object') {
    out.arcade.clearsByChar = { ...saved.arcade.clearsByChar };
  }
  if (saved.arcade && 'savedRun' in saved.arcade) out.arcade.savedRun = saved.arcade.savedRun;
  return out;
}

export class StorageManager {
  constructor(customStore = null) {
    this.store = customStore || safeGetStorage();
    this.data = this.load();
    this.saveTimer = null;
  }

  load() {
    const def = createDefaultData();
    if (!this.store) return def;
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      if (!raw) return def;
      return mergeDeep(def, JSON.parse(raw));
    } catch {
      return def;
    }
  }

  /** Menyimpan segera (atau dijadwalkan agar operasi localStorage efisien). */
  save(immediate = false) {
    if (!this.store) return;
    if (immediate) {
      if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
      try { this.store.setItem(STORAGE_KEY, JSON.stringify(this.data)); } catch { /* kuota penuh */ }
      return;
    }
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try { this.store.setItem(STORAGE_KEY, JSON.stringify(this.data)); } catch { /* abaikan */ }
    }, 120);
  }

  getPalette(charId) {
    return this.data.palettes[charId] || 0;
  }

  setPalette(charId, idx) {
    this.data.palettes[charId] = idx;
    this.save();
  }

  getKeybinds() {
    return this.data.keybinds;
  }

  setKeybind(playerIdx, action, code) {
    const key = playerIdx === 1 ? 'p2' : 'p1';
    this.data.keybinds[key][action] = code;
    this.save(true);
  }

  resetKeybinds() {
    this.data.keybinds = {
      p1: { ...DEFAULT_KEYBINDS.p1 },
      p2: { ...DEFAULT_KEYBINDS.p2 },
    };
    this.save(true);
  }

  getPrefs() {
    return this.data.prefs;
  }

  setPref(k, v) {
    this.data.prefs[k] = v;
    this.save(true);
  }

  saveArcadeRun(run) {
    this.data.arcade.savedRun = run ? { ...run } : null;
    this.save(true);
  }

  loadArcadeRun() {
    return this.data.arcade.savedRun;
  }

  recordArcadeClear(charId, score) {
    const a = this.data.arcade;
    if (score > a.highScore) { a.highScore = score; a.bestChar = charId; }
    a.clearsByChar[charId] = (a.clearsByChar[charId] || 0) + 1;
    a.savedRun = null;
    this.data.profile.arcadeClears++;
    this.save(true);
  }

  recordSurvivalResult(streak, score) {
    const s = this.data.survival;
    s.totalRuns++;
    s.totalWins += streak;
    if (streak > s.bestStreak) s.bestStreak = streak;
    if (score > s.highScore) s.highScore = score;
    if (streak > this.data.profile.survivalBestStreak) {
      this.data.profile.survivalBestStreak = streak;
    }
    this.save(true);
  }

  markTrialComplete(trialId) {
    this.data.trials[trialId] = true;
    this.save(true);
  }

  isTrialComplete(trialId) {
    return !!this.data.trials[trialId];
  }

  saveReplay(replayObj) {
    if (!replayObj || !replayObj.id) return false;
    // Cegah duplikasi jika user menekan simpan dua kali pada replay yang sama
    this.data.replays = (this.data.replays || []).filter((r) => r.id !== replayObj.id);
    this.data.replays.unshift(replayObj);
    if (this.data.replays.length > 8) this.data.replays.length = 8;
    this.save(true);
    return true;
  }

  deleteReplay(id) {
    if (!id) return false;
    const before = (this.data.replays || []).length;
    this.data.replays = (this.data.replays || []).filter((r) => r.id !== id);
    if (this.data.replays.length !== before) {
      this.save(true);
      return true;
    }
    return false;
  }

  /** Validasi & impor file JSON replay lintas perangkat secara aman. */
  importReplayJson(jsonText) {
    try {
      const obj = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
      if (!obj || typeof obj !== 'object' || !obj.cfg || !Array.isArray(obj.events)) {
        return { ok: false, reason: 'Format file replay tidak valid.' };
      }
      if (!obj.cfg.p1 || !obj.cfg.p2 || typeof obj.seed !== 'number') {
        return { ok: false, reason: 'Data karakter atau seed replay tidak lengkap.' };
      }
      if (!obj.id) obj.id = 'rep_imp_' + Date.now();
      this.saveReplay(obj);
      return { ok: true, replay: obj };
    } catch {
      return { ok: false, reason: 'Gagal membaca JSON replay (file rusak).' };
    }
  }

  getReplays() {
    return this.data.replays || [];
  }

  recordBossClear(timeSec) {
    this.data.boss.clears++;
    this.data.profile.bossClears++;
    if (timeSec > 0 && (!this.data.boss.bestTimeSec || timeSec < this.data.boss.bestTimeSec)) {
      this.data.boss.bestTimeSec = Math.round(timeSec * 10) / 10;
    }
    this.save(true);
  }
}

/** Instance global bersama untuk seluruh layar game. */
export const storage = new StorageManager();

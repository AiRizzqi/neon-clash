/* =====================================================================
 * NEON CLASH 3.0 — src/engine/achievements.js
 * ---------------------------------------------------------------------
 * Sistem Achievement & Progres Profil Lokal (100% kosmetik — TIDAK
 * memberikan bonus damage atau keunggulan stat permanen apa pun).
 * ===================================================================== */

import { storage } from './storage.js';

export const ACHIEVEMENTS = [
  {
    id: 'first_blood',
    title: 'FIRST BLOOD',
    desc: 'Menang pertandingan pertama.',
    badge: '1ST',
    color: '#00f0ff',
    target: 1,
    metric: (p) => p.wins,
  },
  {
    id: 'combo_master',
    title: 'COMBO MASTER',
    desc: 'Menyelesaikan Signature Combo.',
    badge: 'CMB',
    color: '#ffe14a',
    target: 1,
    metric: (p) => p.sigCombos,
  },
  {
    id: 'perfect_defense',
    title: 'PERFECT DEFENSE',
    desc: 'Melakukan 5 Perfect Parry.',
    badge: 'PRY',
    color: '#00f0ff',
    target: 5,
    metric: (p) => p.perfectParries,
  },
  {
    id: 'throw_expert',
    title: 'THROW EXPERT',
    desc: 'Berhasil melakukan 10 Grab.',
    badge: 'GRB',
    color: '#ff6b35',
    target: 10,
    metric: (p) => p.grabs,
  },
  {
    id: 'survivor',
    title: 'SURVIVOR',
    desc: 'Mencapai 10 kemenangan beruntun di Survival Mode.',
    badge: 'SRV',
    color: '#39ff88',
    target: 10,
    metric: (p) => p.survivalBestStreak,
  },
  {
    id: 'arcade_champion',
    title: 'ARCADE CHAMPION',
    desc: 'Menyelesaikan Arcade Mode & mengalahkan Final Boss.',
    badge: 'ARC',
    color: '#ff2bd6',
    target: 1,
    metric: (p) => p.arcadeClears,
  },
  {
    id: 'counter_artist',
    title: 'COUNTER ARTIST',
    desc: 'Mendaratkan 10 Counter Hit.',
    badge: 'CNT',
    color: '#ffe14a',
    target: 10,
    metric: (p) => p.counterHits,
  },
  {
    id: 'guard_crusher',
    title: 'GUARD CRUSHER',
    desc: 'Menerapkan 5 Defense Break dengan Unblockable.',
    badge: 'BRK',
    color: '#ff3b30',
    target: 5,
    metric: (p) => p.defBreaks,
  },
  {
    id: 'escape_artist',
    title: 'ESCAPE ARTIST',
    desc: 'Melakukan total 5 Tech Roll atau Throw Break.',
    badge: 'ESC',
    color: '#b6fbff',
    target: 5,
    metric: (p) => (p.techRolls || 0) + (p.throwBreaks || 0),
  },
  {
    id: 'awakened',
    title: 'AWAKENED',
    desc: 'Mengaktifkan Character Mode sebanyak 5 kali.',
    badge: 'MOD',
    color: '#c77dff',
    target: 5,
    metric: (p) => p.modes,
  },
  {
    id: 'finisher_ace',
    title: 'FINISHER ACE',
    desc: 'Menutup ronde dengan Cinematic Finisher.',
    badge: 'FIN',
    color: '#ff2bd6',
    target: 1,
    metric: (p) => p.finishers,
  },
  {
    id: 'local_rival',
    title: 'LOCAL RIVAL',
    desc: 'Menyelesaikan 1 pertandingan 2P Local Multiplayer.',
    badge: '2P',
    color: '#39ff88',
    target: 1,
    metric: (p) => p.pvpMatches,
  },
];

export class AchievementManager {
  constructor(store = storage) {
    this.store = store;
    this.onUnlock = null; // callback(achievementObj)
  }

  /**
   * Memperbarui profil karier P1 dari hasil pertandingan nyata (non-Training)
   * dan mengecek seluruh Achievement yang baru terbuka.
   */
  recordMatch(res) {
    if (!res || res.mode === 'training' || res.mode === 'trials' || res.isReplay) return [];
    const p = this.store.data.profile;
    const s1 = res.stats && res.stats[0] ? res.stats[0] : null;
    p.matchesPlayed++;
    if (res.mode === 'pvp') p.pvpMatches++;
    if (res.winner === 0) p.wins++;
    if (s1) {
      p.totalDamageDealt += s1.damageDealt || 0;
      p.totalDamageReceived += s1.damageReceived || 0;
      p.maxComboHits = Math.max(p.maxComboHits, s1.maxComboHits || 0);
      p.maxComboDamage = Math.max(p.maxComboDamage, s1.maxComboDamage || 0);
      p.sigCombos += s1.sigCombos || 0;
      p.perfectParries += s1.perfectParries || 0;
      p.counterHits += s1.counterHits || 0;
      p.grabs += s1.grabs || 0;
      p.throwBreaks += s1.throwBreaks || 0;
      p.unblockables += s1.unblockables || 0;
      p.defBreaks += s1.defBreaks || 0;
      p.techRolls += s1.techRolls || 0;
      p.specials += s1.specials || 0;
      p.modes += s1.modes || 0;
      p.finishers += s1.finishers || 0;
      p.clashes = (p.clashes || 0) + (s1.clashes || 0);
      p.bursts = (p.bursts || 0) + (s1.bursts || 0);
      p.pushBlocks = (p.pushBlocks || 0) + (s1.pushBlocks || 0);
    }
    return this.evaluate();
  }

  /** Mengecek semua Achievement berdasarkan profil saat ini & memicu popup jika baru terbuka. */
  evaluate() {
    const p = this.store.data.profile;
    const map = this.store.data.achievements;
    const unlockedNow = [];
    for (const a of ACHIEVEMENTS) {
      if (map[a.id]) continue;
      const cur = a.metric(p) || 0;
      if (cur >= a.target) {
        map[a.id] = { unlockedAt: Date.now() };
        unlockedNow.push(a);
        if (this.onUnlock) this.onUnlock(a);
      }
    }
    this.store.save(true);
    return unlockedNow;
  }

  /** Daftar lengkap Achievement + progresnya untuk galeri. */
  getAll() {
    const p = this.store.data.profile;
    const map = this.store.data.achievements;
    return ACHIEVEMENTS.map((a) => {
      const current = Math.min(a.target, a.metric(p) || 0);
      const entry = map[a.id] || null;
      return {
        ...a,
        current,
        unlocked: !!entry,
        unlockedAt: entry ? entry.unlockedAt : null,
      };
    });
  }

  getProfile() {
    return {
      ...this.store.data.profile,
      arcadeHighScore: this.store.data.arcade.highScore,
      survivalHighScore: this.store.data.survival.highScore,
      survivalBestStreak: this.store.data.survival.bestStreak,
    };
  }
}

export const achievements = new AchievementManager(storage);

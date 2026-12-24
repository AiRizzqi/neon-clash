/* =====================================================================
 * NEON CLASH 4.0 — src/scenes/daily.js
 * ---------------------------------------------------------------------
 * FASE 11: DAILY CHALLENGE SYSTEM:
 *   - Memilih 3 tantangan harian secara deterministik dari tanggal lokal
 *     (YYYY-MM-DD), tersimpan otomatis di localStorage.
 *   - Semua tantangan diverifikasi 100% dari hasil & MatchStats nyata.
 * ===================================================================== */

import { storage } from '../engine/storage.js';

export const DAILY_POOL = [
  {
    id: 'no_special_win',
    title: 'DISIPLIN MURNI',
    desc: 'Menang pertandingan tanpa memakai Jurus Spesial (L).',
    check: (res) => res.winner === 0 && (res.stats?.[0]?.specials || 0) === 0,
  },
  {
    id: 'parry_3',
    title: 'TEMBOK SEMPURNA',
    desc: 'Lakukan minimal 3 Perfect Parry dalam 1 pertandingan.',
    check: (res) => (res.stats?.[0]?.perfectParries || 0) >= 3,
  },
  {
    id: 'sig_combo',
    title: 'SENIMAN KOMBO',
    desc: 'Selesaikan minimal 1 Signature Combo dalam pertandingan.',
    check: (res) => (res.stats?.[0]?.sigCombos || 0) >= 1,
  },
  {
    id: 'win_kaze',
    title: 'JALAN RONIN',
    desc: 'Menang pertandingan menggunakan KAZE.',
    recommendChar: 'kaze',
    check: (res) => res.winner === 0 && res.p1 === 'kaze',
  },
  {
    id: 'win_volt',
    title: 'BADAI JALANAN',
    desc: 'Menang pertandingan menggunakan VOLT.',
    recommendChar: 'volt',
    check: (res) => res.winner === 0 && res.p1 === 'volt',
  },
  {
    id: 'win_sora',
    title: 'BAYANGAN LANGIT',
    desc: 'Menang pertandingan menggunakan SORA.',
    recommendChar: 'sora',
    check: (res) => res.winner === 0 && res.p1 === 'sora',
  },
  {
    id: 'win_titan',
    title: 'KEKUATAN BAJA',
    desc: 'Menang pertandingan menggunakan TITAN-X.',
    recommendChar: 'titan',
    check: (res) => res.winner === 0 && res.p1 === 'titan',
  },
  {
    id: 'counter_2',
    title: 'SERANGAN BALIK',
    desc: 'Daratkan minimal 2 Counter Hit dalam 1 pertandingan.',
    check: (res) => (res.stats?.[0]?.counterHits || 0) >= 2,
  },
  {
    id: 'clean_sweep',
    title: 'DOMINASI PENUH',
    desc: 'Menang pertandingan Best of 3 dengan skor sempurna 2-0.',
    check: (res) => res.winner === 0 && res.wins?.[0] >= 2 && res.wins?.[1] === 0,
  },
  {
    id: 'tech_defense',
    title: 'PENGUASA PERTAHANAN',
    desc: 'Lakukan Clash, Burst Escape, Push Block, atau 2 Grab dalam 1 laga.',
    check: (res) => {
      const s = res.stats?.[0];
      return !!s && (s.clashes > 0 || s.bursts > 0 || s.pushBlocks > 0 || s.grabs >= 2);
    },
  },
];

/** Format tanggal lokal YYYY-MM-DD (mengikuti zona waktu pemain). */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export class DailyChallengeManager {
  constructor(store = storage) {
    this.store = store;
  }

  /** Mengambil 3 tantangan harian unik untuk tanggal lokal `dateKey`. */
  getTodayChallenges(dateKey = getLocalDateKey()) {
    const saved = this.store.data.daily;
    if (saved.date !== dateKey) {
      saved.date = dateKey;
      saved.completed = {};
      this.store.save();
    }
    const seed = dateHash(dateKey);
    const pool = [...DAILY_POOL];
    const picked = [];
    let s = seed;
    for (let i = 0; i < 3 && pool.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const idx = s % pool.length;
      const item = pool.splice(idx, 1)[0];
      picked.push({ ...item, completed: !!saved.completed[item.id] });
    }
    return { date: dateKey, items: picked };
  }

  /** Memeriksa hasil pertandingan nyata terhadap 3 tantangan hari ini. */
  evaluateMatch(res, dateKey = getLocalDateKey()) {
    if (!res || res.mode === 'training' || res.mode === 'trials' || res.isReplay) return [];
    const today = this.getTodayChallenges(dateKey);
    const newlyDone = [];
    for (const ch of today.items) {
      if (ch.completed) continue;
      if (ch.check(res)) {
        this.store.data.daily.completed[ch.id] = true;
        newlyDone.push(ch);
      }
    }
    if (newlyDone.length) this.store.save(true);
    return newlyDone;
  }
}

export const dailyChallenges = new DailyChallengeManager(storage);

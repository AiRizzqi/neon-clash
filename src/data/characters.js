/* =====================================================================
 * NEON CLASH — src/data/characters.js
 * ---------------------------------------------------------------------
 * PUSAT DATA SELURUH KARAKTER. File ini satu-satunya tempat yang perlu
 * diubah untuk melakukan BALANCING (buff / nerf).
 *
 * Setiap karakter punya 5 kelompok angka:
 *   1. stats       -> HP, kecepatan, Serangan Khas (U), & Jurus Spesial (L)
 *   2. universal   -> 6 gerakan dasar ala Tekken (berdiri/jongkok/udara)
 *   3. unblockable -> Skill Unblockable unik per karakter (I atau J+K)
 *   4. grab        -> Bantingan jarak dekat (O atau G) + Throw Break
 *   5. moves       -> detail visual/rasa serangan khas & spesial
 *
 * Arti angka frame data (1 frame = 1/60 detik, 60 frame = 1 detik):
 *   startup  -> frame persiapan sebelum hitbox muncul (kecil = cepat)
 *   active   -> lama hitbox aktif
 *   recovery -> frame pemulihan (kecil = aman dari hukuman lawan)
 *   range    -> jangkauan: jarak dari titik tengah badan ke ujung hitbox (piksel)
 * ===================================================================== */

/** Konstanta balancing GLOBAL (berlaku untuk semua karakter). */
export const BALANCE = {
  maxEnergy: 100,            // energi yang dibutuhkan untuk Jurus Spesial
  chipRate: 0.15,            // tangkisan mengurangi 85% damage -> tersisa 15% (chip damage)
                             // catatan: serangan ringan (pukulan, `light: true`) chip-nya 0
  specialChipRate: 0.2,      // chip damage jurus spesial yang ditangkis (20%)
  comboDamageDecay: 0.12,    // tiap hit beruntun mengurangi damage 12%
  comboMinScale: 0.45,       // damage kombo tidak turun di bawah 45%
  comboStunDecay: 1,         // hitstun berkurang sekian frame tiap hit beruntun
  energyOnHurtRatio: 0.65,   // energi korban = damage diterima x rasio ini
  blockEnergyRatio: 0.4,     // penyerang dapat 40% energi bila serangannya ditangkis
  inputBufferFrames: 6,      // tombol yang ditekan sedikit lebih awal tetap diingat
  backDashInvuln: 7,         // frame kebal di awal dash MUNDUR
  landingRecovery: 5,        // frame "mendarat" setelah serangan udara menyentuh tanah
  unblockComboWindow: 2,     // J lalu K (atau K lalu J) dalam <= 2 frame = Unblockable
  throwBreakWindow: 12,      // 0.20 detik (12 frame) bagi korban untuk menekan J (Throw Break)
  throwSlamFrames: 16,       // durasi animasi bantingan sebelum momen THROW_IMPACT
  knockdownGroundFrames: 22, // lama korban terbaring di lantai saat knockdown
  wakeupInvuln: 8,           // frame kebal singkat saat bangun dari knockdown
  // --- Sistem Tech Roll (A+Shift / D+Shift saat pemulihan knockdown) ---
  techRollStartup: 4,        // startup 4 frame
  techRollActive: 14,        // fase berguling 14 frame (total durasi = 24 frame)
  techRollRecovery: 6,       // recovery 6 frame
  techRollInvuln: 12,        // invulnerability hanya pada 12 frame awal
  techRollMaxDist: 55,       // jarak roll maksimal 55 piksel
  // --- Sistem Launcher & Air Juggle ---
  maxJuggleHits: 5,          // maksimal 5 hit dalam 1 rangkaian juggle (termasuk Launcher)
  juggleBasePop: 4.5,        // daya angkat awal saat korban AIR_JUGGLE terkena serangan lanjutan
  jugglePopDecay: 0.65,      // pengurangan daya angkat tiap juggle hit (anti infinite)
  juggleGravityStep: 0.04,   // tambahan gravitasi per juggle hit agar korban makin cepat jatuh
  juggleKnockdownFrames: 26, // durasi knockdown setelah batas juggle tercapai / jatuh ke lantai
  // --- Sistem Counter Hit & Perfect Parry ---
  counterHitDamageMult: 1.15,// bonus damage +15% saat mengenai lawan di fase startup
  counterHitExtraStun: 4,    // tambahan hitstun +4 frame pada Counter Hit
  counterHitHitstop: 4,      // tambahan hitstop ekstra agar benturan terasa berat
  parryWindow: 4,            // jendela Perfect Parry: tepat 4 frame sejak input mundur baru
  parryCooldown: 16,         // jeda singkat anti-spam Perfect Parry (frame)
  parryBlockstunRatio: 0.25, // blockstun berkurang drastis agar pemain bisa langsung counterattack
  parryMinBlockstun: 2,      // minimal blockstun Perfect Parry (frame)
  parryHitstop: 8,           // jeda dramatis singkat saat Perfect Parry berhasil
  parryEnergyGain: 6,        // sedikit energi untuk keberhasilan Perfect Parry
  // --- Sistem Signature Combo (manual hit-confirm + input buffer, anti-infinite) ---
  maxSigCancels: 4,          // batas maksimal cancel beruntun dalam 1 rangkaian combo
  sigCancelWindow: 12,       // jendela timing manual (frame) setelah active untuk melanjutkan combo
  sigFinisherHitstop: 4,     // tambahan hitstop singkat pada finisher Signature Combo
  // --- Sistem NEON CLASH 4.0 (Clash, Wall Splat/Bounce, Burst Escape, Push Block, Delayed Wake-Up) ---
  clashHitstop: 10,          // hitstop dramatis saat dua serangan bertabrakan (Clash)
  clashPush: 4.4,            // dorongan mundur kedua petarung saat Clash (0 damage)
  wallZone: 26,              // jarak dari dinding kiri/kanan untuk memicu Wall Splat / Wall Bounce
  wallSplatFrames: 22,       // durasi terbatas Wall Splat (maks 1x per combo)
  wallBounceVx: 2.6,         // pantulan horizontal menjauhi dinding saat Wall Bounce
  wallBounceVy: 5.4,         // pantulan vertikal ke atas saat Wall Bounce (maks 1x per combo)
  burstCost: 70,             // biaya energi Burst Escape (Combo Breaker)
  burstCooldown: 360,        // cooldown 6 detik agar Burst tidak bisa di-spam
  burstInvuln: 14,           // invulnerability terbatas saat Burst Escape (tidak pernah tanpa batas)
  burstPush: 7.5,            // dorongan kuat menjauhkan penyerang saat Burst Escape
  burstFrames: 14,           // durasi animasi Burst Escape
  pushBlockCost: 25,         // biaya energi Push Block saat menahan serangan (0 damage)
  pushBlockCooldown: 36,     // cooldown singkat Push Block
  pushBlockForce: 6.4,       // dorongan mundur lawan saat Push Block
  maxDelayWakeup: 24,        // batas maksimal penundaan Delayed Wake-Up (0.4 detik, tanpa invuln ekstra)
  roundTime: 90,             // detik per ronde
  roundsToWin: 2,            // Best of 3
};

/* ---------------------------------------------------------------------
 * TEMPLATE GERAKAN UNIVERSAL
 * Bentuk & "rasa" pukulan/tendangan yang sama untuk semua karakter.
 *   hitY / hitH : posisi atas & tinggi hitbox relatif ke KAKI (negatif = ke atas),
 *                 diukur untuk tinggi badan 44 px lalu diskalakan otomatis.
 *   low         : serangan BAWAH -> hanya bisa ditangkis sambil jongkok (S + mundur)
 *   overhead    : serangan ATAS (dari udara) -> tidak bisa ditangkis sambil jongkok
 *   light       : serangan ringan -> chip damage 0 saat ditangkis
 *   limb        : bagian tubuh yang menyala saat menyerang (hand / foot)
 * ------------------------------------------------------------------- */
const UNIVERSAL_TEMPLATE = {
  sPunch: {
    label: 'STAND_PUNCH', stance: 'stand', limb: 'hand', light: true,
    hitW: 22, hitY: -43, hitH: 12,
    knockback: 1.4, hitstun: 13, blockstun: 9, hitstop: 3, energyGain: 6, lunge: 0.8,
    fx: { kind: 'slash', radius: 24, from: -16, to: 16, width: 4, life: 7, oy: -37, ox: 9 },
    sfx: 'swingLight',
  },
  sKick: {
    label: 'STAND_KICK', stance: 'stand', limb: 'foot',
    hitW: 28, hitY: -32, hitH: 16,
    knockback: 2.6, hitstun: 16, blockstun: 11, hitstop: 5, energyGain: 8, lunge: 0.6,
    fx: { kind: 'slash', radius: 34, from: 55, to: -20, width: 5, life: 10, oy: -22, ox: 3 },
    sfx: 'swingMid',
  },
  cPunch: {
    label: 'CROUCH_PUNCH', stance: 'crouch', limb: 'hand', light: true,
    hitW: 22, hitY: -26, hitH: 10,
    knockback: 1.2, hitstun: 12, blockstun: 8, hitstop: 3, energyGain: 6, lunge: 0.4,
    fx: { kind: 'slash', radius: 22, from: -12, to: 14, width: 4, life: 7, oy: -21, ox: 9 },
    sfx: 'swingLight',
  },
  cKick: {
    label: 'CROUCH_KICK', stance: 'crouch', limb: 'foot', low: true,
    hitW: 32, hitY: -11, hitH: 11,
    knockback: 2.2, hitstun: 18, blockstun: 12, hitstop: 5, energyGain: 9, lunge: 0.3,
    fx: { kind: 'slash', radius: 36, from: 70, to: 0, width: 5, life: 10, oy: -12, ox: 1 },
    sfx: 'swingMid',
  },
  aPunch: {
    label: 'AIR_PUNCH', stance: 'air', limb: 'hand', light: true, overhead: true,
    hitW: 20, hitY: -26, hitH: 24,
    knockback: 1.6, hitstun: 15, blockstun: 10, hitstop: 4, energyGain: 6,
    fx: { kind: 'slash', radius: 26, from: -30, to: 40, width: 4, life: 8, oy: -30, ox: 7 },
    sfx: 'swingLight',
  },
  aKick: {
    label: 'AIR_KICK', stance: 'air', limb: 'foot', overhead: true,
    hitW: 28, hitY: -18, hitH: 16,
    knockback: 2.8, hitstun: 17, blockstun: 12, hitstop: 5, energyGain: 8,
    fx: { kind: 'slash', radius: 34, from: 40, to: -10, width: 5, life: 10, oy: -16, ox: 3 },
    sfx: 'swingMid',
  },
};

/**
 * Menyusun data jurus lengkap dari angka-angka di atas, sehingga balancing
 * cukup dilakukan di blok stats / universal / unblockable / grab.
 */
function makeCharacter(def) {
  const s = def.stats, m = def.moves;
  const k = def.body.height / 44; // skala tinggi hitbox mengikuti tinggi badan karakter

  // --- Serangan Khas / Senjata (U) ---
  Object.assign(m.style, {
    key: 'style', label: 'STYLE_ATTACK', stance: 'stand',
    damage: s.styleDamage, attackRange: s.styleRange,
    startupFrames: s.styleStartup, recoveryFrames: s.styleRecovery,
  });

  // --- Jurus Spesial (L) ---
  Object.assign(m.special, {
    key: 'special', label: 'SPECIAL', stance: 'stand', isSpecial: true,
    damage: s.specialDamage, attackRange: s.specialRange,
    startupFrames: s.specialStartup, recoveryFrames: s.specialRecovery,
  });

  // --- 6 gerakan universal ---
  for (const key in UNIVERSAL_TEMPLATE) {
    const t = UNIVERSAL_TEMPLATE[key], u = def.universal[key];
    const baseFx = u.fx ? { ...u.fx } : { ...t.fx, oy: Math.round(t.fx.oy * k) };
    m[key] = {
      ...t, key,
      fx: baseFx,
      limb: u.limb || t.limb,
      sfx: u.sfx || t.sfx,
      lunge: u.lunge !== undefined ? u.lunge : t.lunge,
      hitY: u.hitY !== undefined ? u.hitY : Math.round(t.hitY * k),
      hitH: u.hitH !== undefined ? u.hitH : Math.round(t.hitH * k),
      hitW: Math.min(u.hitW || t.hitW, u.range - 6),
      damage: u.damage, attackRange: u.range,
      startupFrames: u.startup, activeFrames: u.active, recoveryFrames: u.recovery,
    };
  }

  // --- Skill Unblockable unik per karakter (I atau J+K) ---
  const ub = def.unblockable;
  m.unblock = {
    key: 'unblock',
    name: ub.name,
    label: 'UNBLOCKABLE',
    stance: ub.lowOnly ? 'crouch' : 'stand',
    unblockable: true,
    limb: ub.limb || 'hand',
    color: ub.color,
    chargeSfx: ub.chargeSfx,
    sfx: ub.sfx || 'swingHeavy',
    fx: ub.fx,
    hitW: Math.min(ub.hitW || 38, ub.range - 6),
    hitY: ub.hitY !== undefined ? ub.hitY : Math.round(-46 * k),
    hitH: ub.hitH !== undefined ? ub.hitH : Math.round(38 * k),
    damage: ub.damage,
    attackRange: ub.range,
    startupFrames: ub.chargeFrames,       // fase CHARGE = startup
    activeFrames: ub.active,
    recoveryFrames: ub.recovery,
    cooldown: ub.cooldown,
    energyCost: ub.energyCost || 0,
    energyGain: ub.energyGain ?? 10,
    bonusEnergy: ub.bonusEnergy || 0,     // bonus energi ekstra saat kena (Volt)
    hitstun: ub.hitstun,
    blockstun: 0,
    knockback: ub.knockback,
    guardBreakStun: ub.guardBreakStun,
    guardBreakKnockback: ub.knockback * 1.2,
    hitstop: ub.hitstop || 10,
    lunge: ub.lunge || 1.6,
    dashSpeed: ub.dashSpeed || 0,         // kecepatan dash pendek saat active (Kaze)
    feintWindow: ub.feintWindow || 0,     // frame awal startup yang bisa di-feint (Kaze)
    feintRecovery: ub.feintRecovery || 0, // recovery Phantom Feint (0.2s = 12 frame)
    feintCooldown: ub.feintCooldown || 0, // cooldown singkat setelah feint
    lowOnly: !!ub.lowOnly,                // hanya mengenai target rendah (Sora)
    knockdown: !!ub.knockdown,            // menjatuhkan lawan (Sora)
    armorStart: ub.armorStart || 0,       // frame mulai Super Armor akhir startup (Titan-X)
    armorHits: ub.armorHits || 0,         // jumlah serangan ringan yang ditahan armor
    impactShake: ub.impactShake || 6,
    explosionFx: !!ub.explosionFx,
    defBreakAmount: ub.defBreakAmount || 0,   // pengurangan Defense saat Unblockable kena
    defBreakFrames: ub.defBreakFrames || 0,   // durasi Defense Break (frame)
  };

  // --- Launcher (S + U di tanah) — meluncurkan lawan ke AIR_JUGGLE ---
  const ln = def.launcher;
  m.launcher = {
    key: 'launcher',
    name: ln.name,
    label: 'LAUNCHER',
    stance: 'stand',
    isLauncher: true,
    unblockable: false,                   // WAJIB bisa diblok
    limb: ln.limb || 'hand',
    color: ln.color || def.colors.accent,
    vfxType: ln.vfxType || def.id,
    sfx: ln.sfx || 'swingHeavy',
    fx: ln.fx,
    hitW: Math.min(ln.hitW || 36, ln.range - 6),
    hitY: ln.hitY !== undefined ? ln.hitY : Math.round(-64 * k),
    hitH: ln.hitH !== undefined ? ln.hitH : Math.round(54 * k),
    damage: ln.damage,
    attackRange: ln.range,
    startupFrames: ln.startup,
    activeFrames: ln.active,
    recoveryFrames: ln.recovery,
    launchVy: ln.launchVy,                // kecepatan angkat vertikal (negatif Y)
    launchVx: ln.launchVx || 1.5,         // dorongan horizontal ringan agar tetap terjangkau
    knockback: ln.knockback || 2.2,
    hitstun: 26,
    blockstun: ln.blockstun || 13,
    hitstop: ln.hitstop || 8,
    energyGain: ln.energyGain ?? 10,
    lunge: ln.lunge || 1.0,
  };

  // --- Grab / Bantingan jarak dekat (O atau G) ---
  const gr = def.grab;
  m.grab = {
    key: 'grab',
    name: gr.name,
    label: 'GRAB',
    stance: 'stand',
    isGrab: true,
    throwType: gr.throwType || 'default',
    damage: gr.damage,
    attackRange: gr.range,
    hitW: gr.range,
    hitY: Math.round(-44 * k),
    hitH: Math.round(38 * k),
    startupFrames: gr.startup,
    activeFrames: gr.active,
    recoveryFrames: gr.recovery,
    cooldown: gr.cooldown || 75,
    slamFrames: gr.slamFrames || BALANCE.throwSlamFrames,
    knockdownFrames: gr.knockdownFrames || BALANCE.knockdownGroundFrames,
    knockback: gr.knockback || 4.8,
    hitstop: gr.hitstop || 9,
    shake: gr.shake || 5,
    energyGain: 10,
    color: def.colors.accent,
    heavySlam: !!gr.heavySlam,            // efek benturan masif khusus Titan-X
    swapPos: !!gr.swapPos,                // bertukar posisi setelah bantingan (Kaze)
    reverseThrow: !!gr.reverseThrow,      // lempar ke belakang (Volt Suplex)
    dirControl: !!gr.dirControl,          // tahan A/D untuk arah lempar (Sora)
  };

  return def;
}

export const CHARACTERS = {
  /* ------------------------------------------------------------------
   * 1. KAZE — Cyber-Ronin (Pedang)
   *    Unblockable: PHANTOM PIERCE (Fast Unblockable + Phantom Feint)
   * ------------------------------------------------------------------ */
  kaze: makeCharacter({
    id: 'kaze',
    name: 'KAZE',
    title: 'Cyber-Ronin',
    style: 'GAYA PEDANG',
    blurb: 'Ahli pedang presisi. Unggul dalam tipuan Phantom Feint dan tusukan cepat.',
    colors: { accent: '#00f0ff', accent2: '#b6fbff', dark: '#0a1020' },
    palettes: [
      { id: 'cyber',   name: 'CYBER CYAN',   accent: '#00f0ff', accent2: '#b6fbff', dark: '#0a1020', cloth: '#1d2a4f', cloth2: '#2c3d73', pants: '#121a33', hair: '#0b0e1a' },
      { id: 'crimson', name: 'BLOOD RONIN',  accent: '#ff3864', accent2: '#ffb3c6', dark: '#1a0810', cloth: '#3b1526', cloth2: '#5c2038', pants: '#1d0b14', hair: '#16090e' },
      { id: 'jade',    name: 'EMERALD WIND', accent: '#39ff88', accent2: '#c2ffdc', dark: '#071810', cloth: '#163829', cloth2: '#225940', pants: '#0c2017', hair: '#09140e' },
      { id: 'gold',    name: 'SHOGUN GOLD',  accent: '#ffd23a', accent2: '#fff4b8', dark: '#1a1406', cloth: '#2b2538', cloth2: '#463a5c', pants: '#171422', hair: '#d8dde8' },
    ],

    // >>> BUFF / NERF KAZE DI SINI <<<
    stats: {
      hp: 160, defense: 15,
      walkSpeed: 1.55, dashSpeed: 4.8, jumpPower: 6.5, dashFrames: 12, dashCooldown: 28,
      styleDamage: 14,   styleRange: 64,   styleStartup: 13,  styleRecovery: 20,   // U: tebasan pedang
      specialDamage: 28, specialRange: 400, specialStartup: 14, specialRecovery: 22,
    },
    //            damage range startup active recovery
    // Khusus Kaze: tombol J (sPunch/cPunch/aPunch) berupa tebasan cepat pedang
    // agar jarak & gayanya serasi dengan identitas Cyber-Ronin (tetap ringan & cepat).
    universal: {
      sPunch: {
        damage: 5, range: 46, hitW: 32, startup: 5, active: 3, recovery: 9, lunge: 1.0, limb: 'sword',
        fx: { kind: 'slash', radius: 42, from: -68, to: 34, width: 5, life: 10, oy: -38, ox: 8 },
      },
      sKick:  { damage: 6, range: 42, startup: 7, active: 3, recovery: 12 },
      cPunch: {
        damage: 5, range: 44, hitW: 30, startup: 5, active: 3, recovery: 9, lunge: 0.7, limb: 'sword',
        fx: { kind: 'slash', radius: 38, from: -18, to: 38, width: 5, life: 10, oy: -22, ox: 8 },
      },
      cKick:  { damage: 6, range: 46, startup: 8, active: 3, recovery: 16 },
      aPunch: {
        damage: 6, range: 42, hitW: 28, hitY: -36, hitH: 34, startup: 5, active: 8, recovery: 4, limb: 'sword',
        fx: { kind: 'slash', radius: 38, from: -60, to: 55, width: 5, life: 10, oy: -30, ox: 8 },
      },
      aKick:  { damage: 6, range: 40, startup: 6, active: 9, recovery: 5 },
    },
    // >>> PENGATURAN UNBLOCKABLE KAZE: PHANTOM PIERCE <<<
    // Startup 0.28s (17f), Active 0.12s (7f), Recovery 0.38s (23f), Cooldown 4s (240f).
    // Defense Break: -10 Defense selama 3.0s (180f).
    unblockable: {
      name: 'PHANTOM PIERCE',
      color: '#00f0ff',
      chargeSfx: 'unblockChargeKaze',
      sfx: 'swingMid',
      damage: 11, range: 64, hitW: 42,
      chargeFrames: 17, active: 7, recovery: 23, cooldown: 240, energyCost: 0,
      hitstun: 24, knockback: 5.8, guardBreakStun: 48, hitstop: 9,
      dashSpeed: 5.2, lunge: 2.5,
      feintWindow: 11, feintRecovery: 12, feintCooldown: 90,
      defBreakAmount: 10, defBreakFrames: 180,
      impactShake: 5,
      fx: { kind: 'slash', radius: 56, from: -14, to: 14, width: 7, life: 14, oy: -38, ox: 12, color: '#00f0ff' },
    },
    // KAZE — RISING CRESCENT (S + U): tebasan pedang vertikal cepat ke atas
    launcher: {
      name: 'RISING CRESCENT', vfxType: 'kaze', color: '#00f0ff', limb: 'sword', sfx: 'swingMid',
      damage: 7, range: 54, hitW: 38, hitY: -82, hitH: 74,
      startup: 10, active: 4, recovery: 16,
      launchVy: 6.3, launchVx: 1.4, lunge: 1.0, knockback: 2.0, blockstun: 12, hitstop: 7, energyGain: 10,
      fx: { kind: 'slash', radius: 52, from: 70, to: -95, width: 7, life: 15, oy: -34, ox: 10, color: '#00f0ff' },
    },
    // Signature Combos KAZE (manual hit-confirm, token: J, K, SK, U, SU)
    signatureCombos: [
      { id: 'swift_fang',        name: 'SWIFT FANG',        notation: 'J > J > K',         steps: ['J', 'J', 'K'] },
      { id: 'rising_phantom',    name: 'RISING PHANTOM',    notation: 'S+U > J > U',       steps: ['SU', 'J', 'U'] },
      { id: 'crescent_rush',     name: 'CRESCENT RUSH',     notation: 'J > K > U',         steps: ['J', 'K', 'U'] },
      { id: 'phantom_execution', name: 'PHANTOM EXECUTION', notation: 'S+U > J > K > U',   steps: ['SU', 'J', 'K', 'U'] },
    ],
    // KAZE — PHANTOM REVERSAL: tukar posisi + tebasan energi cyan
    grab: {
      name: 'PHANTOM REVERSAL', throwType: 'phantom_reversal',
      damage: 14, range: 34, startup: 7, active: 3, recovery: 22, cooldown: 75,
      slamFrames: 24, knockdownFrames: 22, knockback: 4.5, hitstop: 9, shake: 5,
      swapPos: true,
    },

    body: { width: 22, height: 54, crouchHeight: 32, pushWidth: 20 },

    moves: {
      style: {
        name: 'TEBASAN PEDANG',
        activeFrames: 4, hitW: 48, hitY: -60, hitH: 54,
        knockback: 4.4, hitstun: 22, blockstun: 14, hitstop: 8, energyGain: 12, lunge: 1.2,
        fx: { kind: 'slash', radius: 56, from: -125, to: 55, width: 8, life: 16, oy: -38 },
        sfx: 'swingHeavy',
      },
      // CRESCENT SLASH — meluncurkan gelombang tebasan energi ke depan
      special: {
        name: 'CRESCENT SLASH',
        activeFrames: 2, hitW: 24, hitY: -56, hitH: 44,
        projectile: { speed: 6.5, w: 22, h: 42, y: -35, life: 85, offsetX: 28 },
        knockback: 4.2, hitstun: 22, blockstun: 14, hitstop: 7, energyGain: 0,
        fx: { kind: 'slash', radius: 52, from: -105, to: 60, width: 8, life: 16, oy: -36, color: 'accent2' },
        sfx: 'swingHeavy',
      },
    },

    ai: { idealMin: 56, idealMax: 96, specialMin: 84, specialMax: 400, retreats: true, dashIn: false },

    info: {
      strengths: 'Phantom Pierce super cepat & bisa dibatalkan menjadi Phantom Feint (Shift) untuk mengecoh lawan.',
      weaknesses: 'Damage per pukulan tidak sebesar Titan-X; rentan bila ditempel terus-menerus.',
      strongVs: ['volt'], weakVs: ['sora'],
    },
  }),

  /* ------------------------------------------------------------------
   * 2. VOLT — Street Brawler (Tinju)
   *    Unblockable: THUNDER KNUCKLE (Power Unblockable + Bonus 10 Energi)
   * ------------------------------------------------------------------ */
  volt: makeCharacter({
    id: 'volt',
    name: 'VOLT',
    title: 'Street Brawler',
    style: 'GAYA TINJU',
    blurb: 'Petarung jalanan agresif. Thunder Knuckle memberi bonus energi bila telak.',
    colors: { accent: '#ffae00', accent2: '#fff15a', dark: '#1a1006' },
    palettes: [
      { id: 'thunder', name: 'THUNDER GOLD', accent: '#ffae00', accent2: '#fff15a', dark: '#1a1006', cloth: '#26263a', pants: '#1f2f66', hair: '#ffd23a' },
      { id: 'plasma',  name: 'COBALT SURGE', accent: '#2bd0ff', accent2: '#b8f2ff', dark: '#061420', cloth: '#1a243d', pants: '#141e38', hair: '#6ce5ff' },
      { id: 'inferno', name: 'CRIMSON FURY', accent: '#ff4733', accent2: '#ffbe85', dark: '#1c0806', cloth: '#2c171c', pants: '#1e1218', hair: '#ff7a33' },
      { id: 'toxic',   name: 'ACID STRIKE',  accent: '#9eff2b', accent2: '#e2ff9e', dark: '#0e1806', cloth: '#202b20', pants: '#182430', hair: '#b8ff4a' },
    ],

    // >>> BUFF / NERF VOLT DI SINI <<<
    stats: {
      hp: 175, defense: 20,
      walkSpeed: 2.05, dashSpeed: 5.2, jumpPower: 6.7, dashFrames: 11, dashCooldown: 24,
      styleDamage: 14,  styleRange: 46,  styleStartup: 9,  styleRecovery: 16,      // U: uppercut petir
      specialDamage: 7, specialRange: 46, specialStartup: 13, specialRecovery: 24, // per hit (5 hit = 35)
    },
    universal: {
      sPunch: { damage: 4, range: 35, startup: 3, active: 2, recovery: 6 },   // pukulan tercepat
      sKick:  { damage: 6, range: 40, startup: 6, active: 3, recovery: 11 },
      cPunch: { damage: 4, range: 33, startup: 3, active: 2, recovery: 7 },
      cKick:  { damage: 6, range: 42, startup: 7, active: 3, recovery: 14 },
      aPunch: { damage: 5, range: 32, startup: 4, active: 8, recovery: 4 },
      aKick:  { damage: 6, range: 38, startup: 6, active: 8, recovery: 5 },
    },
    // >>> PENGATURAN UNBLOCKABLE VOLT: THUNDER KNUCKLE <<<
    // Startup 0.42s (25f), Active 0.14s (8f), Recovery 0.48s (29f), Cooldown 5s (300f).
    // Defense Break: -15 Defense selama 3.5s (210f). Bonus +10 energi jika kena.
    unblockable: {
      name: 'THUNDER KNUCKLE',
      color: '#ffe14a',
      chargeSfx: 'unblockChargeVolt',
      sfx: 'swingHeavy',
      damage: 16, range: 48, hitW: 36,
      chargeFrames: 25, active: 8, recovery: 29, cooldown: 300, energyCost: 0,
      energyGain: 10, bonusEnergy: 10,
      hitstun: 28, knockback: 6.8, guardBreakStun: 54, hitstop: 12,
      lunge: 3.0, impactShake: 7, explosionFx: true,
      defBreakAmount: 15, defBreakFrames: 210,
      fx: { kind: 'slash', radius: 44, from: -55, to: 55, width: 9, life: 16, oy: -36, ox: 12, color: '#ffe14a', ring: true },
    },
    // VOLT — THUNDER UPPERCUT (S + U): uppercut listrik, mengangkat lawan paling tinggi
    launcher: {
      name: 'THUNDER UPPERCUT', vfxType: 'volt', color: '#ffe14a', limb: 'hand', sfx: 'swingHeavy',
      damage: 9, range: 44, hitW: 32, hitY: -86, hitH: 76,
      startup: 12, active: 4, recovery: 20,
      launchVy: 7.1, launchVx: 1.2, lunge: 1.2, knockback: 2.0, blockstun: 13, hitstop: 8, energyGain: 10,
      fx: { kind: 'slash', radius: 44, from: 80, to: -85, width: 7, life: 14, oy: -34, ox: 10, color: '#ffe14a' },
    },
    // Signature Combos VOLT
    signatureCombos: [
      { id: 'street_rush',      name: 'STREET RUSH',      notation: 'J > J > K',           steps: ['J', 'J', 'K'] },
      { id: 'thunder_rising',   name: 'THUNDER RISING',   notation: 'J > S+U',             steps: ['J', 'SU'] },
      { id: 'electric_barrage', name: 'ELECTRIC BARRAGE', notation: 'J > J > U',           steps: ['J', 'J', 'U'] },
      { id: 'thunder_breaker',  name: 'THUNDER BREAKER',  notation: 'J > J > S+U > K > U', steps: ['J', 'J', 'SU', 'K', 'U'] },
    ],
    // VOLT — THUNDER SUPLEX: suplex ke belakang + percikan listrik + knockdown lebih lama
    grab: {
      name: 'THUNDER SUPLEX', throwType: 'thunder_suplex',
      damage: 16, range: 32, startup: 6, active: 3, recovery: 22, cooldown: 75,
      slamFrames: 28, knockdownFrames: 36, knockback: 5.0, hitstop: 10, shake: 6,
      reverseThrow: true,
    },

    body: { width: 22, height: 54, crouchHeight: 32, pushWidth: 20 },

    moves: {
      style: {
        name: 'UPPERCUT PETIR',
        activeFrames: 3, hitW: 32, hitY: -64, hitH: 36,
        knockback: 4.8, hitstun: 22, blockstun: 14, hitstop: 8, energyGain: 11, lunge: 1.5,
        fx: { kind: 'slash', radius: 44, from: 70, to: -65, width: 7, life: 14, oy: -32, ox: 10 },
        sfx: 'swingHeavy',
      },
      // THUNDER RUSH — menerjang cepat lalu rentetan pukulan listrik (5 hit)
      special: {
        name: 'THUNDER RUSH',
        activeFrames: 30, hits: 5, rehit: 5, rush: 4.8, afterimage: true, trail: 'spark',
        hitW: 38, hitY: -54, hitH: 46,
        knockback: 1.1, finalKnockback: 5.2, hitstun: 14, blockstun: 10, hitstop: 3, energyGain: 0,
        fx: { kind: 'slash', radius: 38, from: -40, to: 40, width: 6, life: 10, oy: -35, ox: 12 },
        sfx: 'swingHeavy',
      },
    },

    ai: { idealMin: 0, idealMax: 36, specialMin: 34, specialMax: 120, retreats: false, dashIn: true },

    info: {
      strengths: 'Pukulan tercepat & Thunder Knuckle berdamage besar dengan bonus +10 energi saat mengenai.',
      weaknesses: 'Jangkauan pendek; Thunder Knuckle yang meleset sangat mudah dihukum.',
      strongVs: ['titan'], weakVs: ['kaze'],
    },
  }),

  /* ------------------------------------------------------------------
   * 3. SORA — Shadow Striker (Kaki)
   *    Unblockable: CRESCENT SWEEP (Low Unblockable jarak jauh + Knockdown)
   * ------------------------------------------------------------------ */
  sora: makeCharacter({
    id: 'sora',
    name: 'SORA',
    title: 'Shadow Striker',
    style: 'GAYA KAKI',
    blurb: 'Penendang akrobatik tercepat. Crescent Sweep menyapu jarak jauh dan menjatuhkan lawan.',
    colors: { accent: '#ff2bd6', accent2: '#c77dff', dark: '#14061a' },
    palettes: [
      { id: 'shadow',  name: 'NEON MAGENTA', accent: '#ff2bd6', accent2: '#c77dff', dark: '#14061a', cloth: '#1b1233', cloth2: '#2a1c4f', mask: '#140c26', hair: '#ff2bd6' },
      { id: 'frost',   name: 'ARCTIC MOON',  accent: '#4de8ff', accent2: '#c8f8ff', dark: '#061620', cloth: '#122638', cloth2: '#1f3e59', mask: '#0b1926', hair: '#7cf2ff' },
      { id: 'sunset',  name: 'SOLAR FLARE',  accent: '#ff7b29', accent2: '#ffd06b', dark: '#1c0d06', cloth: '#2d1424', cloth2: '#472137', mask: '#1a0b15', hair: '#ff9642' },
      { id: 'phantom', name: 'SILVER ECLIPSE', accent: '#e0e6ff', accent2: '#9fb4ff', dark: '#10121c', cloth: '#1e202c', cloth2: '#32364a', mask: '#12131c', hair: '#f0f4ff' },
    ],

    // >>> BUFF / NERF SORA DI SINI <<<
    stats: {
      hp: 145, defense: 10,
      walkSpeed: 2.15, dashSpeed: 6.0, jumpPower: 7.1, dashFrames: 11, dashCooldown: 23,
      styleDamage: 13,   styleRange: 54,  styleStartup: 11, styleRecovery: 18,      // U: tendangan tinggi
      specialDamage: 16, specialRange: 50, specialStartup: 12, specialRecovery: 16, // per hit (2 hit = 32)
    },
    universal: {
      sPunch: { damage: 3, range: 32, startup: 4, active: 2, recovery: 8 },
      sKick:  { damage: 6, range: 52, startup: 6, active: 3, recovery: 11 },  // tendangan terjauh
      cPunch: { damage: 3, range: 31, startup: 4, active: 2, recovery: 8 },
      cKick:  { damage: 6, range: 52, startup: 7, active: 3, recovery: 14 },
      aPunch: { damage: 4, range: 31, startup: 4, active: 8, recovery: 4 },
      aKick:  { damage: 6, range: 48, startup: 5, active: 10, recovery: 5 },
    },
    // >>> PENGATURAN UNBLOCKABLE SORA: CRESCENT SWEEP <<<
    // Startup 0.36s (22f), Active 0.16s (10f), Recovery 0.42s (25f), Cooldown 4.5s (270f).
    // Defense Break: -12 Defense selama 4.0s (240f). Jangkauan horizontal terjauh, Knockdown!
    unblockable: {
      name: 'CRESCENT SWEEP',
      color: '#ff2bd6',
      chargeSfx: 'unblockChargeSora',
      sfx: 'swingMid',
      limb: 'foot',
      damage: 12, range: 78, hitW: 62, hitY: -18, hitH: 18,
      chargeFrames: 22, active: 10, recovery: 25, cooldown: 270, energyCost: 0,
      hitstun: 28, knockback: 4.5, guardBreakStun: 52, hitstop: 10,
      lunge: 1.8, lowOnly: true, knockdown: true, impactShake: 6,
      defBreakAmount: 12, defBreakFrames: 240,
      fx: { kind: 'slash', radius: 66, from: 82, to: -6, width: 8, life: 16, oy: -12, ox: 4, color: '#ff2bd6', ring: true },
    },
    // SORA — SKY REAPER (S + U): tendangan berputar ke atas dengan sedikit gerakan maju
    launcher: {
      name: 'SKY REAPER', vfxType: 'sora', color: '#ff2bd6', limb: 'foot', sfx: 'swingMid',
      damage: 7, range: 48, hitW: 34, hitY: -82, hitH: 72,
      startup: 11, active: 5, recovery: 17,
      launchVy: 6.5, launchVx: 1.5, lunge: 2.4, knockback: 2.2, blockstun: 12, hitstop: 7, energyGain: 10,
      fx: { kind: 'slash', radius: 48, from: 85, to: -105, width: 7, life: 15, oy: -34, ox: 8, color: '#ff2bd6' },
    },
    // Signature Combos SORA
    signatureCombos: [
      { id: 'moon_kick',       name: 'MOON KICK',       notation: 'K > K > S+K',     steps: ['K', 'K', 'SK'] },
      { id: 'sky_dance',       name: 'SKY DANCE',       notation: 'S+U > K > U',     steps: ['SU', 'K', 'U'] },
      { id: 'crescent_flow',   name: 'CRESCENT FLOW',   notation: 'K > J > K',       steps: ['K', 'J', 'K'] },
      { id: 'celestial_storm', name: 'CELESTIAL STORM', notation: 'S+U > K > K > U', steps: ['SU', 'K', 'K', 'U'] },
    ],
    // SORA — CELESTIAL SPIN: putaran akrobatik + arah lempar A/D + tendangan penutup magenta
    grab: {
      name: 'CELESTIAL SPIN', throwType: 'celestial_spin',
      damage: 13, range: 32, startup: 6, active: 3, recovery: 20, cooldown: 75,
      slamFrames: 26, knockdownFrames: 24, knockback: 4.8, hitstop: 9, shake: 5,
      dirControl: true,
    },

    body: { width: 20, height: 58, crouchHeight: 34, pushWidth: 18 },

    moves: {
      style: {
        name: 'TENDANGAN TINGGI',
        activeFrames: 4, hitW: 34, hitY: -60, hitH: 22,
        knockback: 4.2, hitstun: 20, blockstun: 13, hitstop: 7, energyGain: 12, lunge: 1.0,
        fx: { kind: 'slash', radius: 46, from: 95, to: -55, width: 7, life: 14, oy: -32, ox: 5 },
        sfx: 'swingHeavy',
      },
      // TEMPEST KICK — lompatan meluncur dengan tendangan berputar bercahaya
      special: {
        name: 'TEMPEST KICK',
        activeFrames: 30, hits: 2, rehit: 8, afterimage: true, spin: true,
        launch: { vx: 6.2, vy: 4.5 },
        hitW: 56, hitY: -62, hitH: 50,
        knockback: 2.0, finalKnockback: 4.6, hitstun: 18, blockstun: 12, hitstop: 5, energyGain: 0,
        fx: { kind: 'slash', radius: 38, from: -150, to: 30, width: 6, life: 12, oy: -34, ox: 0 },
        sfx: 'swingHeavy',
      },
    },

    ai: { idealMin: 40, idealMax: 68, specialMin: 60, specialMax: 150, retreats: false, dashIn: true },

    info: {
      strengths: 'Kecepatan tertinggi & Crescent Sweep berjangkauan jauh yang menjatuhkan lawan defensif.',
      weaknesses: 'HP paling tipis; Crescent Sweep tidak mengenai lawan yang melompat tinggi.',
      strongVs: ['kaze'], weakVs: ['titan'],
    },
  }),

  /* ------------------------------------------------------------------
   * 4. TITAN-X — Heavy Mecha (Robot)
   *    Unblockable: OVERLOAD CRUSHER (Heavy Armor Attack) + Grab terkuat
   * ------------------------------------------------------------------ */
  titan: makeCharacter({
    id: 'titan',
    name: 'TITAN-X',
    title: 'Heavy Mecha',
    style: 'GAYA ROBOT',
    blurb: 'Mesin tempur baja. Overload Crusher memiliki Super Armor & Grab terkuat di arena.',
    colors: { accent: '#ff3b30', accent2: '#39ff88', dark: '#10141c' },
    palettes: [
      { id: 'reactor', name: 'REACTOR RED',  accent: '#ff3b30', accent2: '#39ff88', dark: '#10141c', steel: '#59657a', steel2: '#3a4354', plate: '#262c38' },
      { id: 'stealth', name: 'OBSIDIAN OPS', accent: '#00e5ff', accent2: '#ff2bd6', dark: '#090b12', steel: '#3b4254', steel2: '#252a38', plate: '#171a24' },
      { id: 'hazard',  name: 'HAZARD UNIT',  accent: '#ffb800', accent2: '#00f0ff', dark: '#181408', steel: '#635c4a', steel2: '#423c2f', plate: '#26231c' },
      { id: 'valkyrie',name: 'TITAN PRIME',  accent: '#c77dff', accent2: '#ffe14a', dark: '#120d1c', steel: '#7a8298', steel2: '#4f566b', plate: '#2b2f3d' },
    ],

    // >>> BUFF / NERF TITAN-X DI SINI <<<
    stats: {
      hp: 195, defense: 30,
      walkSpeed: 1.1, dashSpeed: 3.9, jumpPower: 5.5, dashFrames: 14, dashCooldown: 36,
      styleDamage: 20,   styleRange: 68,  styleStartup: 20, styleRecovery: 28,      // U: piston hidrolik
      specialDamage: 14, specialRange: 460, specialStartup: 24, specialRecovery: 30, // per hit (3 hit = 42)
    },
    universal: {
      sPunch: { damage: 5, range: 38, startup: 7, active: 3, recovery: 13 },  // lambat tapi berat
      sKick:  { damage: 8, range: 46, startup: 11, active: 3, recovery: 18 },
      cPunch: { damage: 5, range: 36, startup: 7, active: 2, recovery: 12 },
      cKick:  { damage: 8, range: 50, startup: 12, active: 3, recovery: 21 },
      aPunch: { damage: 6, range: 36, startup: 7, active: 8, recovery: 6 },
      aKick:  { damage: 8, range: 44, startup: 9, active: 9, recovery: 7 },
    },
    // >>> PENGATURAN UNBLOCKABLE TITAN-X: OVERLOAD CRUSHER <<<
    // Startup 0.65s (39f), Active 0.18s (11f), Recovery 0.65s (39f), Cooldown 7s (420f).
    // Defense Break: -20 Defense selama 2.5s (150f). Super Armor terbatas akhir startup.
    unblockable: {
      name: 'OVERLOAD CRUSHER',
      color: '#ff3b30',
      chargeSfx: 'unblockChargeTitan',
      sfx: 'swingHeavy',
      damage: 20, range: 62, hitW: 44, hitY: -62, hitH: 54,
      chargeFrames: 39, active: 11, recovery: 39, cooldown: 420, energyCost: 0,
      hitstun: 32, knockback: 7.8, guardBreakStun: 58, hitstop: 14,
      lunge: 2.2, armorStart: 21, armorHits: 1,
      defBreakAmount: 20, defBreakFrames: 150,
      impactShake: 9, explosionFx: true,
      fx: { kind: 'slash', radius: 60, from: -115, to: 35, width: 10, life: 18, oy: -42, ox: 12, color: '#ff3b30', ring: true },
    },
    // TITAN-X — HYDRAULIC UPLIFT (S + U): pukulan piston hidrolik ke atas, terkuat tetapi lambat
    launcher: {
      name: 'HYDRAULIC UPLIFT', vfxType: 'titan', color: '#ff3b30', limb: 'hand', sfx: 'swingHeavy',
      damage: 12, range: 58, hitW: 42, hitY: -88, hitH: 80,
      startup: 17, active: 5, recovery: 25,
      launchVy: 6.8, launchVx: 1.6, lunge: 1.1, knockback: 2.6, blockstun: 15, hitstop: 10, energyGain: 12,
      fx: { kind: 'slash', radius: 54, from: 75, to: -80, width: 9, life: 16, oy: -40, ox: 12, color: '#ff3b30', ring: true },
    },
    // Signature Combos TITAN-X
    signatureCombos: [
      { id: 'iron_crusher',          name: 'IRON CRUSHER',          notation: 'J > K',           steps: ['J', 'K'] },
      { id: 'hydraulic_smash',       name: 'HYDRAULIC SMASH',       notation: 'J > S+U',         steps: ['J', 'SU'] },
      { id: 'titan_barrage',         name: 'TITAN BARRAGE',         notation: 'S+U > J > K',     steps: ['SU', 'J', 'K'] },
      { id: 'overdrive_destruction', name: 'OVERDRIVE DESTRUCTION', notation: 'S+U > J > K > U', steps: ['SU', 'J', 'K', 'U'] },
    ],
    // TITAN-X — TITAN CRUSH: cengkeram lengan robot, angkat tinggi, hantam masif + shockwave merah
    grab: {
      name: 'TITAN CRUSH', throwType: 'titan_crush',
      damage: 26, range: 36, startup: 11, active: 3, recovery: 32, cooldown: 95,
      slamFrames: 32, knockdownFrames: 30, knockback: 6.4, hitstop: 14, shake: 9, heavySlam: true,
    },

    body: { width: 31, height: 64, crouchHeight: 38, pushWidth: 26 },

    moves: {
      style: {
        name: 'PISTON HIDROLIK',
        activeFrames: 4, hitW: 48, hitY: -66, hitH: 60,
        knockback: 6.0, hitstun: 26, blockstun: 16, hitstop: 10, energyGain: 14, lunge: 0.9,
        fx: { kind: 'slash', radius: 58, from: -110, to: 25, width: 9, life: 16, oy: -42, ox: 12, ring: true },
        sfx: 'swingHeavy',
      },
      // HYPER BEAM — sinar laser plasma lurus melintasi arena (3 hit)
      special: {
        name: 'HYPER BEAM',
        activeFrames: 24, hits: 3, rehit: 8, beam: true,
        hitW: 0, hitY: -56, hitH: 16,
        knockback: 3.5, finalKnockback: 6.0, hitstun: 20, blockstun: 13, hitstop: 4, energyGain: 0,
        sfx: 'beam',
      },
    },

    ai: { idealMin: 50, idealMax: 90, specialMin: 105, specialMax: 460, retreats: true, dashIn: false },

    info: {
      strengths: 'HP terbesar, Overload Crusher ber-Super Armor & Grab (Seismic Crusher) paling mematikan.',
      weaknesses: 'Lambat; Overload Crusher dan Grab yang meleset sangat panjang recovery-nya.',
      strongVs: ['sora'], weakVs: ['volt'],
    },
  }),
};

/** Daftar karakter berurutan (untuk menu pilih karakter). */
export const CHARACTER_LIST = ['kaze', 'volt', 'sora', 'titan'].map((id) => CHARACTERS[id]);

/** Mengambil palet warna karakter secara aman (default index 0). */
export function getCharPalette(charOrId, idx = 0) {
  const c = typeof charOrId === 'string' ? CHARACTERS[charOrId] : charOrId;
  if (!c || !c.palettes || !c.palettes.length) return c?.colors || { accent: '#00f0ff', accent2: '#ffffff', dark: '#0a1020' };
  const safe = ((idx % c.palettes.length) + c.palettes.length) % c.palettes.length;
  return c.palettes[safe];
}

/**
 * Menghitung nilai bar stat (0..1) untuk menu. Dinormalisasi terhadap nilai
 * tertinggi di roster, sehingga otomatis ikut berubah saat angka di-buff/nerf.
 */
export function computeBars(char) {
  const all = CHARACTER_LIST;
  const maxOf = (fn) => Math.max(...all.map(fn));
  const u = (c) => c.universal;
  const dmg = (c) => u(c).sPunch.damage + u(c).sKick.damage + c.stats.styleDamage + c.unblockable.damage * 0.6 + c.stats.specialDamage * (c.moves.special.hits || 1) * 0.4;
  const spd = (c) => c.stats.walkSpeed + c.stats.dashSpeed * 0.25;
  const rng = (c) => Math.max(u(c).sKick.range, u(c).cKick.range, c.stats.styleRange, c.unblockable.range);
  return {
    hp: char.stats.hp / maxOf((c) => c.stats.hp),
    speed: spd(char) / maxOf(spd),
    damage: dmg(char) / maxOf(dmg),
    range: rng(char) / maxOf(rng),
    rangeValue: rng(char),
  };
}

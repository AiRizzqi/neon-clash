/* =====================================================================
 * NEON CLASH 2.0 — src/engine/characterModes.js
 * ---------------------------------------------------------------------
 * Pusat konfigurasi DATA-DRIVEN untuk Character Evolution System:
 *   - KAZE    : PHANTOM STANCE (Quick Slash, Phantom Thrust, Phantom Step, Blade Reversal)
 *   - VOLT    : OVERCHARGE MODE (Guard Pressure, Electric Finisher, Electric Reversal)
 *   - SORA    : FLOW STATE (Extra Air Dash, Kick Air-Cancel, Moonstep Counter)
 *   - TITAN-X : REACTOR MODE (Limited Piston Armor, Heavy Knockback, Iron Counter)
 *
 * Seluruh timer memakai satuan FRAME (60 frame = 1 detik) agar 100%
 * sinkron dengan fixed timestep 60 FPS tanpa menduplikasi combat engine.
 * ===================================================================== */

export const MODE_BALANCE = {
  maxMeter: 100,             // meter penuh untuk aktivasi tombol T
  reversalWindow: 28,        // jendela input Unique Defense Reversal (frame)
  phantomStepDuration: 14,   // durasi total Phantom Step Kaze (4 startup/step + 6 pass-through + 4 recovery)
  phantomStepInvuln: 4,      // invuln singkat awal Phantom Step (BUKAN invincibility penuh)
  phantomStepDist: 72,       // jarak maksimal Phantom Step
  airDashDuration: 10,       // durasi Air Dash tambahan Sora di Flow State
  airDashSpeed: 5.4,
};

/** Konfigurasi mode eksklusif tiap karakter. */
export const CHARACTER_MODES = {
  kaze: {
    id: 'kaze',
    name: 'PHANTOM STANCE',
    shortName: 'PHANTOM',
    color: '#00f0ff',
    accent2: '#b6fbff',
    sfx: 'modeKaze',
    duration: 360,           // 6 detik
    activateFrames: 10,      // animasi aktivasi singkat (tanpa invuln penuh)
    exitFrames: 10,          // recovery saat keluar stance
    walkMul: 1.18,           // gerakan lebih ringan
    defenseDelta: -8,        // kelemahan: defense berkurang selama stance
    allowGrab: false,        // kelemahan: tidak bisa Grab selama stance
    meterGain: {
      hit: 11, counterHit: 18, perfectParry: 26, signatureCombo: 22, feint: 10,
    },
    reversalName: 'BLADE REVERSAL',
    reversalMove: {
      key: 'reversal', name: 'BLADE REVERSAL', label: 'BLADE_REVERSAL',
      stance: 'stand', limb: 'sword', isReversal: true, color: '#00f0ff',
      damage: 9, attackRange: 56, hitW: 40, hitY: -56, hitH: 46,
      startupFrames: 5, activeFrames: 4, recoveryFrames: 13,
      knockback: 3.8, hitstun: 22, blockstun: 12, hitstop: 8, energyGain: 10, lunge: 2.0,
      fx: { kind: 'slash', radius: 52, from: -115, to: 50, width: 7, life: 15, oy: -36, ox: 10, color: '#00f0ff' },
      sfx: 'swingMid',
    },
    // Serangan khusus selama PHANTOM STANCE (J = Quick Slash, K = Phantom Thrust)
    stanceMoves: {
      sPunch: {
        key: 'phantomQuick', name: 'QUICK SLASH', label: 'QUICK_SLASH',
        stance: 'stand', limb: 'sword', light: true, isModeMove: true, color: '#00f0ff',
        damage: 5, attackRange: 50, hitW: 36, hitY: -52, hitH: 22,
        startupFrames: 4, activeFrames: 3, recoveryFrames: 8,
        knockback: 1.6, hitstun: 14, blockstun: 10, hitstop: 4, energyGain: 7, lunge: 1.3,
        fx: { kind: 'slash', radius: 46, from: -60, to: 35, width: 5, life: 11, oy: -36, ox: 10, color: '#00f0ff' },
        sfx: 'swingLight',
      },
      sKick: {
        key: 'phantomThrust', name: 'PHANTOM THRUST', label: 'PHANTOM_THRUST',
        stance: 'stand', limb: 'sword', isModeMove: true, color: '#b6fbff',
        damage: 7, attackRange: 64, hitW: 44, hitY: -48, hitH: 20,
        startupFrames: 7, activeFrames: 4, recoveryFrames: 13,
        knockback: 3.0, hitstun: 18, blockstun: 12, hitstop: 6, energyGain: 9, lunge: 2.3,
        fx: { kind: 'slash', radius: 58, from: -12, to: 12, width: 6, life: 12, oy: -34, ox: 12, color: '#b6fbff' },
        sfx: 'swingMid',
      },
    },
  },

  volt: {
    id: 'volt',
    name: 'OVERCHARGE',
    shortName: 'OVERCHG',
    color: '#ffe14a',
    accent2: '#ffae00',
    sfx: 'modeVolt',
    duration: 360,           // 6 detik
    activateFrames: 12,      // aktivasi memiliki recovery
    exitFrames: 0,
    walkMul: 1.06,
    defenseDelta: 0,
    allowGrab: true,
    extraGuardStun: 4,       // pukulan berat memberi tekanan guard lebih besar
    extraGuardChip: 0.05,    // tambahan chip kecil saat diblok (bukan bonus damage besar!)
    meterGain: {
      hit: 11, counterHit: 20, signatureCombo: 24, perfectParry: 25,
    },
    reversalName: 'ELECTRIC REVERSAL',
    reversalMove: {
      key: 'reversal', name: 'ELECTRIC REVERSAL', label: 'ELECTRIC_REVERSAL',
      stance: 'stand', limb: 'hand', isReversal: true, color: '#ffe14a',
      damage: 10, attackRange: 44, hitW: 32, hitY: -54, hitH: 34,
      startupFrames: 5, activeFrames: 4, recoveryFrames: 14,
      knockback: 4.4, hitstun: 22, blockstun: 13, hitstop: 8, energyGain: 10, lunge: 2.2,
      fx: { kind: 'slash', radius: 42, from: 60, to: -60, width: 7, life: 14, oy: -34, ox: 10, color: '#ffe14a', ring: true },
      sfx: 'swingHeavy',
    },
  },

  sora: {
    id: 'sora',
    name: 'FLOW STATE',
    shortName: 'FLOW',
    color: '#ff2bd6',
    accent2: '#c77dff',
    sfx: 'modeSora',
    duration: 360,           // 6 detik
    activateFrames: 10,
    exitFrames: 0,
    walkMul: 1.15,           // gerakan lebih lincah
    dashMul: 1.12,
    defenseDelta: 0,
    allowGrab: true,
    extraAirDash: 1,         // maksimal 1 Air Dash per lompatan (tidak tanpa batas)
    kickJumpCancel: true,    // beberapa tendangan (sKick / style) dapat dilanjutkan ke serangan udara
    meterGain: {
      perfectDodge: 28, techRoll: 24, counterHit: 20, airJuggleHit: 12, evadeAttack: 14, perfectParry: 22,
    },
    reversalName: 'MOONSTEP COUNTER',
    reversalMove: {
      key: 'reversal', name: 'MOONSTEP COUNTER', label: 'MOONSTEP_COUNTER',
      stance: 'stand', limb: 'foot', isReversal: true, color: '#ff2bd6',
      damage: 9, attackRange: 52, hitW: 36, hitY: -54, hitH: 30,
      startupFrames: 6, activeFrames: 4, recoveryFrames: 13,
      knockback: 4.0, hitstun: 21, blockstun: 12, hitstop: 7, energyGain: 10, lunge: 2.4,
      fx: { kind: 'slash', radius: 48, from: 85, to: -65, width: 7, life: 14, oy: -32, ox: 6, color: '#ff2bd6' },
      sfx: 'swingMid',
    },
  },

  titan: {
    id: 'titan',
    name: 'REACTOR MODE',
    shortName: 'REACTOR',
    color: '#ff3b30',
    accent2: '#39ff88',
    sfx: 'modeTitan',
    duration: 360,           // 6 detik
    activateFrames: 16,      // aktivasi berat
    exitFrames: 0,
    walkMul: 0.84,           // kelemahan: movement lebih lambat
    defenseDelta: 4,
    allowGrab: true,
    heavyKnockbackMul: 1.22, // knockback piston lebih kuat
    pistonArmorHits: 1,      // armor terbatas (1 hit ringan) pada startup style & launcher
    meterGain: {
      block: 14, perfectParry: 22, armorAbsorb: 26, heavyHit: 14, grabSuccess: 26,
    },
    reversalName: 'IRON COUNTER',
    reversalMove: {
      key: 'reversal', name: 'IRON COUNTER', label: 'IRON_COUNTER',
      stance: 'stand', limb: 'hand', isReversal: true, color: '#ff3b30',
      damage: 13, attackRange: 58, hitW: 42, hitY: -60, hitH: 48,
      startupFrames: 9, activeFrames: 4, recoveryFrames: 18, // punya startup 9f sehingga bisa dihindari lawan
      knockback: 5.6, hitstun: 24, blockstun: 15, hitstop: 10, energyGain: 12, lunge: 1.6,
      fx: { kind: 'slash', radius: 54, from: -95, to: 30, width: 9, life: 16, oy: -38, ox: 12, color: '#ff3b30', ring: true },
      sfx: 'swingHeavy',
    },
  },
};

export function getModeConfig(charId) {
  return CHARACTER_MODES[charId] || CHARACTER_MODES.kaze;
}

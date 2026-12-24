/* =====================================================================
 * NEON CLASH 3.0 — src/engine/stats.js
 * ---------------------------------------------------------------------
 * Pelacak Match Statistics 100% dari event combat nyata (tanpa simulasi).
 * Mencatat statistik terpisah untuk P1 (indeks 0) dan P2 (indeks 1)
 * mencakup seluruh 14 metrik pertarungan untuk ditampilkan pada Result Screen
 * dan memperbarui profil karier + sistem Achievement.
 * ===================================================================== */

export function createEmptyPlayerStats() {
  return {
    damageDealt: 0,
    damageReceived: 0,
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
    clashes: 0,
    bursts: 0,
    pushBlocks: 0,
    wallImpacts: 0,
  };
}

export class MatchStats {
  constructor() {
    this.reset();
  }

  reset() {
    this.players = [createEmptyPlayerStats(), createEmptyPlayerStats()];
    // Akumulator damage kombo berjalan per penyerang
    this.curComboDmg = [0, 0];
    this.curComboHits = [0, 0];
  }

  idxOf(fighter, fighters) {
    if (!fighter) return -1;
    if (fighter === fighters[0]) return 0;
    if (fighter === fighters[1]) return 1;
    return fighter.slot ?? -1;
  }

  /** Mencatat damage nyata yang terjadi + melacak Max Combo Hits & Max Combo Damage. */
  recordDamage(attIdx, defIdx, dmg, comboTaken = 1) {
    if (attIdx < 0 || defIdx < 0 || !dmg || dmg <= 0) return;
    const pa = this.players[attIdx];
    const pd = this.players[defIdx];
    pa.damageDealt += dmg;
    pd.damageReceived += dmg;

    if (comboTaken <= 1) {
      this.curComboDmg[attIdx] = dmg;
      this.curComboHits[attIdx] = 1;
    } else {
      this.curComboDmg[attIdx] += dmg;
      this.curComboHits[attIdx] = comboTaken;
    }
    if (this.curComboHits[attIdx] > pa.maxComboHits) pa.maxComboHits = this.curComboHits[attIdx];
    if (this.curComboDmg[attIdx] > pa.maxComboDamage) pa.maxComboDamage = this.curComboDmg[attIdx];
  }

  /** Dipanggil oleh Match.onEvent() pada setiap event combat asli. */
  onEvent(type, e, fighters) {
    switch (type) {
      case 'hit':
      case 'launch': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        const comboCount = e.defender ? Math.max(1, e.defender.comboTaken) : 1;
        this.recordDamage(ai, di, e.damage || 0, comboCount);
        if (ai >= 0 && e.counterHit) this.players[ai].counterHits++;
        if (ai >= 0 && e.move && e.move.unblockable) this.players[ai].unblockables++;
        break;
      }
      case 'guardbreak': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        const comboCount = e.defender ? Math.max(1, e.defender.comboTaken) : 1;
        this.recordDamage(ai, di, e.damage || 0, comboCount);
        if (ai >= 0) this.players[ai].unblockables++;
        break;
      }
      case 'block': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        if (e.damage > 0 && ai >= 0 && di >= 0) {
          this.players[ai].damageDealt += e.damage;
          this.players[di].damageReceived += e.damage;
        }
        break;
      }
      case 'armorHit': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        if (e.damage > 0 && ai >= 0 && di >= 0) {
          this.players[ai].damageDealt += e.damage;
          this.players[di].damageReceived += e.damage;
        }
        break;
      }
      case 'throwImpact': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        this.recordDamage(ai, di, e.damage || 0, 1);
        if (ai >= 0) this.players[ai].grabs++;
        break;
      }
      case 'throwBreak': {
        const di = this.idxOf(e.defender, fighters);
        if (di >= 0) this.players[di].throwBreaks++;
        break;
      }
      case 'perfectParry': {
        const di = this.idxOf(e.defender, fighters);
        if (di >= 0) this.players[di].perfectParries++;
        break;
      }
      case 'defenseBreak': {
        const ai = this.idxOf(e.attacker, fighters);
        if (ai >= 0) this.players[ai].defBreaks++;
        break;
      }
      case 'techRollStart': {
        const fi = this.idxOf(e.fighter, fighters);
        if (fi >= 0) this.players[fi].techRolls++;
        break;
      }
      case 'signatureCombo': {
        const ai = this.idxOf(e.attacker, fighters);
        if (ai >= 0) this.players[ai].sigCombos++;
        break;
      }
      case 'special': {
        const fi = this.idxOf(e.fighter, fighters);
        if (fi >= 0) this.players[fi].specials++;
        break;
      }
      case 'modeActivate': {
        const fi = this.idxOf(e.fighter, fighters);
        if (fi >= 0) this.players[fi].modes++;
        break;
      }
      case 'clash': {
        this.players[0].clashes++;
        this.players[1].clashes++;
        break;
      }
      case 'burstEscape': {
        const fi = this.idxOf(e.fighter, fighters);
        if (fi >= 0) this.players[fi].bursts++;
        break;
      }
      case 'pushBlock': {
        const fi = this.idxOf(e.fighter, fighters);
        if (fi >= 0) this.players[fi].pushBlocks++;
        break;
      }
      case 'wallSplat':
      case 'wallBounce': {
        const ai = this.idxOf(e.attacker, fighters);
        if (ai >= 0) this.players[ai].wallImpacts++;
        break;
      }
      case 'finisherKO': {
        const ai = this.idxOf(e.attacker, fighters);
        const di = this.idxOf(e.defender, fighters);
        const comboCount = e.defender ? Math.max(1, e.defender.comboTaken) : 1;
        this.recordDamage(ai, di, e.damage || 0, comboCount);
        if (ai >= 0) this.players[ai].finishers++;
        break;
      }
      default: break;
    }
  }

  /** Menghasilkan salinan snapshot statistik yang aman dikirim ke UI. */
  snapshot() {
    return [
      { ...this.players[0] },
      { ...this.players[1] },
    ];
  }
}

/** Menjumlahkan statistik ronde/stage (berguna untuk perjalanan Arcade & Survival). */
export function mergePlayerStats(target, add) {
  if (!add) return target;
  target.damageDealt += add.damageDealt || 0;
  target.damageReceived += add.damageReceived || 0;
  target.maxComboHits = Math.max(target.maxComboHits, add.maxComboHits || 0);
  target.maxComboDamage = Math.max(target.maxComboDamage, add.maxComboDamage || 0);
  target.sigCombos += add.sigCombos || 0;
  target.perfectParries += add.perfectParries || 0;
  target.counterHits += add.counterHits || 0;
  target.grabs += add.grabs || 0;
  target.throwBreaks += add.throwBreaks || 0;
  target.unblockables += add.unblockables || 0;
  target.defBreaks += add.defBreaks || 0;
  target.techRolls += add.techRolls || 0;
  target.specials += add.specials || 0;
  target.modes += add.modes || 0;
  target.finishers += add.finishers || 0;
  target.clashes += add.clashes || 0;
  target.bursts += add.bursts || 0;
  target.pushBlocks += add.pushBlocks || 0;
  target.wallImpacts += add.wallImpacts || 0;
  return target;
}

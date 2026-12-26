// Rank values from the same Kabam Mastery Builder snapshot as catalog.ts.
// Keep non-linear progressions explicit. Array index 0 always represents rank 1.
const greater = [1.6, 2, 2.4, 2.8, 3.6, 4.4, 5.2, 6.4, 8];
const resistance = [40, 80, 120, 160];

function detect(enemyClass: string) {
  return [1, 2, 3].map(steps =>
    `You and your allies see the class of ${enemyClass} enemies within ${steps} ${steps === 1 ? "step" : "steps"}.`);
}

const effects = new Map<string, readonly string[]>([
  // Offense
  ["strength", [6, 9, 12, 15, 18, 21, 24, 27, 33].map(n => `+${n} Attack.`)],
  ["greater-strength", greater.map(n => `Gain ${n}% of base Attack as bonus Attack.`)],
  ["courage", [10, 15, 20].map(n => `Gain ${n}% Attack when attacking below 50% Health.`)],
  ["pierce", [5, 10, 15].map(n => `Critical Hits ignore an extra ${n}% of Armor and Resistances.`)],
  ["lesser-cruelty", [30, 60, 90, 120, 150].map(n => `+${n} Critical Damage Rating.`)],
  ["lesser-precision", [25, 50, 75, 100, 125].map(n => `+${n} Critical Rating.`)],
  ["cruelty", [95, 190, 285, 380, 475].map(n => `+${n} Critical Damage Rating.`)],
  ["precision", [85, 170, 255, 340, 425].map(n => `+${n} Critical Rating.`)],
  ["extended-fury", [0.2, 0.4, 0.6, 0.8].map(n => `Fury Buffs last ${n}s longer.`)],
  ["enhanced-fury", [2, 4, 6, 8].map(n => `Fury Buffs are ${n}% stronger.`)],
  ["pure-skill", [4, 8, 16, 32, 64].map(n =>
    `Skill champions’ Critical Hits ignore an extra ${n}% of Armor and Resistances.`)],
  ["mutagenesis", [0.5, 1, 1.5, 2, 2.5].map(n => `Bleed Debuffs on Mutant champions expire ${n}s sooner.`)],
  ["glass-cannon", [2.4, 4.8, 7.2].map(n =>
    `Gain ${n}% of base Attack and lose ${n}% of base Health.`)],
  ["recoil", [[30, 5], [45, 7.5], [60, 10]].map(([attack, loss]) =>
    `+${attack}% Attack on Specials. Each SP1 or SP2 costs ${loss}% Health.`)],
  ["liquid-courage", [10, 20, 30].map(n => `+${n}% Attack. A permanent Poison Debuff drains 0.6% Health per second.`)],
  ["double-edge", [[10, 10, 8], [20, 15, 12], [30, 20, 16]].map(([attack, loss, duration]) =>
    `+${attack}% Attack. A Bleed Debuff costs up to ${loss}% Health over ${duration}s.`)],
  ["despair", [5, 10, 15].map(n => `Each Debuff on the enemy reduces their healing and Regeneration by ${n}%, up to 100%.`)],
  ["deep-wounds", [[0.5, 0.2], [1, 0.4], [1.5, 0.6], [2, 0.8], [2.5, 1]].map(([duration, damage]) =>
    `Your Bleed Debuffs last ${duration}s longer. If you have more Health, they also deal ${damage}% of enemy max Health as instant direct damage.`)],
  ["unfazed", [[17, 150], [22, 225], [30, 300], [40, 375], [55, 450]].map(([chance, rating]) =>
    `When the enemy Evades, gain a ${chance}% chance to go Unstoppable for 1s and stack +${rating} Critical Damage Rating for your next crit.`)],
  ["assassin", [[20, 12], [30, 14], [40, 16], [50, 18], [60, 20]].map(([attack, accuracy]) =>
    `Below 18% enemy Health, gain ${attack}% Attack and cut their defensive Ability Accuracy by ${accuracy}%. If they start below 18%, gain 30% offensive Ability Accuracy too.`)],

  // Defense
  ["vitality", [24, 36, 48, 60, 72, 84, 96, 120, 156].map(n => `+${n} Health.`)],
  ["greater-vitality", greater.map(n => `Gain ${n}% of base Health as bonus Health.`)],
  ["block-proficiency", [200, 400, 600, 800].map(n => `+${n} Block Proficiency.`)],
  ["perfect-block", [1, 2, 3, 4].map(n => `+${n}% Perfect Block Chance. Perfect Blocks prevent all attack damage.`)],
  ["energy-resistance", resistance.map(n => `+${n} Energy Resistance.`)],
  ["physical-resistance", resistance.map(n => `+${n} Physical Resistance.`)],
  ["stand-your-ground", [17, 20, 25, 33, 50].map(n =>
    `${n}% chance to keep blocking a Heavy Attack unless the enemy is Unblockable.`)],
  ["salve", [1, 2, 4].map(n => `Heal ${n} Health twice per second for 60s. Excludes Robots.`)],
  ["recovery", [5, 10, 15].map(n => `Regeneration Buffs and Passives restore ${n}% more Health.`)],
  ["collar-tech", [4, 6, 9, 13, 18].map(n => `Tech champions reduce enemy Combat Power Rate by ${n}%.`)],
  ["serum-science", [60, 120, 240, 480, 960].map(n => `Science champions gain ${n} Energy Resistance.`)],
  ["willpower", [[0.5, 65], [0.6, 100], [0.7, 135]].map(([health, armor]) =>
    `Each unique Debuff on you grants +${armor} Armor Rating and heals ${health}% Health per second. Excludes Robots.`)],
  ["coagulate", [10, 20, 30].map(n => `Take ${n}% less damage from Bleed Debuffs and Passives.`)],
  ["suture", [10, 15, 20].map(n => `Bleed Debuffs on you expire ${n}% sooner.`)],
  ["inequity", [2, 4, 6].map(n => `Each Debuff on the enemy reduces their Attack by ${n}%, up to 36%.`)],
  ["resonate", [[16, 7], [17, 10], [18, 13]].map(([chance, reduction]) =>
    `Physical contact attacks have a ${chance}% chance to inflict Weakness, reducing Attack by ${reduction}% for 7s. Does not stack.`)],

  // Proficiencies
  ["wisdom", [10, 20, 30].map(n => `+${n} XP per Summoner XP reward.`)],
  ["intelligence", [4, 8, 12, 16, 20].map(n => `+${n}% Summoner XP from rewards.`)],
  ["pittance", [1, 2, 3].map(n => `+${n} Gold per Gold reward.`)],
  ["prosperity", [0.4, 1.2, 2].map(n => `+${n}% Gold from rewards.`)],
  ["limber", [8, 16, 24, 32, 48].map(n => `Stun Debuffs on you expire ${n}% sooner.`)],
  ["dexterity", [[250, 0.2], [600, 0.4], [950, 0.7]].map(([rating, duration]) =>
    `Dodge back to avoid hits. A successful dodge grants +${rating} Precision until ${duration}s after your next hit.`)],
  ["parry", [[15, 0.5], [20, 0.7], [25, 1]].map(([reduction, extra]) =>
    `Well-timed Blocks cut damage by an extra ${reduction}%. Against basic contact hits, stun for 1s plus up to ${extra}s from Perfect Block Chance.`)],
  ["petrify", [10, 20, 30].map(n =>
    `A Stun Debuff reduces enemy Regeneration Rate and Power from landing or taking hits by up to ${n}%.`)],
  ["pacify", [10, 20, 30].map(n => `A Stun Debuff reduces enemy Ability Accuracy by ${n}% while active.`)],
  ["stupefy", [0.1, 0.3, 0.5].map(n => `Your Stun Debuffs last ${n}s longer.`)],
  ["mystic-dispersion", [2, 3, 5, 8, 12].map(n => `Mystic champions gain ${n}% Power when an enemy Buff expires or is Nullified.`)],
  ["cosmic-awareness", [2.5, 5, 10, 20, 40].map(n => `Cosmic champions weaken enemy Armor Up Buffs by ${n}%.`)],
  ["detect-cosmic", detect("Cosmic")],
  ["detect-skill", detect("Skill")],
  ["detect-mutant", detect("Mutant")],
  ["detect-tech", detect("Tech")],
  ["detect-science", detect("Science")],
  ["detect-mystic", detect("Mystic")],
  ["scouter-lens", [1, 2, 3].map(steps =>
    `You and your allies see enemy Hero and Star Ratings within ${steps} ${steps === 1 ? "step" : "steps"}.`)],
]);

export function masteryEffect(id: string, rank: number): string {
  return effects.get(id)?.[rank - 1] ?? "";
}

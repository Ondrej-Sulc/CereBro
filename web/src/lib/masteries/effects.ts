// Rank values from the same Kabam Mastery Builder snapshot as catalog.ts.
// Keep non-linear progressions explicit. Array index 0 always represents rank 1.
const greater = [1.6, 2, 2.4, 2.8, 3.6, 4.4, 5.2, 6.4, 8];
const resistance = [40, 80, 120, 160];

type Effect = readonly (string | { value: string; cost: boolean })[];
const benefit = (value: string | number) => ({ value: String(value), cost: false });
const cost = (value: string) => ({ value, cost: true });

function detect(enemyClass: string) {
  return [1, 2, 3].map(steps =>
    [`You and your allies see the class of ${enemyClass} enemies within `, benefit(steps), ` ${steps === 1 ? "step" : "steps"}.`]);
}

const effects = new Map<string, readonly Effect[]>([
  // Offense
  ["strength", [6, 9, 12, 15, 18, 21, 24, 27, 33].map(n => [benefit("+" + n), " Attack."])],
  ["greater-strength", greater.map(n => ["Gain ", benefit(n + "%"), " of base Attack as bonus Attack."])],
  ["courage", [10, 15, 20].map(n => ["Gain ", benefit(n + "%"), " Attack when attacking below 50% Health."])],
  ["pierce", [5, 10, 15].map(n => ["Critical Hits ignore an extra ", benefit(n + "%"), " of Armor and Resistances."])],
  ["lesser-cruelty", [30, 60, 90, 120, 150].map(n => [benefit("+" + n), " Critical Damage Rating."])],
  ["lesser-precision", [25, 50, 75, 100, 125].map(n => [benefit("+" + n), " Critical Rating."])],
  ["cruelty", [95, 190, 285, 380, 475].map(n => [benefit("+" + n), " Critical Damage Rating."])],
  ["precision", [85, 170, 255, 340, 425].map(n => [benefit("+" + n), " Critical Rating."])],
  ["extended-fury", [0.2, 0.4, 0.6, 0.8].map(n => ["Fury Buffs last ", benefit(n + "s"), " longer."])],
  ["enhanced-fury", [2, 4, 6, 8].map(n => ["Fury Buffs are ", benefit(n + "%"), " stronger."])],
  ["pure-skill", [4, 8, 16, 32, 64].map(n =>
    ["Skill champions’ Critical Hits ignore an extra ", benefit(n + "%"), " of Armor and Resistances."])],
  ["mutagenesis", [0.5, 1, 1.5, 2, 2.5].map(n => ["Bleed Debuffs on Mutant champions expire ", benefit(n + "s"), " sooner."])],
  ["glass-cannon", [2.4, 4.8, 7.2].map(n =>
    ["Gain ", benefit(n + "%"), " of base Attack and lose ", cost(n + "%"), " of base Health."])],
  ["recoil", [[30, 5], [45, 7.5], [60, 10]].map(([attack, loss]) =>
    [benefit("+" + attack + "%"), " Attack on Specials. Each SP1 or SP2 costs ", cost(loss + "%"), " Health."])],
  ["liquid-courage", [10, 20, 30].map(n => [benefit("+" + n + "%"), " Attack. A permanent Poison Debuff drains 0.6% Health per second."])],
  ["double-edge", [[10, 10, 8], [20, 15, 12], [30, 20, 16]].map(([attack, loss, duration]) =>
    [benefit("+" + attack + "%"), " Attack. A Bleed Debuff costs up to ", cost(loss + "%"), " Health over ", cost(duration + "s"), "."])],
  ["despair", [5, 10, 15].map(n => ["Each Debuff on the enemy reduces their healing and Regeneration by ", benefit(n + "%"), ", up to 100%."])],
  ["deep-wounds", [[0.5, 0.2], [1, 0.4], [1.5, 0.6], [2, 0.8], [2.5, 1]].map(([duration, damage]) =>
    ["Your Bleed Debuffs last ", benefit(duration + "s"), " longer. If you have more Health, they also deal ", benefit(damage + "%"), " of enemy max Health as instant direct damage."])],
  ["unfazed", [[17, 150], [22, 225], [30, 300], [40, 375], [55, 450]].map(([chance, rating]) =>
    ["When the enemy Evades, gain a ", benefit(chance + "%"), " chance to go Unstoppable for 1s and stack ", benefit("+" + rating), " Critical Damage Rating for your next crit."])],
  ["assassin", [[20, 12], [30, 14], [40, 16], [50, 18], [60, 20]].map(([attack, accuracy]) =>
    ["Below 18% enemy Health, gain ", benefit(attack + "%"), " Attack and cut their defensive Ability Accuracy by ", benefit(accuracy + "%"), ". If they start below 18%, gain 30% offensive Ability Accuracy too."])],

  // Defense
  ["vitality", [24, 36, 48, 60, 72, 84, 96, 120, 156].map(n => [benefit("+" + n), " Health."])],
  ["greater-vitality", greater.map(n => ["Gain ", benefit(n + "%"), " of base Health as bonus Health."])],
  ["block-proficiency", [200, 400, 600, 800].map(n => [benefit("+" + n), " Block Proficiency."])],
  ["perfect-block", [1, 2, 3, 4].map(n => [benefit("+" + n + "%"), " Perfect Block Chance. Perfect Blocks prevent all attack damage."])],
  ["energy-resistance", resistance.map(n => [benefit("+" + n), " Energy Resistance."])],
  ["physical-resistance", resistance.map(n => [benefit("+" + n), " Physical Resistance."])],
  ["stand-your-ground", [17, 20, 25, 33, 50].map(n =>
    [benefit(n + "%"), " chance to keep blocking a Heavy Attack unless the enemy is Unblockable."])],
  ["salve", [1, 2, 4].map(n => ["Heal ", benefit(n), " Health twice per second for 60s. Excludes Robots."])],
  ["recovery", [5, 10, 15].map(n => ["Regeneration Buffs and Passives restore ", benefit(n + "%"), " more Health."])],
  ["collar-tech", [4, 6, 9, 13, 18].map(n => ["Tech champions reduce enemy Combat Power Rate by ", benefit(n + "%"), "."])],
  ["serum-science", [60, 120, 240, 480, 960].map(n => ["Science champions gain ", benefit(n), " Energy Resistance."])],
  ["willpower", [[0.5, 65], [0.6, 100], [0.7, 135]].map(([health, armor]) =>
    ["Each unique Debuff on you grants ", benefit("+" + armor), " Armor Rating and heals ", benefit(health + "%"), " Health per second. Excludes Robots."])],
  ["coagulate", [10, 20, 30].map(n => ["Take ", benefit(n + "%"), " less damage from Bleed Debuffs and Passives."])],
  ["suture", [10, 15, 20].map(n => ["Bleed Debuffs on you expire ", benefit(n + "%"), " sooner."])],
  ["inequity", [2, 4, 6].map(n => ["Each Debuff on the enemy reduces their Attack by ", benefit(n + "%"), ", up to 36%."])],
  ["resonate", [[16, 7], [17, 10], [18, 13]].map(([chance, reduction]) =>
    ["Physical contact attacks have a ", benefit(chance + "%"), " chance to inflict Weakness, reducing Attack by ", benefit(reduction + "%"), " for 7s. Does not stack."])],

  // Proficiencies
  ["wisdom", [10, 20, 30].map(n => [benefit("+" + n), " XP per Summoner XP reward."])],
  ["intelligence", [4, 8, 12, 16, 20].map(n => [benefit("+" + n + "%"), " Summoner XP from rewards."])],
  ["pittance", [1, 2, 3].map(n => [benefit("+" + n), " Gold per Gold reward."])],
  ["prosperity", [0.4, 1.2, 2].map(n => [benefit("+" + n + "%"), " Gold from rewards."])],
  ["limber", [8, 16, 24, 32, 48].map(n => ["Stun Debuffs on you expire ", benefit(n + "%"), " sooner."])],
  ["dexterity", [[250, 0.2], [600, 0.4], [950, 0.7]].map(([rating, duration]) =>
    ["Dodge back to avoid hits. A successful dodge grants ", benefit("+" + rating), " Precision until ", benefit(duration + "s"), " after your next hit."])],
  ["parry", [[15, 0.5], [20, 0.7], [25, 1]].map(([reduction, extra]) =>
    ["Well-timed Blocks cut damage by an extra ", benefit(reduction + "%"), ". Against basic contact hits, stun for 1s plus up to ", benefit(extra + "s"), " from Perfect Block Chance."])],
  ["petrify", [10, 20, 30].map(n =>
    ["A Stun Debuff reduces enemy Regeneration Rate and Power from landing or taking hits by up to ", benefit(n + "%"), "."])],
  ["pacify", [10, 20, 30].map(n => ["A Stun Debuff reduces enemy Ability Accuracy by ", benefit(n + "%"), " while active."])],
  ["stupefy", [0.1, 0.3, 0.5].map(n => ["Your Stun Debuffs last ", benefit(n + "s"), " longer."])],
  ["mystic-dispersion", [2, 3, 5, 8, 12].map(n => ["Mystic champions gain ", benefit(n + "%"), " Power when an enemy Buff expires or is Nullified."])],
  ["cosmic-awareness", [2.5, 5, 10, 20, 40].map(n => ["Cosmic champions weaken enemy Armor Up Buffs by ", benefit(n + "%"), "."])],
  ["detect-cosmic", detect("Cosmic")],
  ["detect-skill", detect("Skill")],
  ["detect-mutant", detect("Mutant")],
  ["detect-tech", detect("Tech")],
  ["detect-science", detect("Science")],
  ["detect-mystic", detect("Mystic")],
  ["scouter-lens", [1, 2, 3].map(steps =>
    ["You and your allies see enemy Hero and Star Ratings within ", benefit(steps), ` ${steps === 1 ? "step" : "steps"}.`])],
]);

export function masteryEffectParts(id: string, rank: number): Effect {
  return effects.get(id)?.[rank - 1] ?? [];
}

export function masteryEffect(id: string, rank: number): string {
  return masteryEffectParts(id, rank).map(part => typeof part === "string" ? part : part.value).join("");
}

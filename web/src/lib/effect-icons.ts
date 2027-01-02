import { effectMotifs } from "./effect-motifs";
import { gameIconSourceUrl } from "./game-icon-url";
import { exactEffectIcon } from "./native-effect-icons";

export type EffectIconInput = {
  name: string;
  override?: EffectIconOverride | null;
  iconUrl?: string | null;
  kind?: "ability" | "immunity" | "resistance" | "category";
  categories?: readonly string[];
};

const categories = [
  "Ability Accuracy Reduction", "Auto-Block Counters", "Buff Control (Opponent)",
  "Damage Over Time (DoT)", "Death Counters", "Debuff Control (Self)", "Evasion Counters",
  "Miss Counters", "Power Control (Opponent)", "Power Control (Self)", "Regeneration (Self)",
  "Regeneration Control (Opponent)", "Unblockable Counters", "Unstoppable Counters",
] as const;

const motifSymbols = Object.keys(effectMotifs) as (keyof typeof effectMotifs)[];
const mechanics = [
  "charge", "stack", "timer", "form", "burst", "pause", "refresh", "non-contact",
  "combo", "damage", "reverse", "critical", "buff", "debuff", "attack", "armor", "health", "resist",
  "dexterity", "inequity", "limber", "salve", "stand-your-ground", "push",
  ...motifSymbols,
] as const;
type Mechanic = typeof mechanics[number];
export type EffectIconSymbol = typeof categories[number] | Mechanic | "generic";
export const effectIconSymbols: readonly EffectIconSymbol[] = [...categories, ...mechanics];
type Modifier = "up" | "down" | "slash" | "remove" | "duration";
export type EffectIconOverride =
  | { symbol: EffectIconSymbol; modifier?: Modifier }
  | { url: string; modifier?: Modifier };
export type EffectIcon = {
  url?: string;
  baseColor?: string;
  symbol?: EffectIconSymbol;
  modifier?: Modifier | "immunity" | "resistance";
  source: "override" | "recorded" | "native" | "alias" | "related" | "category" | "mechanic" | "generic";
};

// Presentation only. Pin reviewed parent files and colors from /glossary and /api/champions/quest-effects.
// Never construct an asset path from an effect name or use these groups for matching.
const artwork = new Map<string, EffectIcon>();
type GlyphNames = Partial<Record<"alias" | "related" | Modifier | "resistance", string[]>>;
function glyph(url: string | null, names: GlyphNames, baseColor?: string) {
  if (!url) throw new Error("Invalid effect glyph path");
  for (const name of names.alias ?? []) artwork.set(name, { url, source: "alias" });
  const related: EffectIcon = { url, source: "related", baseColor };
  for (const name of names.related ?? []) artwork.set(name, related);
  for (const modifier of ["up", "down", "slash", "remove", "duration", "resistance"] as const) {
    for (const name of names[modifier] ?? []) artwork.set(name, { ...related, modifier });
  }
}
const glossary = (file: string) => gameIconSourceUrl("glossary-icons", file);
const game = (file: string) => gameIconSourceUrl("game-effect-icons", file);
const debuffRed = "#f71817";

glyph(glossary("guaranteed_crit.svg"), {
  alias: ["Guaranteed Critical", "Guaranteed Critical Hit", "Guaranteed Critical Hits"],
});
glyph(glossary("armor_shattered.svg"), { alias: ["Armor Shattered", "Armor Shatter"] });
glyph(glossary("phys_res.svg"), { alias: ["Physical Resistance", "Physical Resist"] });
glyph(game("critical_resistance-70b0c8867957bc5d.svg"), { alias: ["Critical Resistance", "Crit Resistance"] });
glyph(game("energy_resist-a10d077570e60b86.svg"), {
  alias: ["Energy Resist"], related: ["Energy Resistance"], down: ["Energy Resistance Reduction"],
});
glyph(glossary("bleed.svg"), {
  alias: ["Bleed"], related: ["Instant Bleed", "Critical Bleed"],
  down: ["Bleed Ability Accuracy Reduction", "Bleed Duration Reduction"], resistance: ["Bleed Resistance"],
}, debuffRed);
glyph(glossary("poison.svg"), {
  alias: ["Poison"], duration: ["Poison Duration"], resistance: ["Poison Resistance"],
}, debuffRed);
glyph(glossary("incinerate.svg"), {
  alias: ["Incinerate"], duration: ["Incinerate Duration"], resistance: ["Incinerate Resistance"],
}, debuffRed);
glyph(glossary("inexorable.svg"), { alias: ["Inexorable"], down: ["Inexorable Duration Reduction"] }, "#16952f");
glyph(glossary("daunted.svg"), { alias: ["Daunted"], down: ["Daunted Duration Reduction"] }, debuffRed);
glyph(glossary("degen.svg"), {
  alias: ["Degeneration"], related: ["Degeneration Vulnerability"], resistance: ["Degeneration Resistance"],
}, debuffRed);
glyph(glossary("coldsnap.svg"), { alias: ["Coldsnap"], resistance: ["Coldsnap Resistance"] }, debuffRed);
glyph(glossary("shock.svg"), {
  alias: ["Shock"], down: ["Shock Duration Reduction"], resistance: ["Shock Resist", "Shock Resistance"],
}, debuffRed);
glyph(glossary("slow.svg"), { alias: ["Slow"], down: ["Slow Duration Reduction"] }, debuffRed);
glyph(glossary("wither.svg"), { alias: ["Wither"], related: ["Severe Wither"] }, debuffRed);
glyph(glossary("disintegrate.svg"), {
  alias: ["Disintegrate"], related: ["Disintegration", "Disintegration Vulnerability"],
});
glyph(glossary("plasma.svg"), { alias: ["Plasma"], related: ["Plasma Build Up", "Plasma Build Up Damage"] });
glyph(glossary("rupture.svg"), {
  alias: ["Rupture"], related: ["Rupture Counter", "Critical Rupture"], down: ["Rupture Duration Reduction"],
}, debuffRed);
glyph(glossary("combat_adrenaline.svg"), { alias: ["Combat Adrenaline"], up: ["Adrenaline Gain"] });
glyph(glossary("sleep.svg"), { alias: ["Sleep"], related: ["Encroaching Sleep"] });
glyph(glossary("rage.svg"), { alias: ["Rage"], related: ["Gamma Rage", "Klyntar Rage", "Primal Rage", "Superior Rage"] });
glyph(glossary("true_sense.svg"), { alias: ["True Sense"], slash: ["Prevent True Sense"] });
glyph(glossary("undermine.svg"), { alias: ["Undermine"], slash: ["Prevent Undermine"] });
glyph(glossary("untouchable.svg"), { alias: ["Untouchable"], slash: ["Untouchable Disable"] });
glyph(glossary("armor_break.svg"), {
  alias: ["Armor Break"], down: ["Armor Break Potency Reduction", "Armor Break Duration Reduction"],
}, debuffRed);
glyph(glossary("armor_up.svg"), {
  alias: ["Armor Up"], down: ["Armor Up Ability Accuracy Reduction", "Armor Up Duration and Potency Reduction"],
}, "#00e4ff");
glyph(glossary("disorient.svg"), { alias: ["Disorient"], down: ["Disorient Ability Accuracy Reduction"] });
glyph(glossary("fateseal.svg"), { alias: ["Fate Seal"], resistance: ["Fate Seal Resistance"] }, debuffRed);
glyph(glossary("nullify.svg"), {
  alias: ["Nullify"], down: ["Nullify Ability Accuracy Reduction"], resistance: ["Nullify Resistance"],
});
glyph(glossary("purify.svg"), { alias: ["Purify"], down: ["Purify Ability Accuracy Reduction"] });
glyph(glossary("stagger.svg"), { alias: ["Stagger"], down: ["Stagger Ability Accuracy Reduction"] });
glyph(game("perfect_block-5145ffeff1f2a5f3.svg"), { alias: ["Perfect Block"], slash: ["Ignore Perfect Block"] });
glyph(game("block_proficiency-5145ffeff1f2a5f3.svg"), {
  alias: ["Block Proficiency"], slash: ["Ignore Block Damage Reduction"],
});
glyph(glossary("ability_accuracy.svg"), {
  alias: ["Ability Accuracy"], related: ["Ability Accuracy Modification", "Offensive Ability Accuracy"],
  up: ["Increased Ability Accuracy"],
  down: ["Ability Accuracy Reduction", "Reduce Ability Accuracy", "Defensive Ability Accuracy Reduction",
    "Offensive Ability Accuracy Reduction", "Instant Damaging Effects Ability Accuracy Reduction",
    "True Effect Ability Accuracy Reduction"],
});
glyph(glossary("power_gain.svg"), {
  alias: ["Power Gain"], related: ["Gain Power"], down: ["Power Gain Reduction"],
});
glyph(glossary("combat_power_rate.svg"), {
  alias: ["Combat Power Rate"],
  related: ["Combat Power Rate Modification", "Offensive Combat Power Rate", "Combat Power Rate Reduction Cap"],
  down: ["Combat Power Rate Reduction", "Defensive Combat Power Rate Reduction"],
});
glyph(glossary("ability_power_rate.svg"), {
  alias: ["Ability Power Rate"], related: ["Ability Power Rate Reduction Cap"], down: ["Ability Power Rate Reduction"],
});
glyph(game("power_rate-7ef1de10250ece3e.svg"), {
  alias: ["Power Rate"], down: ["Power Rate Reduction", "Power Rate Ability Accuracy Reduction"],
});
glyph(glossary("regeneration.svg"), {
  alias: ["Regeneration"], related: ["Regeneration Rate Modification"],
  down: ["Regeneration Rate Reduction"], remove: ["Regeneration Removal"],
  slash: ["Block Regeneration", "Regeneration Prevention"],
}, "#00e13f");
glyph(glossary("evade.svg"), {
  alias: ["Evade", "Evasion"], slash: ["Cannot be Evaded", "Cannot Evade"], down: ["Evade Ability Accuracy Reduction"],
});
glyph(game("miss-36181d7a21c4364a.svg"), { alias: ["Miss"], slash: ["Cannot Miss"] });
glyph(game("auto_block-b0cb207cee27aa80.svg"), {
  alias: ["Auto-Block"], slash: ["Cannot be Auto-Blocked"], down: ["Auto-Block Reduction"],
});
glyph(glossary("unblockable.svg"), {
  alias: ["Unblockable"], slash: ["Ignore Unblockable"], down: ["Unblockable Ability Accuracy Reduction"],
  remove: ["Remove Unblockable"],
});
glyph(glossary("unstoppable.svg"), {
  alias: ["Unstoppable"], slash: ["Ignore Unstoppable"], down: ["Unstoppable Duration Reduction"],
  remove: ["Remove Unstoppable"],
}, "#ffb500");
glyph(glossary("stun.svg"), {
  alias: ["Stun"], duration: ["Stun Duration Modification"],
  down: ["Stun Duration Reduction", "Stun Ability Accuracy Reduction"], remove: ["Remove Stun"],
}, debuffRed);
glyph(glossary("heal_block.svg"), {
  alias: ["Heal Block"], remove: ["Remove Heal Block"], down: ["Heal Block Duration Reduction"],
}, debuffRed);
glyph(glossary("prowess.svg"), { alias: ["Prowess"], remove: ["Remove Prowess"] });
glyph(glossary("parry.svg"), { alias: ["Parry"], related: ["Parry Non-Contact"] });
glyph(glossary("special_echo.svg"), { alias: ["Special Echo"], related: ["Special Echo Ability"] }, "#00e4ff");
glyph(glossary("special_lock.svg"), {
  alias: ["Special Lock"], related: ["Special 3 Lock"], down: ["Special Lock Duration Reduction"],
}, debuffRed);
glyph(glossary("power_burn.svg"), {
  alias: ["Power Burn"], related: ["Power Burn Damage"], resistance: ["Power Burn Resistance"],
}, debuffRed);
glyph(glossary("power_lock.svg"), {
  alias: ["Power Lock"], down: ["Power Lock Duration Reduction"], resistance: ["Power Lock Resistance"],
}, debuffRed);
glyph(glossary("power_drain.svg"), { alias: ["Power Drain"], resistance: ["Power Drain Resistance"] }, debuffRed);
glyph(glossary("power_steal.svg"), { alias: ["Power Steal"], resistance: ["Power Steal Resistance"] }, debuffRed);
glyph(glossary("power_sting.svg"), { alias: ["Power Sting"], down: ["Power Sting Potency Reduction"] }, debuffRed);

function mechanic(symbol: Mechanic, names: string[], modifier?: Modifier) {
  for (const name of names) artwork.set(name, { source: "mechanic", symbol, modifier });
}
mechanic("burst", ["Burst Damage", "Detonate"]);
mechanic("pause", ["Pause Debuffs", "Debuff Pause"]);
mechanic("refresh", ["Refresh Effects", "Refresh Debuffs", "Debuff Refresh"]);
mechanic("non-contact", ["Non-Contact Attacks"]);
mechanic("combo", ["Gain Combo"], "up");
mechanic("combo", ["Dancing Blades"]);
mechanic("combo", ["Combo Meter Reduction"], "down");
mechanic("reverse", ["Reverse Controls", "Reversed Controls", "Combo Inversion"]);
mechanic("damage", ["Ignore Damage"], "slash");
mechanic("damage", ["Reduce Damage"], "down");
mechanic("damage", ["Reflect Damage"]);
mechanic("critical", ["Critical Rating", "Critical Hits Through Block", "Crit Through Block"]);
mechanic("critical", ["Cannot Crit"], "slash");
mechanic("critical", ["Critical Damage Reduction", "Critical Damage Rating Reduction", "Critical Penetration Reduction"], "down");
mechanic("buff", ["Buffs", "Buff Potency Modification", "Buff Copy", "Copy Buffs", "Steal Buffs"]);
mechanic("buff", ["Buff Duration Reduction"], "down");
mechanic("buff", ["Buff Duration Increase"], "up");
mechanic("buff", ["Prevent Buffs"], "slash");
mechanic("buff", ["Remove Buffs", "Buff Removal"], "remove");
mechanic("debuff", ["Debuffs"]);
mechanic("debuff", ["Debuff Duration Modification"], "duration");
mechanic("debuff", ["Debuff Duration Reduction", "Debuff Potency Reduction"], "down");
mechanic("debuff", ["Remove Debuffs"], "remove");
mechanic("attack", ["Attack Rating", "Counter-Attack"]);
mechanic("attack", ["Attack Gain"], "up");
mechanic("attack", ["Attack Rating Reduction"], "down");
mechanic("armor", ["Armor Rating", "Ablative Shield", "Dormant Armor", "Rock Shield", "Vibranium Armor"]);
mechanic("armor", ["Ignore Armor"], "slash");
mechanic("armor", ["Armor Rating Reduction"], "down");
mechanic("health", ["Gain Health"], "up");
mechanic("health", ["Pure of Heart"]);
mechanic("resist", ["Resistance Reduction"], "down");
mechanic("resist", ["Ignore Resistances"], "slash");
for (const symbol of motifSymbols) mechanic(symbol, effectMotifs[symbol]);
mechanic("dexterity", ["Dexterity Disable"], "slash");
mechanic("inequity", ["Inequity Mastery Disable"], "slash");
mechanic("limber", ["Limber Mastery Disable"], "slash");
mechanic("salve", ["Salve Mastery Disable"], "slash");
mechanic("stand-your-ground", ["Stand Your Ground Disable"], "slash");
mechanic("push", ["Cannot be Pushed"], "slash");
mechanic("inequity", ["Inequity Mastery Effectiveness Reduction"], "down");
mechanic("willpower", ["Willpower Reduction"], "down");
mechanic("power", ["Power Loss"], "down");
mechanic("power", ["Remove Power Control Effects"], "remove");
mechanic("gamble", ["Unlucky"], "slash");
mechanic("pause", ["Cannot be Interrupted"], "slash");

// Only recognize whole mechanic labels at the end of a name. A themed charge
// such as "Evade Charge" should never acquire the Evade glyph by substring.
function mechanicSymbol(name: string): Mechanic | undefined {
  if (/(?:^| )Charges?$/.test(name)) return "charge";
  if (/(?:^| )Stacks?$/.test(name)) return "stack";
  if (/(?:^| )(?:Timers?|Cooldowns?)$/.test(name)) return "timer";
  if (/(?:^| )(?:Forms?|Modes?|Stances?)$/.test(name)) return "form";
}

function categoryIcon(name?: string): EffectIcon {
  const symbol = categories.find(category => category === name);
  return symbol ? { symbol, source: "category" } : { symbol: "generic", source: "generic" };
}

function baseIcon({ name, iconUrl, kind, categories, override }: EffectIconInput): EffectIcon {
  if (kind !== "category" && override) return { ...override, source: "override" };
  const url = iconUrl?.trim();
  if (url) return { url, source: "recorded" };
  if (kind === "category") return categoryIcon(name);
  const native = exactEffectIcon(name);
  if (native) return { url: native, source: "native" };
  const reviewed = artwork.get(name);
  if (reviewed) return reviewed;
  const symbol = mechanicSymbol(name);
  if (symbol) return { symbol, source: "mechanic" };
  return categoryIcon(categories?.length === 1 ? categories[0] : undefined);
}

export function resolveEffectIcon(input: EffectIconInput): EffectIcon {
  const icon = baseIcon(input);
  const { kind } = input;
  return kind === "immunity" || kind === "resistance" ? { ...icon, modifier: kind } : icon;
}

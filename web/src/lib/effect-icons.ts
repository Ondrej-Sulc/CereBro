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
  "Regeneration Control (Opponent)", "Unstoppable Counters",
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
  symbol?: EffectIconSymbol;
  modifier?: Modifier | "immunity" | "resistance";
  source: "override" | "recorded" | "native" | "alias" | "related" | "category" | "mechanic" | "generic";
};

// Presentation only. Pin the reviewed parent filenames from /api/champions/quest-effects.
// Never construct an asset path from an effect name or use these groups for matching.
const artwork = new Map<string, EffectIcon>();
function glyph(url: string | null, names: Partial<Record<"alias" | "related" | Modifier, string[]>>) {
  if (!url) throw new Error("Invalid effect glyph path");
  for (const name of names.alias ?? []) artwork.set(name, { url, source: "alias" });
  for (const name of names.related ?? []) artwork.set(name, { url, source: "related" });
  for (const modifier of ["up", "down", "slash", "remove", "duration"] as const) {
    for (const name of names[modifier] ?? []) artwork.set(name, { url, modifier, source: "related" });
  }
}
const glossary = (file: string) => gameIconSourceUrl("glossary-icons", file);
const game = (file: string) => gameIconSourceUrl("game-effect-icons", file);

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
  alias: ["Bleed"], related: ["Instant Bleed", "Critical Bleed"], down: ["Bleed Ability Accuracy Reduction"],
});
glyph(glossary("poison.svg"), { alias: ["Poison"], duration: ["Poison Duration"] });
glyph(glossary("incinerate.svg"), { alias: ["Incinerate"], duration: ["Incinerate Duration"] });
glyph(glossary("inexorable.svg"), { alias: ["Inexorable"], down: ["Inexorable Duration Reduction"] });
glyph(glossary("daunted.svg"), { alias: ["Daunted"], down: ["Daunted Duration Reduction"] });
glyph(glossary("degen.svg"), { alias: ["Degeneration"], related: ["Degeneration Vulnerability"] });
glyph(glossary("disintegrate.svg"), {
  alias: ["Disintegrate"], related: ["Disintegration", "Disintegration Vulnerability"],
});
glyph(glossary("plasma.svg"), { alias: ["Plasma"], related: ["Plasma Build Up", "Plasma Build Up Damage"] });
glyph(glossary("rupture.svg"), { alias: ["Rupture"], related: ["Rupture Counter"] });
glyph(glossary("combat_adrenaline.svg"), { alias: ["Combat Adrenaline"], up: ["Adrenaline Gain"] });
glyph(glossary("sleep.svg"), { alias: ["Sleep"], related: ["Encroaching Sleep"] });
glyph(glossary("rage.svg"), { alias: ["Rage"], related: ["Gamma Rage", "Klyntar Rage", "Primal Rage", "Superior Rage"] });
glyph(glossary("true_sense.svg"), { alias: ["True Sense"], slash: ["Prevent True Sense"] });
glyph(glossary("undermine.svg"), { alias: ["Undermine"], slash: ["Prevent Undermine"] });
glyph(glossary("untouchable.svg"), { alias: ["Untouchable"], slash: ["Untouchable Disable"] });
glyph(glossary("armor_break.svg"), { alias: ["Armor Break"], down: ["Armor Break Potency Reduction"] });
glyph(glossary("armor_up.svg"), {
  alias: ["Armor Up"], down: ["Armor Up Ability Accuracy Reduction", "Armor Up Duration and Potency Reduction"],
});
glyph(glossary("disorient.svg"), { alias: ["Disorient"], down: ["Disorient Ability Accuracy Reduction"] });
glyph(glossary("nullify.svg"), { alias: ["Nullify"], down: ["Nullify Ability Accuracy Reduction"] });
glyph(glossary("purify.svg"), { alias: ["Purify"], down: ["Purify Ability Accuracy Reduction"] });
glyph(glossary("stagger.svg"), { alias: ["Stagger"], down: ["Stagger Ability Accuracy Reduction"] });
glyph(game("perfect_block-5145ffeff1f2a5f3.svg"), { alias: ["Perfect Block"], slash: ["Ignore Perfect Block"] });
glyph(game("block_proficiency-5145ffeff1f2a5f3.svg"), {
  alias: ["Block Proficiency"], slash: ["Ignore Block Damage Reduction"],
});
glyph(glossary("ability_accuracy.svg"), {
  alias: ["Ability Accuracy"], related: ["Ability Accuracy Modification"], up: ["Increased Ability Accuracy"],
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
  down: ["Regeneration Rate Reduction"], remove: ["Regeneration Removal"], slash: ["Block Regeneration"],
});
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
});
glyph(glossary("stun.svg"), {
  alias: ["Stun"], duration: ["Stun Duration Modification"],
  down: ["Stun Duration Reduction", "Stun Ability Accuracy Reduction"], remove: ["Remove Stun"],
});
glyph(glossary("heal_block.svg"), { alias: ["Heal Block"], remove: ["Remove Heal Block"] });
glyph(glossary("prowess.svg"), { alias: ["Prowess"], remove: ["Remove Prowess"] });
glyph(glossary("parry.svg"), { alias: ["Parry"], related: ["Parry Non-Contact"] });
glyph(glossary("special_lock.svg"), { alias: ["Special Lock"], related: ["Special 3 Lock"] });
glyph(glossary("power_burn.svg"), { alias: ["Power Burn"], related: ["Power Burn Damage"] });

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
mechanic("buff", ["Prevent Buffs"], "slash");
mechanic("buff", ["Remove Buffs", "Buff Removal"], "remove");
mechanic("debuff", ["Debuffs"]);
mechanic("debuff", ["Debuff Duration Modification"], "duration");
mechanic("debuff", ["Debuff Duration Reduction"], "down");
mechanic("debuff", ["Remove Debuffs"], "remove");
mechanic("attack", ["Attack Rating", "Counter-Attack"]);
mechanic("attack", ["Attack Gain"], "up");
mechanic("attack", ["Attack Rating Reduction"], "down");
mechanic("armor", ["Armor Rating", "Ablative Shield", "Dormant Armor", "Rock Shield", "Vibranium Armor"]);
mechanic("armor", ["Ignore Armor"], "slash");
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

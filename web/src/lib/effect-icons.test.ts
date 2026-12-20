import { describe, expect, it } from "vitest";
import { resolveEffectIcon } from "./effect-icons";
import { gameIconMaskUrl } from "./game-icon-url";

describe("effect artwork precedence", () => {
  it("applies explicit overrides ahead of recorded and native icons, excluding category labels", () => {
    const override = { symbol: "power", modifier: "up" } as const;
    expect(resolveEffectIcon({ name: "Cosmic Charge", iconUrl: "/original.svg", override }))
      .toEqual({ source: "override", ...override });
    expect(resolveEffectIcon({ name: "Cosmic Charge", override: { url: "/choice.svg" } }))
      .toEqual({ source: "override", url: "/choice.svg" });
    expect(resolveEffectIcon({ name: "Ability Accuracy Reduction", kind: "category", override }))
      .toEqual({ source: "category", symbol: "Ability Accuracy Reduction" });
    expect(resolveEffectIcon({ name: "Cosmic Charge", kind: "resistance", override }))
      .toEqual({ source: "override", symbol: "power", modifier: "resistance" });
  });

  it("preserves recorded URLs and prefers verified native artwork to mechanic symbols", () => {
    expect(resolveEffectIcon({ name: "Cosmic Charge", iconUrl: "/original.svg" }))
      .toEqual({ source: "recorded", url: "/original.svg" });
    expect(resolveEffectIcon({ name: "Cosmic Charge", iconUrl: null }))
      .toMatchObject({ source: "native", url: expect.stringMatching(/^\/icons\/synergies\//) });
    expect(resolveEffectIcon({ name: "Cannot Miss", iconUrl: "/original.svg" }))
      .toEqual({ source: "recorded", url: "/original.svg" });
  });

  it.each([
    ["Guaranteed Critical Hits", "alias", "glossary-icons/guaranteed_crit.svg"],
    ["Armor Shatter", "alias", "glossary-icons/armor_shattered.svg"],
    ["Physical Resist", "alias", "glossary-icons/phys_res.svg"],
    ["Energy Resistance", "related", "game-effect-icons/energy_resist-a10d077570e60b86.svg"],
    ["Instant Bleed", "related", "glossary-icons/bleed.svg"],
    ["Critical Bleed", "related", "glossary-icons/bleed.svg"],
    ["Gain Power", "related", "glossary-icons/power_gain.svg"],
  ])("pins %s to the reviewed parent asset", (name, source, path) => {
    const icon = resolveEffectIcon({ name });
    expect(icon.source).toBe(source);
    expect(gameIconMaskUrl(icon.url ?? "")).toBe("/api/game-icons/" + path);
    expect(icon.modifier).toBeUndefined();
  });

  it.each([
    ["Power Gain Reduction", "Power Gain", "down"],
    ["Increased Ability Accuracy", "Ability Accuracy", "up"],
    ["Defensive Ability Accuracy Reduction", "Ability Accuracy", "down"],
    ["Cannot be Evaded", "Evade", "slash"],
    ["Cannot Miss", "Miss", "slash"],
    ["Remove Stun", "Stun", "remove"],
    ["Poison Duration", "Poison", "duration"],
    ["Incinerate Duration", "Incinerate", "duration"],
    ["Inexorable Duration Reduction", "Inexorable", "down"],
    ["Prevent True Sense", "True Sense", "slash"],
    ["Ignore Perfect Block", "Perfect Block", "slash"],
  ])("decorates %s without changing its parent", (name, parent, modifier) => {
    const { url } = resolveEffectIcon({ name: parent });
    expect(url).toBeTruthy();
    expect(resolveEffectIcon({ name })).toEqual({ source: "related", url, modifier });
    expect(resolveEffectIcon({ name: parent }).modifier).toBeUndefined();
  });

  it.each(["immunity", "resistance"] as const)("keeps %s on every artwork source", kind => {
    expect(resolveEffectIcon({ name: "Poison", kind, iconUrl: "/poison.svg" }))
      .toEqual({ source: "recorded", url: "/poison.svg", modifier: kind });
    expect(resolveEffectIcon({ name: "Poison", kind }))
      .toMatchObject({ url: expect.stringMatching(/\/poison\.svg$/), modifier: kind });
    expect(resolveEffectIcon({ name: "Ability Accuracy Reduction", kind }))
      .toMatchObject({ source: "related", modifier: kind });
    expect(resolveEffectIcon({ name: "Unknown", kind }))
      .toEqual({ symbol: "generic", source: "generic", modifier: kind });
  });
});

describe("effect symbols", () => {
  it.each([
    ["Dexterity Disable", "dexterity", "slash"],
    ["Inequity Mastery Disable", "inequity", "slash"],
    ["Inequity Mastery Effectiveness Reduction", "inequity", "down"],
    ["Limber Mastery Disable", "limber", "slash"],
    ["Salve Mastery Disable", "salve", "slash"],
    ["Stand Your Ground Disable", "stand-your-ground", "slash"],
    ["Willpower Reduction", "willpower", "down"],
  ])("marks the mastery change in %s", (name, symbol, modifier) => {
    expect(resolveEffectIcon({ name })).toEqual({ source: "mechanic", symbol, modifier });
  });

  it.each([
    ["Curse of the Web", "curse"], ["Blessing of the Web", "blessing"], ["Webbing", "web"],
    ["Arc Reactor", "arc-reactor"], ["Pym Particles", "pym-particles"], ["Digi-Cloak", "cloak"],
    ["Aura of Iron", "aura"], ["Toxic Aura", "aura"], ["Lock On", "lock-on"], ["Lock-On", "lock-on"],
  ])("binds the reviewed motif for %s", (name, symbol) => {
    expect(resolveEffectIcon({ name })).toMatchObject({ source: "mechanic", symbol });
  });

  it("keeps all 13 category symbols distinct, including names shared with abilities", () => {
    for (const name of [
      "Ability Accuracy Reduction", "Auto-Block Counters", "Buff Control (Opponent)", "Damage Over Time (DoT)",
      "Death Counters", "Debuff Control (Self)", "Evasion Counters", "Miss Counters", "Power Control (Opponent)",
      "Power Control (Self)", "Regeneration (Self)", "Regeneration Control (Opponent)", "Unstoppable Counters",
    ]) {
      expect(resolveEffectIcon({ name, kind: "category" })).toEqual({ source: "category", symbol: name });
    }
    expect(resolveEffectIcon({ name: "Ability Accuracy Reduction" })).toMatchObject({ source: "related", modifier: "down" });
  });

  it("uses only an unambiguous known membership", () => {
    const name = "Uncatalogued";
    const symbol = "Miss Counters";
    expect(resolveEffectIcon({ name, categories: [symbol] })).toEqual({ source: "category", symbol });
    for (const categories of [[symbol, "Death Counters"], ["New Category"], []]) {
      expect(resolveEffectIcon({ name, categories })).toEqual({ source: "generic", symbol: "generic" });
    }
  });

  it.each([
    ["Evade Charge", "charge"], ["Rock Stacks", "stack"], ["Combo Timer", "timer"], ["Diamond Form", "form"],
    ["Burst Damage", "burst"], ["Pause Debuffs", "pause"], ["Debuff Pause", "pause"],
    ["Refresh Debuffs", "refresh"], ["Debuff Refresh", "refresh"], ["Refresh Effects", "refresh"],
    ["Reversed Controls", "reverse"], ["Non-Contact Attacks", "non-contact"],
  ])("prefers the specific mechanic for %s", (name, symbol) => {
    expect(resolveEffectIcon({ name, categories: ["Miss Counters"] })).toMatchObject({ source: "mechanic", symbol });
  });

  it("avoids fuzzy matches and substring guesses", () => {
    for (const name of ["genesis", "critical bleed", "Remove Stun Resistance", "Hypercharge", "Stacking", "Digi Cloak"]) {
      expect(resolveEffectIcon({ name })).toEqual({ source: "generic", symbol: "generic" });
    }
  });

  it("covers the missing artwork shared by at least ten champions in the public index", () => {
    for (const name of [
      "Ability Accuracy Reduction", "Ability Power Rate Reduction", "Burst Damage", "Cannot be Evaded", "Cannot Crit",
      "Cannot Miss", "Combat Power Rate Reduction", "Critical Hits Through Block", "Debuff Pause", "Debuff Refresh",
      "Defensive Ability Accuracy Reduction", "Defensive Combat Power Rate Reduction", "Energy Resistance", "Gain Combo",
      "Gain Health", "Gain Power", "Guaranteed Critical Hits", "Ignore Damage", "Ignore Unblockable",
      "Increased Ability Accuracy", "Non-Contact Attacks", "Parry Non-Contact", "Pause Debuffs", "Persistent Charge",
      "Refresh Debuffs", "Refresh Effects", "Regeneration Rate Reduction",
    ]) {
      expect(resolveEffectIcon({ name }).source, name).not.toBe("generic");
    }
    for (const name of ["Ability Accuracy Modification", "Ability Accuracy Reduction", "Reversed Controls"]) {
      expect(resolveEffectIcon({ name, kind: "immunity" }).source, name).not.toBe("generic");
    }
  });
});

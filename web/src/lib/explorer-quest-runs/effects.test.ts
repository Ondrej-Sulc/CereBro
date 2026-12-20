import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { overviewSourceHash } from "@cerebro/core/domain/champion-overview-summary";
import { resistanceEvidenceHash } from "@cerebro/core/domain/champion-resistance-classification";
import { GET } from "@/app/api/champions/quest-effects/route";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { getRunChampions } from "./catalog";
import { hasConditionalRunEffects, loadRunEffects, matchesRunEffects, type RunEffectIndex } from "./effects";

const db = vi.hoisted(() => ({ links: vi.fn(), resistances: vi.fn(), texts: vi.fn(), champions: vi.fn(), roster: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  champion: { findMany: db.champions },
  roster: { findMany: db.roster },
  championAbilityLink: { findMany: db.links },
  championAbilityResistance: { findMany: db.resistances },
  championAbilityText: { findMany: db.texts },
} }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));

const base = {
  championId: 7, id: 1, abilityId: 12, ability: { name: "Bleed", description: "Unused" },
  type: "ABILITY" as const, effectDirection: "INFLICT" as const, effectForm: "DEBUFF" as const,
  source: "Inflict, Debuff, Special Attack 1", synergyChampions: [],
};
const protection = { ...base, id: 9, championId: 8, abilityId: 20, ability: { name: "Damage Reduction" },
  source: "While blocking", effectDirection: "GAIN" as const, effectForm: "PASSIVE" as const };
const template = { raw: "Reduced incoming Bleed potency while blocking" };
const classified = {
  championAbilityLinkId: protection.id, championAbilityLink: protection, effectId: base.abilityId,
  effect: base.ability, mechanism: "POTENCY", percent: 100,
  sourceHash: overviewSourceHash({ ...protection, name: protection.ability.name, synergyChampionIds: [] }),
  evidence: { version: 1, records: [{ recordId: 101, templateHash: resistanceEvidenceHash(template) }] },
};

beforeEach(() => {
  clearCache("all-champions-", true);
  vi.resetAllMocks();
  db.links.mockResolvedValue([]);
  db.resistances.mockResolvedValue([]);
  db.texts.mockResolvedValue([{ id: 101, championId: 8, template }]);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("public planner kit index", () => {
  it("uses only playable solo sources and stable, deduplicated IDs, keeping conditions separate", async () => {
    const links = [
      base, { ...base, id: 2, source: "Signature Ability: Inflict, Bleed" },
      { ...base, id: 3, source: "Synergy: Team (7★) with Ally (7★): Inflict Shock", ability: { name: "Shock" } },
      { ...base, id: 4, source: "Passive, Synergy: Team", ability: { name: "Poison" } },
      { ...base, id: 5, type: "IMMUNITY", source: "Dupe" },
      { ...base, id: 6, type: "IMMUNITY", source: "Always active" },
      { ...base, id: 7, source: "As a defender", ability: { name: "Thorns" } },
      protection,
    ];
    db.links.mockResolvedValue(links);
    db.resistances.mockResolvedValue([classified]);
    const [response, concurrent] = await Promise.all([GET(), GET()]);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("public");
    const body = await response.json();
    expect(body).toEqual({
      effects: [
        { kind: "ability", name: "Bleed", direction: "inflict" },
        { kind: "immunity", name: "Bleed" }, { kind: "resistance", name: "Bleed" },
      ],
      champions: { "7": [0, 1], "8": [2] }, conditional: { "7": [0], "8": [2] },
    });
    expect(await concurrent.json()).toEqual(body);
    expect(db.links).toHaveBeenCalledOnce();
    expect(db.links).toHaveBeenCalledWith({
      where: { champion: { isPlayable: true }, synergyChampions: { none: {} } },
      select: { id: true, championId: true, type: true, source: true, effectForm: true,
        effectDirection: true, ability: { select: { name: true, iconUrl: true, gameGlossaryTerm: { select: { raw: true } }, categories: { select: { name: true } } } } },
    });
    expect(db.resistances).toHaveBeenCalledOnce();
    expect(db.texts).toHaveBeenCalledOnce();
    clearCache("all-champions-", true);
    db.links.mockResolvedValue([...links].reverse());
    expect(await (await GET()).json()).toEqual(body);
    expect(db.links).toHaveBeenCalledTimes(2);
  });

  it("indexes each category by its solo abilities across directions, excluding protection targets", async () => {
    const categories = [{ name: "Damage" }];
    const ability = { name: "Bleed", categories };
    const links = [
      { ...base, ability },
      { ...base, id: 2, ability, source: "Dupe", effectDirection: "GAIN" },
      { ...base, id: 3, championId: 8, type: "IMMUNITY", ability },
      { ...base, id: 4, championId: 9, ability: { name: "Shock", categories: [...categories, { name: "Energy" }] } },
      { ...base, id: 5, source: "As defender", ability: { name: "Taunt", categories: [{ name: "Control" }] } },
      protection,
    ];
    db.links.mockResolvedValue(links);
    db.resistances.mockResolvedValue([{ ...classified, effect: ability }]);
    const index = await (await GET()).json();
    expect(index.effects.slice(5)).toEqual([
      { kind: "category", name: "Damage", members: [0, 1, 2] },
      { kind: "category", name: "Energy", members: [2] },
    ]);
    expect(matchesRunEffects(index, 7, 7, [5], false)).toBe(true);
    expect(matchesRunEffects(index, 7, 7, [5, 0], false)).toBe(false);
    expect(matchesRunEffects(index, 8, 7, [5])).toBe(false);
    expect(matchesRunEffects(index, 9, 7, [5, 6])).toBe(true);
    clearCache("all-champions-", true);
    db.links.mockResolvedValue([...links].reverse());
    expect(await (await GET()).json()).toEqual(index);
  });

  it("shares only the target icon and game color across effects, including an ability without a direction", async () => {
    const iconUrl = "/effects/bleed.svg";
    db.links.mockResolvedValue([
      { ...base, effectDirection: "UNKNOWN", source: null },
      { ...base, id: 2, type: "IMMUNITY" },
      { ...protection, ability: { ...protection.ability, iconUrl: "/effects/reduction.svg" } },
    ]);
    const gameGlossaryTerm = { raw: { color_primary: "CC3344FF", privateMarker: "omit" } };
    db.resistances.mockResolvedValue([{ ...classified, effect: { ...base.ability, iconUrl, gameGlossaryTerm } }]);
    expect((await (await GET()).json()).effects).toEqual([
      { kind: "ability", name: "Bleed", iconUrl, color: "#CC3344" },
      { kind: "immunity", name: "Bleed", iconUrl, color: "#CC3344" },
      { kind: "resistance", name: "Bleed", iconUrl, color: "#CC3344" },
    ]);
  });

  it("distinguishes gains, inflicted effects and unknown sources independently of input order", async () => {
    const links = [
      base,
      { ...base, id: 2, source: "Always active", effectDirection: "GAIN" },
      { ...base, id: 3, championId: 8, source: "Gain, Debuff", effectDirection: "UNKNOWN" },
      { ...base, id: 4, championId: 9, source: "Dupe, Inflict: Special Attack 1", effectDirection: "UNKNOWN" },
      { ...base, id: 5, championId: 10, source: null, effectDirection: "UNKNOWN" },
      { ...base, id: 6, championId: 11, source: null, effectDirection: "UNKNOWN", ability: { name: "Fury" } },
      { ...base, id: 7, championId: 12, source: "As defender", effectDirection: "GAIN", ability: { name: "Fury" } },
      { ...base, id: 8, championId: 13, source: null, type: "IMMUNITY", ability: { name: "Fury" } },
    ];
    db.links.mockResolvedValue(links);
    const index = await (await GET()).json();
    expect(index).toEqual({
      effects: [
        { kind: "ability", name: "Bleed", direction: "gain" },
        { kind: "ability", name: "Bleed", direction: "inflict" },
        { kind: "ability", name: "Bleed", direction: "unknown" },
        { kind: "ability", name: "Fury" },
        { kind: "immunity", name: "Fury" },
      ],
      champions: { "7": [0, 1], "8": [0], "9": [1], "10": [2], "11": [3], "13": [4] },
      conditional: { "7": [1], "9": [1] },
      requiresAwakening: { "9": [1] },
    });
    expect(matchesRunEffects(index, 7, 7, [0, 1])).toBe(true);
    expect(matchesRunEffects(index, 8, 7, [1])).toBe(false);
    expect(matchesRunEffects(index, 10, 7, [1])).toBe(false);
    clearCache("all-champions-", true);
    db.links.mockResolvedValue([...links].reverse());
    expect(await (await GET()).json()).toEqual(index);
  });

  it("requires awakening only for exclusively signature sources of that effect and direction", async () => {
    db.links.mockResolvedValue([
      { ...base, source: "Signature Ability: Inflict, Debuff" },
      { ...base, id: 2, source: "Always active", effectDirection: "GAIN" },
      { ...base, id: 3, source: "Awakened", type: "IMMUNITY" },
      { ...base, id: 4, source: "Dupe, Passive", type: "IMMUNITY" },
      { ...base, id: 5, championId: 8, type: "IMMUNITY", source: "Dupe" },
      { ...base, id: 6, championId: 8, type: "IMMUNITY", source: "During Special Attack 1" },
      { ...base, id: 7, championId: 9, source: "When the opponent is awakened" },
    ]);
    const index = await (await GET()).json();
    expect(index.requiresAwakening).toEqual({ "7": [1, 2] });
    expect(index.conditional).toEqual({ "7": [1, 2], "8": [2], "9": [1] });
    expect(matchesRunEffects(index, 7, 7, [1, 2], true)).toBe(true);
    expect(matchesRunEffects(index, 7, 6, [1], false)).toBe(false);
    expect(matchesRunEffects(index, 7, 6, [2], false)).toBe(false);
    expect(matchesRunEffects(index, 7, 6, [0], false)).toBe(true);
    expect(matchesRunEffects(index, 7, 5, [1, 2])).toBe(true);
    expect(hasConditionalRunEffects(index, 7, [1, 2])).toBe(true);
    expect(matchesRunEffects(index, 8, 6, [2], false)).toBe(true);
    expect(matchesRunEffects(index, 9, 6, [1], false)).toBe(true);
    expect(db.roster).not.toHaveBeenCalled();
    expect(JSON.stringify(index)).not.toContain("isAwakened");
  });

  it("projects flags on the private profile's exact copies and skips the roster for a public request", async () => {
    db.champions.mockResolvedValue([{ id: 7, name: "Example", tags: [], obtainable: ["5-star"] }]);
    db.roster.mockResolvedValue([
      { championId: 7, stars: 7, rank: 2, isAwakened: true, sigLevel: 20 },
      { championId: 7, stars: 6, rank: 3, isAwakened: false, sigLevel: 0 },
    ]);
    const [guest] = await getRunChampions(prisma, null);
    expect(guest.owned).toEqual([]);
    expect(db.roster).not.toHaveBeenCalled();
    const [owner] = await getRunChampions(prisma, "active");
    expect(owner.owned).toEqual([{ stars: 7, rank: 2, isAwakened: true }, { stars: 6, rank: 3, isAwakened: false }]);
    expect(db.roster).toHaveBeenCalledWith({
      where: { playerId: "active" },
      select: { championId: true, stars: true, rank: true, isAwakened: true },
      orderBy: [{ stars: "desc" }, { rank: "desc" }],
    });
    const [shared] = await getRunChampions(prisma, null);
    expect(shared.owned).toEqual([]);
    expect(db.roster).toHaveBeenCalledOnce();
  });

  it("never claims resistance from stale evidence or an altered source", async () => {
    db.links.mockResolvedValue([protection]);
    db.resistances.mockResolvedValue([classified]);
    db.texts.mockResolvedValueOnce([{ id: 101, championId: 8, template: { raw: "Changed" } }]);
    const expected = [{
      kind: "ability", name: "Damage Reduction", direction: "gain",
      iconUrl: expect.stringMatching(/^\/node-modifiers\/v3\/icons\/47188a28/),
    }];
    expect((await (await GET()).json()).effects).toEqual(expected);
    clearCache("all-champions-", true);
    db.links.mockResolvedValue([{ ...protection, source: "Different attack" }]);
    expect((await (await GET()).json()).effects).toEqual(expected);
  });

  it("excludes explicit defender-only sources without dropping mixed roles or targets", async () => {
    const defender = [
      "As Defender", "When defending", "Defender only", "Signature Ability: As a defender",
      "Dupe, Passive, As the Defender", "While defending, the attacker loses health.",
      "[b]As a Defender[/b], the Attacker loses health.", "Defender-only: Gain Fury.",
    ];
    const available = [
      "Against a Defender", "When the Defender is poisoned", "As an Attacker",
      "As a Defender or as an Attacker", "As Defender/Attacker", "When defending and attacking",
    ];
    db.links.mockResolvedValue([...available, ...defender].map((source, i) =>
      ({ ...base, source, id: i + 1, championId: i + 1 })));
    const index = await (await GET()).json();
    expect(index.champions).toEqual(Object.fromEntries(available.map((_, i) => [i + 1, [0]])));
  });

  it("returns a retryable failure without leaking errors or caching an outage as empty", async () => {
    db.links.mockRejectedValueOnce(new Error("private diagnostic"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Champion filters are unavailable" });
    expect(await (await GET()).json()).toEqual({ effects: [], champions: {} });
  });
});

describe("planner effect filters", () => {
  const index: RunEffectIndex = {
    effects: [{ kind: "ability", name: "Slow" }, { kind: "immunity", name: "Bleed" }, { kind: "resistance", name: "Bleed" }],
    champions: { "1": [0, 1], "2": [0, 2] }, conditional: { "1": [1] },
  };
  it("matches all selected effects on one champion copy, independently of other filters", () => {
    expect(matchesRunEffects(index, 1, 7, [0, 1])).toBe(true);
    expect(matchesRunEffects(index, 2, 7, [0, 1])).toBe(false);
    expect(matchesRunEffects(index, 2, 7, [2])).toBe(true);
    expect(matchesRunEffects(index, 3, 7, [1])).toBe(false);
    expect(matchesRunEffects(index, 3, 7, [])).toBe(true);
    expect(hasConditionalRunEffects(index, 1, [1])).toBe(true);
    expect(hasConditionalRunEffects(index, 1, [0])).toBe(false);
    expect(hasConditionalRunEffects(index, 2, [0])).toBe(false);
  });
  it("cannot combine requirements that are available on different copies", () => {
    const limited = { ...index, rarities: { "1": { "0": [6], "1": [7] } } };
    expect(matchesRunEffects(limited, 1, 6, [0])).toBe(true);
    expect(matchesRunEffects(limited, 1, 6, [0, 1])).toBe(false);
    expect(matchesRunEffects(limited, 1, 7, [0, 1])).toBe(false);
  });
  it("shares only pending requests and allows retry after HTTP and malformed responses", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...index, champions: { "1": [3] } }) })
      .mockResolvedValue({ ok: true, json: async () => index });
    vi.stubGlobal("fetch", fetch);
    expect(fetch).not.toHaveBeenCalled();
    await expect(loadRunEffects()).rejects.toThrow();
    await expect(loadRunEffects()).rejects.toThrow();
    expect(await Promise.all([loadRunEffects(), loadRunEffects()])).toEqual([index, index]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledWith("/api/champions/quest-effects", { credentials: "omit", referrerPolicy: "no-referrer" });
  });
  it("accepts only supported ability directions and rejects directions on protections", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const [kind, direction] of [["ability", "GAIN"], ["ability", null], ["immunity", "gain"], ["resistance", "unknown"]]) {
      fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ effects: [{ name: "Bleed", kind, direction }], champions: {} }) });
      await expect(loadRunEffects()).rejects.toThrow();
    }
    const effects = ["gain", "inflict", "unknown"].map(direction => ({ kind: "ability", name: "Bleed", direction }));
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ effects, champions: {} }) });
    expect((await loadRunEffects()).effects).toEqual(effects);
  });
  it("rejects empty categories and references to protections, categories or missing effects", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const members of [[], [1], [3], [4]]) {
      const effects = [...index.effects, { kind: "category", name: "Control", members }];
      fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ...index, effects }) });
      await expect(loadRunEffects()).rejects.toThrow();
    }
  });

  it("validates the public awakening requirements as effect IDs", async () => {
    const data = { ...index, requiresAwakening: { "1": [0] } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ ...index, requiresAwakening: { "1": [3] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => data }));
    await expect(loadRunEffects()).rejects.toThrow();
    expect(hasConditionalRunEffects(await loadRunEffects(), 1, [0])).toBe(true);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectChampionEffects, type ChampionEffectSource } from "../../domain/champion-effects";
import { overviewSourceHash } from "../../domain/champion-overview-summary";
import { resistanceEvidenceHash } from "../../domain/champion-resistance-classification";
import { getSearchEffectNames } from "./data";
import { matchesAbilitySource, matchesProtection, parseSearchCriteria, type SearchCriteria } from "./utils";

const { findLinks, findTexts } = vi.hoisted(() => ({ findLinks: vi.fn(), findTexts: vi.fn() }));
vi.mock("../../services/prismaService", () => ({ prisma: {
  championAbilityLink: { findMany: findLinks }, championAbilityText: { findMany: findTexts },
} }));

const record = { id: 21, championId: 1, template: { raw: "Reduced potency" } };
const evidence = { version: 1, records: [{ recordId: record.id, templateHash: resistanceEvidenceHash(record.template) }] };
function link(id: number, name: string, overrides: Partial<ChampionEffectSource> = {}): ChampionEffectSource {
  return { id, championId: 1, abilityId: id, ability: { id, name }, type: "ABILITY",
    effectForm: "UNKNOWN", effectDirection: "UNKNOWN", source: null, synergyChampions: [], resistances: [], ...overrides };
}

function resistance(id: number, target: string, championId = 1) {
  const source = link(id, target + " Resistance", { championId, source: "Signature: Passive, Gain: While blocking",
    synergyChampions: [{ championId: 8, champion: { name: "Partner" } }] });
  const sourceHash = overviewSourceHash({ ...source, name: source.ability.name, synergyChampionIds: [8] });
  return { ...source, overviewSummary: { sourceHash, text: "Debuff, Inflict: Display only" },
    resistances: [{ effectId: id + 100, effect: { id: id + 100, name: target },
      mechanism: "POTENCY" as const, percent: 60, sourceHash, evidence }] };
}

// Compare against the original full projection, including any saved display summaries.
async function compare(links: ChampionEffectSource[], kind: "abilities" | "immunities", search: string, criteria: SearchCriteria) {
  findLinks.mockResolvedValue(links.map(({ overviewSummary, ...row }) => row));
  const parsed = parseSearchCriteria(criteria);
  const expected = projectChampionEffects(links, [record])
    .filter(effect => kind === "abilities" ? matchesAbilitySource(effect, parsed) : matchesProtection(effect, parsed))
    .map(effect => effect.ability.name).filter(name => name.toLowerCase().includes(search.toLowerCase()));
  const names = await getSearchEffectNames(kind, search, criteria);
  expect(names).toEqual([...new Set(expected)].sort((a, b) => a.localeCompare(b)).slice(0, 25));
  return names;
}

beforeEach(() => {
  vi.clearAllMocks();
  findTexts.mockResolvedValue([record]);
});

describe("Discord effect autocomplete", () => {
  it("keeps playable and name filters, skips summaries and reads legacy metadata only from the original source", async () => {
    const links = [
      link(1, "Armor", { source: "Synergy: Partner — Buff, Gains: At start" }),
      link(2, "Armor Break", { source: "Buff, Gain", effectForm: "DEBUFF", effectDirection: "INFLICT" }),
      link(3, "Armored", { source: "Buff, Passive, Gain" }),
      link(4, "Unrelated"),
    ];
    expect(await compare(links, "abilities", "ArM", { effectForm: "BUFF", effectDirection: "GAIN" })).toEqual(["Armor"]);
    expect(findLinks).toHaveBeenCalledWith(expect.objectContaining({ where: {
      champion: { isPlayable: true }, type: "ABILITY", ability: { name: { contains: "ArM", mode: "insensitive" } },
    } }));
    expect(findLinks.mock.calls[0][0].include).not.toHaveProperty("overviewSummary");
    await compare(links, "abilities", "arm", {});
    await compare(links, "abilities", "", { effectForm: "UNKNOWN" });
    await compare(links, "abilities", "", { effectDirection: "INFLICT" });
    expect(findTexts).not.toHaveBeenCalled();
  });

  it("validates mixed champions, changed partners, stale evidence and multiple targets in one batch", async () => {
    const valid = resistance(1, "Bleed");
    const row = valid.resistances[0];
    const stale = resistance(2, "Shock");
    const links = [
      { ...valid, resistances: [row,
        { ...row, effectId: 102, effect: { id: 102, name: "Poison" }, mechanism: "DAMAGE" as const },
        { ...row, effectId: 103, effect: { id: 103, name: "Frost" }, percent: null }] },
      { ...stale, resistances: [{ ...stale.resistances[0], evidence: { version: 1, records: [
        { recordId: record.id, templateHash: resistanceEvidenceHash("old") },
      ] } }] },
      resistance(3, "Burn", 2),
      { ...resistance(4, "Slow"), synergyChampions: [] },
      link(5, "Stun", { type: "IMMUNITY" }),
    ];
    expect(await compare(links, "immunities", "", {})).toEqual(["Bleed", "Frost", "Poison", "Stun"]);
    expect(findTexts).toHaveBeenCalledTimes(1);
    expect(findTexts.mock.calls[0][0].where).toEqual({ id: { in: [record.id] } });
    expect(await compare(links, "abilities", "", { effectForm: "PASSIVE", effectDirection: "GAIN" }))
      .toEqual(["Burn Resistance", "Shock Resistance", "Slow Resistance"]);
    await compare(links, "immunities", "ois", {});
    const name = { contains: "ois", mode: "insensitive" };
    expect(findLinks.mock.lastCall?.[0].where).toEqual({ champion: { isPlayable: true }, OR: [
      { type: "IMMUNITY", ability: { name } },
      { type: "ABILITY", resistances: { some: { effect: { name } } } },
    ] });
    await compare(links, "immunities", "", { minResistance: 60 });
    await compare(links, "immunities", "", { minResistance: 61 });
    await compare(links, "immunities", "", { includeResistances: false });
    expect(findLinks.mock.lastCall?.[0].where.OR).toEqual([{ type: "IMMUNITY", ability: { name: { contains: "", mode: "insensitive" } } }]);
  });

  it("deduplicates before the limit and preserves ties across projected and ordinary links", async () => {
    const plain = link(1, "Zé", { type: "IMMUNITY" });
    const projected = resistance(2, "Ze\u0301");
    const others = Array.from({ length: 24 }, (_, i) => link(i + 3, "A" + i, { type: "IMMUNITY" }));
    const rows = [...others.reverse(), link(30, "A1", { type: "IMMUNITY" })];
    expect((await compare([projected, ...rows, plain], "immunities", "", {})).at(-1)).toBe("Ze\u0301");
    expect((await compare([plain, ...rows, projected], "immunities", "", {})).at(-1)).toBe("Zé");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../services/prismaService";
import { overviewSourceHash } from "../../domain/champion-overview-summary";
import { resistanceEvidenceHash } from "../../domain/champion-resistance-classification";
import { findSearchChampions, findSearchRoster, getSearchEffectNames } from "./data";
import type { ChampionWithRelations } from "../../types/search";
import type { SearchCriteria } from "./utils";

vi.mock("../../services/prismaService", () => ({ prisma: {
  champion: { findMany: vi.fn() }, roster: { findMany: vi.fn() },
  championAbilityLink: { findMany: vi.fn() }, championAbilityText: { findMany: vi.fn() },
  gameSynergy: { findMany: vi.fn(async () => []) },
} }));
const date = new Date("2026-10-20T00:00:00Z");
const template = { raw: "Reduced Bleed potency." };
const link = { id: 1, championId: 2, abilityId: 3, type: "ABILITY" as const,
  source: "While charging Heavy, reduce incoming Bleed potency by 60%.",
  effectForm: "PASSIVE" as const, effectDirection: "GAIN" as const,
  ability: { id: 3, name: "Bleed Resistance", description: null, emoji: null, iconUrl: null, gameGlossaryTermId: null, categories: [] },
  synergyChampions: [],
};
const sourceHash = overviewSourceHash({ ...link, name: link.ability.name, synergyChampionIds: [] });
function candidate(): ChampionWithRelations {
  return { id: 2, name: "Example", slug: "example", shortName: "EX", gameId: "example", class: "MUTANT",
    releaseDate: date, createdAt: date, updatedAt: date, obtainable: ["6"], images: {}, discordEmoji: null,
    fullAbilities: {}, isPlayable: true, tags: [], attacks: [], abilities: [{ ...link,
      overviewSummary: { text: "Protection while charging Heavy.", sourceHash },
      resistances: [{ effectId: 4, effect: { ...link.ability, id: 4, name: "Bleed" }, mechanism: "POTENCY",
        percent: 60, sourceHash, evidence: { version: 1, records: [{ recordId: 5, templateHash: resistanceEvidenceHash(template) }] } }],
    }],
  };
}
function rosterEntry() {
  return { id: "entry", playerId: "player", championId: 2, stars: 6, rank: 5, sigLevel: 200, isAwakened: true,
    isAscended: false, ascensionLevel: 0, powerRating: null, reservedForAttack: false,
    createdAt: date, updatedAt: date, champion: candidate() };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.champion.findMany).mockResolvedValue([candidate()]);
  vi.mocked(prisma.roster.findMany).mockResolvedValue([rosterEntry()]);
  vi.mocked(prisma.championAbilityLink.findMany).mockResolvedValue(candidate().abilities);
  vi.mocked(prisma.championAbilityText.findMany).mockResolvedValue([
    { id: 5, championId: 2, sourceId: "base:1", group: "base", title: null, sortOrder: 1, template },
  ]);
});

describe("validated Discord search data", () => {
  it("uses only scalar champion fields for class-only results and keeps the roster order", async () => {
    const criteria = { championClass: "Mutant", tags: null, includeResistances: null, minResistance: null };
    const where = { AND: [{ isPlayable: true }, { class: "MUTANT" }] };
    const champion = { ...candidate(), abilities: [], effects: [], gameSynergies: [] };
    const entries = [rosterEntry(), { ...rosterEntry(), id: "second", stars: 5 }];
    vi.mocked(prisma.roster.findMany).mockResolvedValue(entries);

    expect(await findSearchChampions(criteria)).toEqual([champion]);
    expect(prisma.champion.findMany).toHaveBeenCalledWith({ where, orderBy: { name: "asc" } });
    expect(await findSearchRoster("player", criteria)).toEqual(entries.map(entry => ({ ...entry, champion })));
    expect(prisma.roster.findMany).toHaveBeenCalledWith({
      where: { playerId: "player", champion: where }, include: { champion: true },
      orderBy: [{ stars: "desc" }, { rank: "desc" }, { champion: { name: "asc" } }],
    });
    expect(prisma.championAbilityText.findMany).not.toHaveBeenCalled();
    expect(prisma.gameSynergy.findMany).not.toHaveBeenCalled();
  });

  it.each<[SearchCriteria, number]>([
    [{ tags: "Hero or Villain" }, 1], [{ attackType: "S1 Energy" }, 1],
    [{ abilities: "Bleed Resistance" }, 0], [{ abilityCategory: "Utility" }, 0],
    [{ effectForm: "PASSIVE" }, 0], [{ effectDirection: "GAIN" }, 0],
    [{ immunities: "Bleed" }, 1], [{ includeResistances: false }, 1],
    [{ minResistance: 0 }, 1], [{ minResistance: 65 }, 0],
  ])("keeps the full search path when class is combined with %j", async (extra, count) => {
    const criteria = { championClass: "Mutant", ...extra };
    expect(await findSearchChampions(criteria)).toHaveLength(count);
    expect(await findSearchRoster("player", criteria)).toHaveLength(count);
    const include = { tags: true, abilities: expect.any(Object), attacks: { include: { hits: true } } };
    expect(prisma.champion.findMany).toHaveBeenCalledWith(expect.objectContaining({ include }));
    expect(prisma.roster.findMany).toHaveBeenCalledWith(expect.objectContaining({ include: { champion: { include } } }));
    expect(prisma.championAbilityText.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.gameSynergy.findMany).toHaveBeenCalled();
  });

  it("filters after projection and fetches only the evidence referenced by selected sources", async () => {
    expect(await findSearchChampions({ immunities: "Bleed", minResistance: 60 })).toHaveLength(1);
    expect(prisma.championAbilityText.findMany).toHaveBeenCalledWith({ where: { id: { in: [5] } },
      select: { id: true, championId: true, template: true } });
    expect(await findSearchChampions({ abilities: "Bleed Resistance" })).toEqual([]);
    expect(await findSearchChampions({ immunities: "Bleed", includeResistances: false })).toEqual([]);
  });

  it("rejects changed imported evidence in results and autocomplete", async () => {
    vi.mocked(prisma.championAbilityText.findMany).mockResolvedValue([]);
    expect(await findSearchChampions({ immunities: "Bleed" })).toEqual([]);
    expect(await getSearchEffectNames("immunities", "Bleed", {})).toEqual([]);
    expect(await getSearchEffectNames("abilities", "Bleed", {})).toEqual(["Bleed Resistance"]);
  });

  it("offers verified resistance targets and honors immunity-only autocomplete", async () => {
    expect(await getSearchEffectNames("immunities", "ble", {})).toEqual(["Bleed"]);
    expect(await getSearchEffectNames("abilities", "ble", {})).toEqual([]);
    expect(await getSearchEffectNames("immunities", "ble", { includeResistances: false })).toEqual([]);
  });

  it("validates each roster champion before pagination and totals", async () => {
    expect(await findSearchRoster("player", { immunities: "Bleed" })).toHaveLength(1);
    expect(await findSearchRoster("player", { immunities: "Bleed", minResistance: 65 })).toEqual([]);
  });
});

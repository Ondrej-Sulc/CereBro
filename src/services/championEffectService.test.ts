import { deepStrictEqual } from "node:assert";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findSearchRoster, getSearchEffectNames } from "../commands/search/data";
import { projectChampionEffects, type ChampionEffectSource } from "../domain/champion-effects";
import { overviewSourceHash } from "../domain/champion-overview-summary";
import { resistanceEvidenceHash } from "../domain/champion-resistance-classification";
import { attachChampionEffects, attachChampionSynergies } from "./championEffectService";

const db = vi.hoisted(() => ({
  roster: { findMany: vi.fn() },
  championAbilityText: { findMany: vi.fn() },
  championAbilityLink: { findMany: vi.fn() },
  gameSynergy: { findMany: vi.fn() },
}));
vi.mock("./prismaService", () => ({ prisma: db }));
beforeEach(() => { vi.resetAllMocks(); });

function evidenceRecord(championId: number) {
  return { id: 1000 + championId, championId, template: {
    raw: "Reduce the potency of incoming Bleed effects while charging a Heavy Attack.",
    values: Array.from({ length: 6 }, (_, i) => ({ index: i, value: 40 + i, unit: "%", rank: i % 5 })),
  } };
}

function source(championId: number, abilityId: number, record?: ReturnType<typeof evidenceRecord>): ChampionEffectSource {
  const link: ChampionEffectSource = {
    id: championId * 100 + abilityId, championId, abilityId, type: "ABILITY",
    ability: { id: abilityId, name: "Ability " + abilityId, categories: [] },
    source: "While charging a Heavy Attack.", effectForm: "PASSIVE", effectDirection: "GAIN",
    synergyChampions: [], resistances: [],
  };
  const sourceHash = overviewSourceHash({ ...link, name: link.ability.name, synergyChampionIds: [] });
  link.overviewSummary = { sourceHash, text: "While charging Heavy." };
  if (record) link.resistances = [{
    effectId: 99, effect: { id: 99, name: "Bleed " + championId }, sourceHash,
    mechanism: "POTENCY", percent: 60,
    evidence: { version: 1, records: [{ recordId: record.id, templateHash: resistanceEvidenceHash(record.template) }] },
  }];
  return link;
}

function synergy(id: number, ids: number[]) {
  return { id, members: ids.map(championId => ({ champion: { id: championId } })) };
}

describe("Discord roster effect preparation", () => {
  it("prepares each evidence template once across all roster rarities", async () => {
    const record = evidenceRecord(1);
    const template = vi.fn(() => record.template);
    db.championAbilityText.findMany.mockResolvedValue([{ ...record, get template() { return template(); } }]);
    const entries = [7, 6, 5, 4].map(stars => ({ stars, abilities: [source(1, 1, record)] }));
    const result = await attachChampionEffects(entries);
    expect(result.every(entry => entry.effects[0].type === "RESISTANCE")).toBe(true);
    expect(template).toHaveBeenCalledTimes(1);
  });

  it("preserves input and query order, counting repeated memberships once per row", async () => {
    const champions = [{ id: 2 }, { id: 1 }, { id: 2 }, { id: 3 }];
    const rows = [synergy(20, [1, 2, 1, 2]), synergy(10, [2, 4]), synergy(5, [1])];
    db.gameSynergy.findMany.mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
    const result = await attachChampionSynergies(champions);
    expect(result.map(item => item.gameSynergies.map(row => row.id))).toEqual([[20, 10], [20, 5], [20, 10], []]);
    expect(result[0].gameSynergies).not.toBe(result[2].gameSynergies);
    expect((await attachChampionSynergies([{ id: 2 }]))[0].gameSynergies).toEqual([]);
  });

  it("validates distinct links, evidence and summaries even for repeated champion and link IDs", async () => {
    const record = evidenceRecord(1);
    const protection = source(1, 1, record);
    const other = source(1, 2);
    const changed = { ...protection, source: "Different condition" };
    const stale = structuredClone(protection);
    stale.resistances![0].evidence = { version: 1, records: [{ recordId: record.id, templateHash: "0".repeat(64) }] };
    const champions = [[protection, other], [other, protection], [changed], [stale], []]
      .map(abilities => ({ id: 1, abilities }));
    db.championAbilityText.findMany.mockResolvedValueOnce([record])
      .mockResolvedValueOnce([{ ...record, template: {} }]);
    const result = await attachChampionEffects(champions);
    expect(result.map(item => item.effects.map(effect => effect.ability.name))).toEqual([
      ["Bleed 1", "Ability 2"], ["Ability 2", "Bleed 1"], ["Ability 1"], ["Ability 1"], [],
    ]);
    expect(result[2].effects[0].overviewSummary).toBeNull();
    expect(result[3].effects[0].overviewSummary).toBe("While charging Heavy.");
    expect((await attachChampionEffects(champions))[0].effects[0].type).toBe("ABILITY");
  });

  it("checks each autocomplete link against its own evidence owner", async () => {
    const first = evidenceRecord(1);
    const second = evidenceRecord(2);
    db.championAbilityText.findMany.mockResolvedValue([first, second]);
    db.championAbilityLink.findMany.mockResolvedValue([source(2, 1, second), source(3, 1, first), source(1, 1, first)]);
    expect(await getSearchEffectNames("immunities", "bleed", {})).toEqual(["Bleed 1", "Bleed 2"]);
    expect(db.championAbilityText.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [second.id, first.id] } },
    }));
  });

  it("skips empty reads", async () => {
    expect(await attachChampionSynergies([])).toEqual([]);
    expect(await attachChampionEffects([{ abilities: [] }])).toEqual([{ abilities: [], effects: [] }]);
    expect(db.gameSynergy.findMany).not.toHaveBeenCalled();
    expect(db.championAbilityText.findMany).not.toHaveBeenCalled();
  });

  it.each([
    { champions: 40, rarities: 2, links: 12, templates: 12, synergies: 175 },
    { champions: 300, rarities: 4, links: 30, templates: 83, synergies: 2500 },
  ])("matches per-entry projection and membership scans for $champions champions x $rarities rarities", async size => {
    const records = Array.from({ length: size.templates }, (_, i) => evidenceRecord(i + 1));
    const champions = Array.from({ length: size.champions }, (_, i) => ({
      id: i + 1, abilities: Array.from({ length: size.links }, (_, j) => source(i + 1, j + 1, j === 0 ? records[i] : undefined)),
    }));
    const roster = Array.from({ length: size.rarities }, (_, i) =>
      champions.map(champion => ({ stars: 7 - i, champion: structuredClone(champion) }))).flat();
    const rows = Array.from({ length: size.synergies }, (_, i) =>
      synergy(i, [0, 1, 2, 3].map(offset => (i + offset) % size.champions + 1)));
    db.roster.findMany.mockResolvedValue(roster);
    db.championAbilityText.findMany.mockResolvedValue(records);
    db.gameSynergy.findMany.mockResolvedValue(rows);

    const search = () => findSearchRoster("player", { effectForm: "PASSIVE" });
    const result = await search();
    expect(db.championAbilityText.findMany).toHaveBeenCalledTimes(1);
    expect(db.gameSynergy.findMany).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(roster.length);
    roster.forEach(({ stars, champion }, index) => {
      // Only a champion's own evidence can validate these links.
      const effects = projectChampionEffects(champion.abilities, records.filter(record => record.championId === champion.id));
      const gameSynergies = rows.filter(row => row.members.some(member => member.champion.id === champion.id));
      deepStrictEqual(result[index], { stars, champion: { ...champion, effects, gameSynergies } });
    });

    if (process.env.BENCH_ROSTER_EFFECTS) {
      const entries = roster.map(entry => entry.champion);
      for (const run of [search, () => attachChampionSynergies(entries)]) {
        await run();
        const samples = [];
        for (let i = 0; i < 5; i++) {
          await new Promise(resolve => setImmediate(resolve));
          const start = performance.now();
          await run();
          samples.push(performance.now() - start);
        }
        console.log(size.champions, run === search ? "roster" : "synergies", samples.sort((a, b) => a - b));
      }
    }
  }, process.env.BENCH_ROSTER_EFFECTS ? 240_000 : 30_000);
});

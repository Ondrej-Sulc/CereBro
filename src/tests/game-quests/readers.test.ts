import { expect, it, vi } from "vitest";
import {
  findChampionEncounters, findQuest, hasChampionEncounters, isArchivedQuest,
  loadQuestMap, questCatalog, searchQuests,
} from "../../data/game-quests";
import catalog from "../../data/game-quests/catalog.json";
import progressedCatalog from "../../data/game-quests/progressed-catalog.json";
import encounters from "../../data/game-quests/encounters.json";
import { permanentData } from "../../data/game-quests/permanent";

// Fail on evaluation, including transitive imports from the public entry point.
vi.mock("../../data/game-quests/map-reader", () => { throw new Error("Unexpected map read"); });
vi.mock("../../data/game-quests/application-icons", () => { throw new Error("Unexpected icon overlays"); });

// All observed champions currently have a public placement. Also exercise an archived-only ID.
vi.mock("../../data/game-quests/encounters.json", async importOriginal => {
  const { default: rows } = await importOriginal<typeof import("../../data/game-quests/encounters.json")>();
  return { default: [...rows, { ...rows[0], questId: "daily_supply_run3_1_1", gameId: "archived_only" }] };
});

const publicIds = new Set(permanentData.publicQuestIds);

it("preserves catalog order and rejects archived and unknown IDs without loading maps", async () => {
  const expected = [...catalog, ...progressedCatalog].filter(q => publicIds.has(q.id));
  expect(questCatalog.map(q => q.id)).toEqual(expected.map(q => q.id));
  expect(searchQuests()).toEqual(questCatalog);
  for (const q of questCatalog) {
    expect(findQuest(q.id)).toBe(q);
    expect(isArchivedQuest(q.id)).toBe(false);
  }
  for (const { id } of catalog.filter(q => !publicIds.has(q.id))) {
    expect(isArchivedQuest(id)).toBe(true);
    expect(findQuest(id)).toBeUndefined();
    expect(await loadQuestMap(id)).toBeUndefined();
  }
  for (const id of ["unknown_quest", "__proto__", ""]) {
    expect(isArchivedQuest(id)).toBe(false);
    expect(findQuest(id)).toBeUndefined();
    expect(await loadQuestMap(id)).toBeUndefined();
  }
});

it("matches the public encounter scan for every exact ID and returns independent arrays", () => {
  const rows = [...encounters, ...permanentData.encounters];
  const ids = new Set(rows.map(row => row.gameId));
  for (const id of [...ids, "unknown_champion", "MAESTRO", "__proto__", ""]) {
    const expected = rows.filter(row => row.gameId === id && publicIds.has(row.questId));
    expect(hasChampionEncounters(id), id).toBe(expected.length > 0);
    expect(findChampionEncounters(id), id).toEqual(expected);
  }
  expect(hasChampionEncounters("archived_only")).toBe(false);
  const matches = findChampionEncounters("maestro");
  const count = matches.length;
  expect(count).toBeGreaterThan(0);
  matches.pop();
  expect(findChampionEncounters("maestro")).toHaveLength(count);
});

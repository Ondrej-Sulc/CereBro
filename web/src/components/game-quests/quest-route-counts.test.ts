import { describe, expect, it } from "vitest";
import { loadQuestMap } from "../../../../src/data/game-quests";
import { loadQuestSpawnRegions } from "../../../../src/data/game-quests/spawn-regions";
import { routeEncounters } from "@cerebro/core/domain/game-quests";
import { mapDefenders } from "./quest-spawn-region-presentation";
import { questRouteCounts } from "./quest-route-counts";

describe("quest route counts", () => {
  it.each(["a06_ch02_q05", "eq_labyrinth", "realm3"])("matches every route on %s", async id => {
    const map = (await loadQuestMap(id))!;
    const layer = await loadQuestSpawnRegions(map);
    const counts = questRouteCounts(map, layer);
    expect(map.paths.map(p => counts.get(p.index) ?? 0)).toEqual(map.paths.map(p =>
      layer?.regions.length ? mapDefenders(map, layer, p.index).length : routeEncounters(map, p.index).length
    ));
  });

  it("counts repeated steps and stacked fights, but only one membership per defender", async () => {
    const map = (await loadQuestMap("realm3"))!;
    const layer = (await loadQuestSpawnRegions(map))!;
    const encounter = { ...map.encounters[0], pathIndices: [3, 3] };
    const fixture = {
      ...map,
      paths: [
        { index: 8, coordinates: [encounter.coordinate, encounter.coordinate] },
        { index: 3, coordinates: [] },
        { index: 8, coordinates: [] },
      ],
      encounters: [encounter, { ...encounter, id: "second" }],
    };
    const empty = questRouteCounts(fixture, { ...layer, regions: [] });
    expect(empty.get(8)).toBe(4);
    expect(empty.get(3)).toBe(0);
    const counts = questRouteCounts(fixture, {
      ...layer, regions: [{ ...layer.regions[0], pathIndices: [3, 3, 8] }],
    });
    expect(counts.get(8)).toBe(1);
    expect(counts.get(3)).toBe(3);
  });
});

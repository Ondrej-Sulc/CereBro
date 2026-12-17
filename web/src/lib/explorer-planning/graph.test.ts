import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { QuestMap, QuestSummary } from "@cerebro/core/domain/game-quests";
import type { CapturedTowerBlock } from "@cerebro/core/domain/game-quests/tower-data";
import { projectQuestSpawnRegions } from "../../../../src/domain/game-quests/spawn-regions";
import { projectQuestSource, projectTowerSource } from "./graph";
import { resolveRoute, selectRouteTarget } from "./route";
import { questSourceTitle } from "./route-title";

function read(file: string) {
  return JSON.parse(readFileSync(new URL(`../../../../src/data/game-quests/${file}.json`, import.meta.url), "utf8"));
}

function data(id: string) {
  const map: QuestMap = read(`progressed-maps/${id}`);
  const summary: QuestSummary = [...read("catalog"), ...read("progressed-catalog")].find(q => q.id === id);
  const quest: QuestSummary = { ...summary, section: "Special", mapSourceHash: map.sourceHash };
  return { quest, map };
}

describe("Explorer source projections", () => {
  it("distinguishes all four Labyrinth chapters and both Crucible acts before a run is numbered", () => {
    const catalog: QuestSummary[] = [...read("catalog"), ...read("progressed-catalog")];
    const label = (id: string) => questSourceTitle({ ...catalog.find(q => q.id === id)!, section: "Special" });
    const rounds = [1, 2, 3, 4].flatMap(chapter =>
      [1, 2, 3, 4, 5, 6].map(round => label(`roadtolabyrinth_ch${chapter}_quest_${round}`)));
    expect(new Set(rounds).size).toBe(24);
    expect(rounds[0]).toBe("Road to the Labyrinth · Obscured Entrance · Round 1");
    expect(rounds[18]).toBe("Road to the Labyrinth · Veiled Gate · Round 1");
    for (const [quest, difficulty] of [["01", "Normal"], ["02", "Legendary"]]) {
      expect(label(`me_crucible_ch01_q${quest}`)).toBe(`The Crucible · Act 7 - The Reunion · ${difficulty}`);
      expect(label(`me_crucible_ch02_q${quest}`)).toBe(`The Crucible · Act 8 - The Rebirth · ${difficulty}`);
    }
  });

  it("keeps labels and difficulty subtitles outside saved route identity", () => {
    const { quest, map } = data("me_necropolis_quest");
    const source = projectQuestSource(quest, map);
    const relabeled = projectQuestSource({ ...quest, name: "Translated", difficulty: "Hard" }, map);
    expect(source.title).toBe("The Necropolis · Profound Sadness");
    expect(relabeled.title).toBe("The Necropolis · Translated · Hard");
    expect(relabeled.version).toBe(source.version);
    expect(relabeled.key).toBe(source.key);
  });

  it("binds NPC placements to exact game IDs and retains a stable version across portrait refreshes", () => {
    const { quest, map } = data("me_necropolis_quest");
    const plain = projectQuestSource(quest, map);
    const imageUrl = "/game-quests/progressed-art/exact.webp";
    const portrait = { name: "Titania", href: null, imageUrl, className: "NPC", color: "blue", nativeGameId: "ex_titania" };
    const source = projectQuestSource(quest, map, { ex_titania: portrait });
    expect(source.key).toBe("quest:me_necropolis_quest");
    expect(source.version).toBe(plain.version);
    expect(source.encounters.find(e => e.gameId === "ex_titania")).toMatchObject({
      kind: "fight", imageUrl, id: "me_necropolis_quest:24,33:subBoss07ID",
      href: "/quests/me_necropolis_quest?node=24%2C33",
    });
    const wrong = projectQuestSource(quest, map, { ex_titania: { ...portrait, nativeGameId: "titania" } });
    expect(wrong.encounters.find(e => e.gameId === "ex_titania")?.imageUrl).toBeNull();
    expect(() => projectQuestSource({ ...quest, mapSourceHash: "old" }, map)).toThrow();
    expect(() => projectQuestSource({ ...quest, id: "similar-title" }, map)).toThrow();
    expect(() => projectQuestSource({ ...quest, mapId: "another-map" }, map)).toThrow();
  });

  it("respects the graph binding and reads team constraints without a global five-person assumption", () => {
    const { quest, map } = data("me_necropolis_quest");
    const without = projectQuestSource(quest, map);
    expect(without.teamLimit).toBeNull();
    map.details = read("quest-details").maps[quest.id];
    map.swapPoints = read("swap-points").maps[quest.id];
    const withCap = projectQuestSource(quest, map);
    expect(withCap.teamLimit).toBe(5);
    expect(withCap.simultaneousTeamLimit).toBe(5);
    expect(withCap.swapCoverage).toBe("captured");
    expect(withCap.version).not.toBe(without.version);
    map.details!.preparation.championRequirement = { groups: [["t7"]], label: "7 stars", resolved: true };
    const restricted = projectQuestSource(quest, map);
    expect(restricted.championRequirement?.groups).toEqual([["t7"]]);
    expect(restricted.version).not.toBe(withCap.version);
    const changed = structuredClone(map);
    changed.tiles.find(t => t.start)!.links = [[0, 0]];
    expect(() => projectQuestSource(quest, changed)).toThrow();
    const wrongPath = structuredClone(map);
    wrongPath.paths[0].coordinates.splice(1, 1);
    expect(() => projectQuestSource(quest, wrongPath)).toThrow();
  });

  it("retains the simultaneous limit without blocking a second attacker on Special maps with unknown swaps", () => {
    const details = read("quest-details").maps, swaps = read("swap-points").maps;
    const ids = [
      "me_crucible_ch01_q01", "me_crucible_ch01_q02", "me_crucible_ch02_q01", "me_crucible_ch02_q02",
      "me_wheelfate2025_1", "me_wheelfate2025_2", "me_wheelfate2025_3", "me_painquest_accpt_quest",
    ];
    expect(Object.keys(swaps).filter(id => swaps[id].coverage !== "captured").sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const { quest, map } = data(id);
      map.details = details[id];
      map.swapPoints = swaps[id];
      const source = projectQuestSource(quest, map);
      expect(source).toMatchObject({
        teamLimit: null, simultaneousTeamLimit: id === "me_painquest_accpt_quest" ? 3 : 1,
        swapCoverage: "uncaptured",
      });
      expect(source.notices.join(" ")).toContain("Swap locations are unverified");
      expect(resolveRoute(source).swapNodes).toEqual([]);
      expect(resolveRoute(source).encounters.length).toBeGreaterThan(1);
    }
  });

  it("can represent a swap location and a finite team size without imposing a run-wide maximum", () => {
    const { quest, map } = data("me_necropolis_quest");
    map.details = read("quest-details").maps[quest.id];
    map.swapPoints = read("swap-points").maps[quest.id];
    const fixed = projectQuestSource(quest, map);
    const example = read("swap-points").maps;
    const template = example[Object.keys(example).find(id => example[id].points.length)!].points[0];
    map.swapPoints!.points = [{ ...template, coordinate: [24, 33] }];
    const swapping = projectQuestSource(quest, map);
    expect(swapping).toMatchObject({ teamLimit: null, simultaneousTeamLimit: 5, swapCoverage: "captured" });
    expect(swapping.version).not.toBe(fixed.version);
    expect(resolveRoute(swapping, { pathIndex: 2 }).swapNodes).toEqual(["24,33"]);
    expect(resolveRoute(swapping, { pathIndex: 0 }).swapNodes).toEqual([]);
    map.details!.preparation.maxTeamSize = 3;
    expect(projectQuestSource(quest, map).version).not.toBe(swapping.version);
  });

  it("keeps representative regions distinct from real placements and focuses an occurrence only once", () => {
    const { quest, map } = data("realm3");
    const regions = projectQuestSpawnRegions(map, read("spawn-regions/realm3"))!;
    const source = projectQuestSource(quest, map, {}, regions);
    expect(source.encounters.filter(e => e.kind === "fight")).toHaveLength(1);
    expect(source.encounters.filter(e => e.kind === "region")).toHaveLength(62);
    expect(source.notices).toContain("Encounter regions show possible defenders. Their exact positions are unknown.");
    const region = regions.regions.find(entry => entry.coordinates.length > 1)!;
    const target = { encounterId: region.id };
    const chosen = selectRouteTarget(source, {}, target);
    expect(chosen.focusEncounterId).toBe(region.id);
    expect(chosen.encounters.filter(e => e.id === region.id)).toHaveLength(1);
    expect(chosen.encounters.find(e => e.id === region.id)?.href).toContain("?region=");
    expect(() => resolveRoute(source, { rules: { endEncounterId: region.id } })).toThrow();
  });

  it("keeps a tower's visible block, floor number and native restriction without inventing a boss or a team cap", () => {
    const block: CapturedTowerBlock = read("tower-backend/blocks/class_cosmic-001");
    const input = {
      tower: { id: "class_cosmic", name: "COSMIC TOWER", blockNumbers: [1] },
      block, floors: [...block.floors],
    };
    const source = projectTowerSource(input);
    expect(source.title).toBe("Cosmic Tower · Block 1");
    expect(projectTowerSource({ ...input, tower: { ...input.tower, name: "Translated" } }).version)
      .toBe(source.version);
    expect(source).toMatchObject({ key: "tower:class_cosmic:block:1", teamLimit: null, heroRestrictions: "cosmic" });
    expect(resolveRoute(source, { strict: true, choices: {} }).encounters).toMatchObject([{
      kind: "floor", floorNumber: 1, id: "tower:class_cosmic:block:1:floor:1",
      gameId: "starlord", boss: false, href: "/quests/towers/class_cosmic?block=1#floor-1",
    }]);
    expect(projectTowerSource({ ...input, block: { ...block, blockData: { heroRestrictions: "tech" } } }).version)
      .not.toBe(source.version);
    expect(() => projectTowerSource({ ...input, floors: [] })).toThrow();
    expect(() => projectTowerSource({ ...input, tower: { ...input.tower, id: "class_mystic" } })).toThrow();
    const missing = projectTowerSource({ ...input, floors: [{ floorNumber: 1, defender: null }] });
    expect(resolveRoute(missing).encounters).toEqual([]);
  });
});

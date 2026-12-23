/** Offline acceptance check. Run from repository root with:
 * pnpm exec tsx web/src/lib/explorer-planning/source-coverage.ts
 * Uses game data only. No account, database, HTTP or editorial records.
 */
import assert from "node:assert/strict";
import { findQuest, loadQuestMap, questCatalog } from "../../../../src/data/game-quests";
import { loadQuestSpawnRegions } from "../../../../src/data/game-quests/spawn-regions";
import { permanentData } from "../../../../src/data/game-quests/permanent";
import { loadTowerBlock as classBlock, towerBackendIndex } from "../../../../src/data/game-quests/tower-backend";
import { loadTowerBlock as challengeBlock, towerChallengeIndex } from "../../../../src/data/game-quests/tower-challenges";
import { loadTowerBlock as eventBlock, towerEventIndex } from "../../../../src/data/game-quests/tower-events";
import { coordinateKey } from "../../../../src/domain/game-quests";
import { RUN_TITLE_MAX } from "../explorer-quest-runs/types";
import { projectQuestSource, projectTowerSource } from "./graph";
import { basePlanGuide, effectiveTeamLimit } from "./guide-rules";
import { resolveRoute, selectRouteTarget } from "./route";
import type { PlanSource, ResolvedRoute } from "./route-types";

function checkWalk(source: PlanSource, route: ResolvedRoute) {
  assert.equal(route.nodes[0], source.start);
  assert.equal(route.nodes.at(-1), source.end);
  assert.equal(new Set(route.nodes).size, route.nodes.length, source.key);
  for (let i = 1; i < route.nodes.length; i++) {
    assert.ok(source.nodes[route.nodes[i - 1]].next.includes(route.nodes[i]), source.key);
  }
  const occurrences = route.sections.flatMap(section => section.kind === "shared" ? section.encounters :
    section.options.find(option => option.selected)!.encounters);
  assert.deepEqual(occurrences.map(e => e.id), route.encounters.map(e => e.id), source.key);
}

async function audit() {
  // Saved runs and reviewed guide placements rely on the original map versions.
  const gauntletVersions = new Map([
    ["me_grandmastergauntlet_1", "762e03217ff7b00596022902e6bb2a9e0b796639231832539cdb31f66a572db6"],
    ["me_grandmastergauntlet_2", "324bb8cf72473a9556a37c14aea949a969f9363b9ca41eebdb0c5b6ca80879bf"],
  ]);
  const sources = new Set<string>();
  const titles = new Map<string, string>();
  function record(source: PlanSource) {
    sources.add(source.key);
    const label = source.title.normalize("NFKC").trim().toLowerCase();
    assert.ok(label && !titles.has(label), `Ambiguous title: ${source.key} and ${titles.get(label)}`);
    assert.ok(`${source.title} · Run ${Number.MAX_SAFE_INTEGER}`.length <= RUN_TITLE_MAX, source.key);
    titles.set(label, source.key);
  }
  const counts = {
    maps: 0, story: 0, special: 0, linear: 0, branching: 0, tiles: 0,
    recordedPaths: 0, fixedFights: 0, npcOrUnmatched: 0, regions: 0,
    availableBranches: 0, directTargets: 0, towers: 0, blocks: 0, floors: 0,
    fixedTeamLimits: 0, defaultTeamLimits: 0, simultaneousOnly: 0, swapMaps: 0, swaps: 0,
  };
  for (const summary of questCatalog) {
    const quest = findQuest(summary.id), map = await loadQuestMap(summary.id);
    assert.ok(quest && map, summary.id);
    const regions = await loadQuestSpawnRegions(map);
    const source = projectQuestSource(quest, map, {}, regions);
    record(source);
    const route = resolveRoute(source);
    checkWalk(source, route);
    assert.equal(route.availableNodes.length, map.tiles.length, source.key);
    assert.equal(route.availableEdges.length, Object.values(source.nodes).reduce((n, node) => n + node.next.length, 0), source.key);
    counts.maps++;
    counts.story += Number(quest.section === "Story");
    counts.special += Number(quest.section === "Special");
    counts.tiles += map.tiles.length;
    counts.recordedPaths += map.paths.length;
    counts.fixedFights += map.encounters.length;
    counts.npcOrUnmatched += map.encounters.filter(e => !e.champion).length;
    counts.regions += regions?.regions.length ?? 0;
    assert.equal(source.simultaneousTeamLimit, map.details?.preparation.maxTeamSize ?? null);
    assert.equal(source.swapCoverage, map.swapPoints?.coverage ?? "uncaptured");
    const swaps = map.swapPoints?.points.length ?? 0;
    counts.swapMaps += Number(swaps > 0);
    counts.swaps += swaps;
    const limit = effectiveTeamLimit(source, basePlanGuide(source));
    if (swaps || map.swapPoints?.coverage !== "captured") {
      assert.equal(source.teamLimit, null, source.key);
      assert.equal(source.defaultTeamLimit, undefined, source.key);
      assert.equal(limit, Infinity, source.key);
      counts.simultaneousOnly += Number(source.simultaneousTeamLimit !== null);
    } else {
      assert.equal(source.teamLimit, source.simultaneousTeamLimit, source.key);
      assert.equal(source.defaultTeamLimit, source.teamLimit === null ? 5 : undefined, source.key);
      assert.equal(limit, source.teamLimit ?? 5, source.key);
      counts.fixedTeamLimits += Number(source.teamLimit !== null);
      counts.defaultTeamLimits += Number(source.defaultTeamLimit !== undefined);
    }
    if (gauntletVersions.has(quest.id)) {
      assert.equal(source.version, gauntletVersions.get(quest.id), source.key);
      assert.equal(limit, 5, source.key);
    }
    if (Object.keys(route.choices).length) counts.branching++;
    else counts.linear++;

    for (const path of map.paths) {
      const expected = path.coordinates.map(coordinateKey);
      const resolved = resolveRoute(source, { pathIndex: path.index });
      assert.deepEqual(resolved.nodes, expected, `${source.key} example ${path.index}`);
      assert.equal(resolved.pathIndex, path.index);
      const saved = resolveRoute(source, { strict: true, choices: resolved.choices });
      assert.deepEqual(saved.nodes, expected, source.key);
      checkWalk(source, saved);
    }
    for (const edge of route.availableEdges) {
      if (source.nodes[edge.from].next.length < 2) continue;
      const selected = selectRouteTarget(source, { choices: route.choices }, edge);
      assert.equal(selected.choices[edge.from], edge.to);
      checkWalk(source, selected);
      counts.availableBranches++;
    }
    for (const encounter of source.encounters) {
      const selected = selectRouteTarget(source, { choices: route.choices }, { encounterId: encounter.id });
      assert.equal(selected.encounters.filter(e => e.id === encounter.id).length, 1, encounter.id);
      assert.equal(selected.focusEncounterId, encounter.id);
      checkWalk(source, selected);
      counts.directTargets++;
    }
  }

  for (const id of gauntletVersions.keys()) assert.ok(sources.has(`quest:${id}`), id);
  for (const { towers, index, load } of [
    { towers: permanentData.towers, index: towerBackendIndex, load: classBlock },
    { towers: towerChallengeIndex.towers, index: towerChallengeIndex, load: challengeBlock },
    { towers: towerEventIndex.towers, index: towerEventIndex, load: eventBlock },
  ]) {
    for (const tower of towers) {
      counts.towers++;
      const entries = Object.values(index.blocks).filter(entry => entry.towerId === tower.id);
      const blockNumbers = entries.map(entry => entry.blockNumber);
      assert.ok(blockNumbers.length);
      for (const entry of entries) {
        const block = await load(tower.id, entry.blockNumber);
        assert.ok(block, entry.path);
        const source = projectTowerSource({ tower: { ...tower, blockNumbers }, block, floors: [...block.floors] });
        record(source);
        assert.equal(source.defaultTeamLimit, undefined, source.key);
        const route = resolveRoute(source, { strict: true, choices: {} });
        checkWalk(source, route);
        assert.equal(route.nodes.length, entry.floors, entry.path);
        assert.deepEqual(route.encounters.map(e => e.floorNumber), block.floors.filter(f => f.defender).map(f => f.floorNumber));
        counts.blocks++;
        counts.floors += route.nodes.length;
      }
    }
  }
  assert.equal(sources.size, counts.maps + counts.blocks);
  assert.equal(counts.maps, questCatalog.length);
  assert.equal(counts.blocks, towerBackendIndex.coverage.blocks +
    towerChallengeIndex.coverage.blocks + towerEventIndex.coverage.blocks);
  console.log("Explorer planning coverage", { ...counts, uniqueTitles: titles.size });
}

audit().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

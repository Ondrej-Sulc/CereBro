import { createHash } from "node:crypto";
import type { QuestMap, QuestSummary } from "@cerebro/core/domain/game-quests";
import type { QuestSpawnRegionLayer } from "@cerebro/core/domain/game-quests/spawn-regions";
import type { QuestPortrait } from "../game-quests/presentation";
import type { TowerBlockView } from "../game-towers/types";
import { coordinateKey } from "../../../../src/domain/game-quests";
import { questEncounterIsBoss } from "../../../../src/domain/game-quests/boss-display";
import { questChampionPortrait } from "../game-quests/champion-binding";
import { towerAttackerRestriction } from "./guide-rules";
import { questSourceTitle, towerSourceTitle } from "./route-title";
import type { PlanSource, PlanSourceRef, RouteEncounter, RouteNode } from "./route-types";

export function planSourceKey(ref: PlanSourceRef): string {
  return ref.kind === "quest" ? `quest:${ref.questId}` : `tower:${ref.towerId}:block:${ref.blockNumber}`;
}

/** Revalidating a saved run should depend on traversal, placement identity and
 * team restrictions, never the active viewer's portraits or editorial copy. */
function versioned(source: Omit<PlanSource, "version">, nativeHash: string): PlanSource {
  const limit = source.teamLimit === null && source.simultaneousTeamLimit != null
    ? [source.simultaneousTeamLimit, source.swapCoverage] : source.teamLimit;
  const version = createHash("sha256").update(JSON.stringify([
    source.key, nativeHash, source.start, source.end, limit,
    source.championRequirement?.groups, source.championRequirement?.resolved, source.heroRestrictions,
    Object.values(source.nodes).map(node => [node.id, node.next, node.encounterIds, node.swap, node.portals]),
    source.encounters.map(e => [e.id, e.nodeId, e.kind, e.gameId, e.rarity]),
  ])).digest("hex");
  return { ...source, version };
}

/** Preserve known player-facing names from the original draft. These annotate,
 * never add or lock, links. Unconfirmed names fall back to their actual fights. */
function labelNecropolis(map: QuestMap, nodes: PlanSource["nodes"]) {
  if (map.questId !== "me_necropolis_quest" ||
    map.sourceHash !== "c3cb045203ee79fcc1866be05c84c6286a55da1e3e5bf404676b4915b15e2753") return;
  const labels: Record<string, Record<string, string>> = {
    "27,26": { "26,27": "Left", "28,27": "Right" },
    "24,29": { "24,30": "Path 1", "23,30": "Path 2", "23,29": "Path 3" },
    "24,23": { "24,22": "Path 1", "23,22": "Path 2", "23,23": "Path 3" },
    "30,29": { "30,30": "Path 4", "31,30": "Path 5", "31,29": "Path 6" },
  };
  for (const [id, names] of Object.entries(labels)) {
    const node = nodes[id];
    if (node && Object.keys(names).length === node.next.length && node.next.every(to => Object.hasOwn(names, to))) {
      node.labels = names;
      node.next = Object.keys(names);
    }
  }
}

/** Server projection, safe to call on an already-open map. No catalog, database,
 * native capture files or whole-map modifier payloads enter the route model. */
export function projectQuestSource(
  quest: QuestSummary,
  map: QuestMap,
  portraits: Record<string, QuestPortrait> = {},
  regions?: QuestSpawnRegionLayer,
): PlanSource {
  if (map.questId !== quest.id || map.mapId !== quest.mapId ||
    (quest.mapSourceHash && map.sourceHash !== quest.mapSourceHash) ||
    (regions && regions.questId !== map.questId)) throw new Error("Wrong Explorer map for this quest.");
  const ref = { kind: "quest", questId: quest.id } as const;
  const explorerHref = `/quests/${encodeURIComponent(quest.id)}`;
  const starts = map.tiles.filter(tile => tile.start), ends = map.tiles.filter(tile => tile.final);
  if (starts.length !== 1 || ends.length !== 1) throw new Error("A unique quest start and finish are required.");
  const nodes: Record<string, RouteNode> = {};
  for (const tile of map.tiles) {
    const id = coordinateKey(tile.coordinate);
    if (Object.hasOwn(nodes, id)) throw new Error("Duplicate map coordinate.");
    const portals = tile.portals.map(portal => coordinateKey(portal.target));
    nodes[id] = {
      id, next: [...new Set([...tile.links.map(coordinateKey), ...portals])],
      encounterIds: [], ...(portals.length && { portals: [...new Set(portals)] }),
    };
  }
  for (const node of Object.values(nodes)) {
    if (node.next.some(id => !Object.hasOwn(nodes, id))) throw new Error("A route link leaves this map.");
  }
  labelNecropolis(map, nodes);
  for (const gate of map.features?.gates ?? []) (nodes[coordinateKey(gate.coordinate)].gates ??= []).push(gate.label);
  for (const swap of map.swapPoints?.points ?? []) nodes[coordinateKey(swap.coordinate)].swap = true;
  const encounters: RouteEncounter[] = map.encounters.map(fight => {
    const nodeId = coordinateKey(fight.coordinate);
    nodes[nodeId].encounterIds.push(fight.id);
    const portrait = questChampionPortrait(fight, portraits), native = portraits[fight.gameId];
    const nativeArt = native?.nativeGameId === fight.gameId && !native.championBinding && native.href === null
      && /^\/game-quests\/(?:permanent|progressed)-art\//.test(native.imageUrl ?? "") ? native.imageUrl : null;
    return {
      id: fight.id, kind: "fight", nodeId, name: portrait?.name ?? fight.champion?.name ?? fight.name,
      gameId: fight.gameId, imageUrl: portrait?.imageUrl ?? nativeArt, rarity: fight.rarity,
      boss: questEncounterIsBoss(map, fight), href: `${explorerHref}?node=${encodeURIComponent(nodeId)}`,
    };
  });
  const notices: string[] = [];
  if (regions?.regions.length) {
    notices.push("Encounter regions show possible defenders. Their exact positions are unknown.");
    for (const region of regions.regions) {
      // The anchor is for display. A route can cross another tile of the same region.
      for (const c of region.coordinates) nodes[coordinateKey(c)].encounterIds.push(region.id);
      const defender = region.defender;
      encounters.push({
        id: region.id, nodeId: coordinateKey(region.anchor), kind: "region", name: defender.name,
        imageUrl: defender.imageUrl, gameId: defender.gameId, rarity: defender.rarity, boss: false,
        href: `${explorerHref}?region=${encodeURIComponent(region.id)}`,
      });
    }
  }
  if (new Set(encounters.map(encounter => encounter.id)).size !== encounters.length) {
    throw new Error("Duplicate encounter on this map.");
  }
  const prep = map.details?.preparation;
  const simultaneousTeamLimit = prep?.maxTeamSize ?? null;
  const swapCoverage = map.swapPoints?.coverage ?? "uncaptured";
  const fixedTeam = swapCoverage === "captured" && map.swapPoints?.points.length === 0;
  if (!fixedTeam && simultaneousTeamLimit !== null) {
    const size = `${simultaneousTeamLimit} champion${simultaneousTeamLimit === 1 ? "" : "s"}`;
    const caveat = swapCoverage === "captured" ? "Check swap locations before changing your team."
      : "Swap locations are unverified. Check the in-game rules before changing your team.";
    notices.push(`Up to ${size} at a time. ${caveat}`);
  }
  if (prep?.championRequirement) notices.push(prep.championRequirement.label);
  if (map.tiles.some(tile => tile.randomPortal)) notices.push("Random portal destinations are possible outcomes.");
  const start = coordinateKey(starts[0].coordinate), end = coordinateKey(ends[0].coordinate);
  const examples = map.paths.map(path => {
    const walk = path.coordinates.map(coordinateKey);
    if (walk[0] !== start || walk.at(-1) !== end || new Set(walk).size !== walk.length) {
      throw new Error("Invalid recorded route.");
    }
    const choices: Record<string, string> = {};
    for (let i = 1; i < walk.length; i++) {
      const node = nodes[walk[i - 1]];
      if (!node?.next.includes(walk[i])) throw new Error("Invalid step in a recorded route.");
      if (node.next.length > 1) choices[node.id] = walk[i];
    }
    return { index: path.index, choices };
  });
  return versioned({
    ref, key: planSourceKey(ref), explorerHref, title: questSourceTitle(quest),
    teamLimit: fixedTeam ? simultaneousTeamLimit : null, simultaneousTeamLimit, swapCoverage,
    ...(prep?.championRequirement && { championRequirement: prep.championRequirement }),
    start, end, nodes, encounters, examples, notices,
  }, map.sourceHash);
}

type TowerSourceView = {
  tower: Pick<TowerBlockView["tower"], "id" | "name" | "blockNumbers">;
  block: Pick<TowerBlockView["block"], "towerId" | "blockNumber" | "blockData" | "source" | "declaredFloorCount">;
  floors: {
    floorNumber: number;
    defender: { gameId: string | null; imageUrl?: string | null; name?: string; rarity: number | null } | null;
  }[];
};

export function projectTowerSource({ tower, block, floors }: TowerSourceView): PlanSource {
  if (tower.id !== block.towerId || !tower.blockNumbers.includes(block.blockNumber) ||
      !floors.length || floors.length !== block.declaredFloorCount) throw new Error("Incomplete tower block.");
  const ref = { kind: "tower", towerId: tower.id, blockNumber: block.blockNumber } as const;
  const key = planSourceKey(ref);
  const explorerHref = `/quests/towers/${encodeURIComponent(tower.id)}?block=${block.blockNumber}`;
  const nodes: Record<string, RouteNode> = {};
  const encounters: RouteEncounter[] = [];
  const nodeIds = floors.map(f => `floor:${f.floorNumber}`);
  floors.forEach(({ floorNumber, defender }, i) => {
    if (!Number.isSafeInteger(floorNumber) || floorNumber < 1 || (i > 0 && floors[i - 1].floorNumber >= floorNumber)) {
      throw new Error("Invalid floor order.");
    }
    const nodeId = nodeIds[i];
    const id = `${key}:${nodeId}`;
    nodes[nodeId] = { id: nodeId, next: i + 1 < floors.length ? [nodeIds[i + 1]] : [], encounterIds: defender ? [id] : [] };
    if (defender) encounters.push({
      id, nodeId, kind: "floor", floorNumber, name: defender.name ?? "Recorded defender",
      gameId: defender.gameId, imageUrl: defender.imageUrl ?? null, rarity: defender.rarity,
      boss: false, href: `${explorerHref}#floor-${floorNumber}`,
    });
  });
  const restriction = block.blockData.heroRestrictions;
  const heroRestrictions = typeof restriction === "string" ? restriction.trim() : "";
  const classes = new Map(Object.entries({
    cosmic: "Cosmic", skill: "Skill", trained: "Skill", mutant: "Mutant",
    tech: "Tech", mystic: "Mystic", science: "Science", chemical: "Science",
  }));
  const restrictedClass = classes.get(heroRestrictions);
  const restrictionLabel = towerAttackerRestriction({ ref, heroRestrictions, encounters })?.label;
  // The game names both Alliance Wars tags, but the planner has no verified membership snapshot.
  const sagaTag = tower.id === "challenge_saga" && (
    block.blockNumber === 1 && heroRestrictions === "aw_meteor" ? "Meteor" :
    block.blockNumber === 4 && heroRestrictions === "aw_water" ? "Water" : null
  );
  const notices: string[] = [];
  if (restrictedClass) notices.push(`${restrictedClass} attackers only.`);
  else if (restrictionLabel) notices.push(`${restrictionLabel} only.`);
  else if (sagaTag) notices.push(`Check the #${sagaTag} attacker restriction in game.`);
  else if (heroRestrictions) notices.push("This block has an attacker restriction. Check the block rules.");
  return versioned({
    ref, key, explorerHref, teamLimit: null,
    title: towerSourceTitle(tower.name, block.blockNumber),
    ...(heroRestrictions && { heroRestrictions }),
    notices,
    start: nodeIds[0], end: nodeIds[nodeIds.length - 1], nodes, encounters, examples: [],
  }, block.source.responseSha256);
}

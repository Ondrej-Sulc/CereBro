// Server-only catalog and fixed encounters. Keep map loaders and overlays out of this module.
import catalog from "./catalog.json";
import progressedCatalog from "./progressed-catalog.json";
import encounters from "./encounters.json";
import { permanentData } from "./permanent";
import type { QuestSummary, EncounterOccurrence } from "../../domain/game-quests";

const publicIds = new Set(permanentData.publicQuestIds);
const combinedCatalog = [...catalog, ...progressedCatalog] as QuestSummary[];
if (new Set(combinedCatalog.map(q => q.id)).size !== combinedCatalog.length) throw new Error("Duplicate quest identity");
export const questCatalog: QuestSummary[] = combinedCatalog.filter(q => publicIds.has(q.id)).map(q => {
  const added = permanentData.maps[q.id];
  const section = permanentData.publicSections[q.id];
  return added && added.catalogSourceHash === q.sourceHash && added.mapId === q.mapId
    ? { ...q, section, coverage: "full-map", walkableNodes: added.walkableNodes, authoredPaths: added.authoredPaths, placedEncounters: added.placedEncounters, mapSourceHash: added.sourceHash }
    : { ...q, section };
});
export function isArchivedQuest(id: string) { return catalog.some(q => q.id === id) && !publicIds.has(id); }
export function findQuest(id: string) { return questCatalog.find(q => q.id === id); }
export function searchQuests({ query = "", category = "", coverage = "", difficulty = "", act = "", chapter = "" } = {}) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return questCatalog.filter(q => (!category || q.section === category) && (!coverage || q.coverage === coverage)
    && ((!act && !chapter) || q.hierarchy.some(h => (!act || h.actId === act) && (!chapter || h.chapterId === chapter)))
    && (!difficulty || q.difficultyId === difficulty) && terms.every(term =>
      [q.id, q.name, q.containerSetName, `${q.actIndex}.${q.chapterIndex}.${q.questIndex}`, ...q.hierarchy.flatMap(h => [h.actId, h.actName, h.chapterName])].join(" ").toLocaleLowerCase().includes(term)));
}

// Preserve source order and duplicate placements while indexing only public quests.
const encountersByChampion = new Map<string, EncounterOccurrence[]>();
for (const occurrence of [...encounters as EncounterOccurrence[], ...permanentData.encounters]) {
  if (!publicIds.has(occurrence.questId)) continue;
  const matches = encountersByChampion.get(occurrence.gameId);
  if (matches) matches.push(occurrence);
  else encountersByChampion.set(occurrence.gameId, [occurrence]);
}

export function hasChampionEncounters(gameId: string): boolean {
  return encountersByChampion.has(gameId);
}

export function findChampionEncounters(gameId: string): EncounterOccurrence[] {
  return encountersByChampion.get(gameId)?.slice() ?? [];
}

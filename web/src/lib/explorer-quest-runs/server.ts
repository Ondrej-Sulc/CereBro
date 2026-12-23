import { getUserPlayerWithAlliance } from "../auth-helpers";
import type { PlanSource, RouteEncounter } from "../explorer-planning/route-types";
import { loadPlanSource } from "../explorer-planning/source";
import { prisma } from "../prisma";
import { getRunChampions } from "./catalog";
import { runPortraitUrl } from "./portraits";
import {
  hasOriginalIdentity, legacyGrantWhere, originalVisible, personalProgress, readCurrentRun,
  recordSummary, runSelect, summarySelect, verifiedRunRoute, type RunRecord,
} from "./records";
import { RunError, runIdSchema, shareTokenSchema } from "./state";
import type { ArchivedRunSummary, RunQuery, RunSnapshot, RunSummary, RunWorkspace } from "./types";
import { assignmentChampionIds } from "./validation";

export { getMyRunPortraits } from "./portraits";

async function summaries(playerId: string, source?: PlanSource): Promise<RunSummary[]> {
  const rows = await prisma.explorerQuestRun.findMany({
    where: { playerId, ...(source && { sourceKey: source.key, sourceVersion: source.version }) },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: summarySelect,
  });
  return rows.flatMap(row => recordSummary(row) ?? []);
}

/** Library bootstrap never hydrates every saved map or reads any assignment blobs. */
export async function listMyExplorerRuns(): Promise<RunSummary[]> {
  const player = await getUserPlayerWithAlliance();
  return player ? summaries(player.id) : [];
}

/** A linked but unpublished original no longer appears in either normal list.
 * Keep its owner's recovery link discoverable without loading any map or picks. */
export async function listMyArchivedExplorerRuns(): Promise<ArchivedRunSummary[]> {
  const player = await getUserPlayerWithAlliance();
  if (!player) return [];
  const rows = await prisma.explorerQuestRun.findMany({
    where: {
      playerId: player.id,
      importedFrom: { is: { OR: [
        { questPlan: { status: { not: "VISIBLE" } } },
        { questObjective: { isVisible: false } },
      ] } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: { ...summarySelect, shareToken: true },
  });
  return rows.flatMap(row => {
    if (!row.importedFrom || !hasOriginalIdentity(row) ||
        originalVisible(row.importedFrom, player.id, row.scopeKey)) return [];
    return [{
      id: row.id, title: row.title, revision: row.revision, updatedAt: row.updatedAt.toISOString(),
      shareEnabled: row.shareToken !== null,
    }];
  });
}

/** Only attach encounter labels when the saved route still verifies against the live source. */
async function snapshotRoute(row: RunRecord): Promise<RunSnapshot["route"]> {
  const summary = recordSummary(row);
  if (!summary || !row.state || typeof row.state !== "object" || Array.isArray(row.state) ||
      !row.state.ruleDigest || (row.importedFrom && !row.sourceDigest)) return;
  try {
    // Copies have no original relation for recordSummary to check before loading the map.
    if (!row.importedFrom && summary.scopeKey.startsWith("objective:")) {
      const visible = await prisma.questObjective.findFirst({
        where: { id: summary.scopeKey.slice("objective:".length), isVisible: true, questPlan: { status: "VISIBLE" } },
        select: { id: true },
      });
      if (!visible) return;
    }
    const source = await loadPlanSource(summary.ref);
    if (!source) return;
    const { run, route } = await verifiedRunRoute(prisma, source, row);
    const assigned = new Set(Object.keys(run.selections));
    const fights: NonNullable<RunSnapshot["route"]>["fights"] = [];
    function add({ id, name, imageUrl, rarity }: RouteEncounter, number: number | null) {
      if (assigned.delete(id)) fights.push({ id, name, imageUrl, rarity, number });
    }
    route.encounters.forEach((fight, index) => add(fight, index + 1));
    source.encounters.forEach(fight => add(fight, null));
    if (assigned.size) return;
    return { title: source.title, pathIndex: route.pathIndex, fightCount: route.encounters.length, fights };
  } catch {
    // Missing guides, changed rules or unreadable maps never block private recovery.
    return;
  }
}

/** Owner-only decisions. Route metadata is opt-in so recovery never depends on map availability. */
export async function getMyExplorerRunSnapshot(id: string, includeRoute = false): Promise<RunSnapshot | null> {
  if (!runIdSchema.safeParse(id).success) return null;
  const player = await getUserPlayerWithAlliance();
  if (!player) return null;
  const row = await prisma.explorerQuestRun.findUnique({
    where: { id, playerId: player.id }, select: runSelect,
  });
  if (!row) return null;
  try {
    const progress = personalProgress(row);
    const ids = assignmentChampionIds(progress);
    const champions = ids.length ? await prisma.champion.findMany({
      where: { id: { in: ids } }, select: { id: true, name: true, images: true }, orderBy: { id: "asc" },
    }) : [];
    const route = includeRoute ? await snapshotRoute(row) : undefined;
    return {
      ...progress, shareEnabled: row.shareToken !== null,
      champions: champions.map(({ id, name, images }) => ({ id, name, imageUrl: runPortraitUrl(images) })),
      ...(route && { route }),
    };
  } catch (error) {
    if (error instanceof RunError) return null;
    throw error;
  }
}

/** Validate a migrated legacy target before linking it from a public profile. */
export async function getPublicLegacyRunSummary(playerQuestPlanId: string): Promise<RunSummary | null> {
  if (!runIdSchema.safeParse(playerQuestPlanId).success) return null;
  const row = await prisma.explorerQuestRun.findUnique({
    where: legacyGrantWhere(playerQuestPlanId),
    select: runSelect,
  });
  if (!row) return null;
  const summary = recordSummary(row);
  if (!summary) return null;
  const source = await loadPlanSource(summary.ref);
  if (!source) return null;
  try {
    await readCurrentRun(prisma, source, row, true);
    return summary;
  } catch (error) {
    if (error instanceof RunError) return null;
    throw error;
  }
}

/** Missing, revoked, stale, malformed or conflicting addresses never open a default plan. */
export async function getRunWorkspace(source: PlanSource, query: RunQuery = {}): Promise<RunWorkspace | null> {
  const { run, share, legacy } = query;
  if ([run, share, legacy].filter(value => value !== undefined).length > 1 ||
      (run !== undefined && !runIdSchema.safeParse(run).success) ||
      (share !== undefined && !shareTokenSchema.safeParse(share).success) ||
      (legacy !== undefined && !runIdSchema.safeParse(legacy).success)) return null;

  const readOnly = share !== undefined || legacy !== undefined;
  const player = readOnly ? null : await getUserPlayerWithAlliance();
  if (run && !player) return null;

  const where = share ? { shareToken: share }
    : legacy ? legacyGrantWhere(legacy)
    : run && player ? { id: run, playerId: player.id }
    : null;
  let selected = null;
  if (where) {
    const row = await prisma.explorerQuestRun.findUnique({
      where: { ...where, sourceKey: source.key }, select: runSelect,
    });
    if (!row) return null;
    try {
      selected = await readCurrentRun(prisma, source, row, readOnly);
    } catch (error) {
      if (error instanceof RunError) return null;
      throw error;
    }
  }

  const profileId = player?.id ?? null;
  const [champions, runs] = await Promise.all([
    getRunChampions(prisma, profileId),
    profileId ? summaries(profileId, source) : [],
  ]);
  return { signedIn: !!profileId, readOnly, profileId, champions, runs, run: selected };
}

import { getUserPlayerWithAlliance } from "../auth-helpers";
import type { PlanSource } from "../explorer-planning/route-types";
import { loadPlanSource } from "../explorer-planning/source";
import { prisma } from "../prisma";
import { getRunChampions } from "./catalog";
import { personalProgress, readCurrentRun, recordSummary, runSelect, summarySelect } from "./records";
import { RunError, runIdSchema, shareTokenSchema } from "./state";
import type { RunQuery, RunSnapshot, RunSummary, RunWorkspace } from "./types";
import { assignmentChampionIds } from "./validation";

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

/** No public alternative, shared cache, map, author data or import dependency.
 * The owner can inspect their exact saved decisions when a mapping goes stale. */
export async function getMyExplorerRunSnapshot(id: string): Promise<RunSnapshot | null> {
  if (!runIdSchema.safeParse(id).success) return null;
  const player = await getUserPlayerWithAlliance();
  if (!player) return null;
  const row = await prisma.explorerQuestRun.findUnique({
    where: { id, playerId: player.id }, select: { ...summarySelect, state: true },
  });
  if (!row) return null;
  try {
    const progress = personalProgress(row);
    const ids = assignmentChampionIds(progress);
    const champions = ids.length ? await prisma.champion.findMany({
      where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { id: "asc" },
    }) : [];
    return { ...progress, champions };
  } catch (error) {
    if (error instanceof RunError) return null;
    throw error;
  }
}

/** Validate a migrated legacy target before linking it from a public profile. */
export async function getPublicLegacyRunSummary(playerQuestPlanId: string): Promise<RunSummary | null> {
  if (!runIdSchema.safeParse(playerQuestPlanId).success) return null;
  const row = await prisma.explorerQuestRun.findUnique({
    where: { importedFromId: playerQuestPlanId, AND: { shareToken: { not: null } } },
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
    : legacy ? { importedFromId: legacy, AND: { shareToken: { not: null } } }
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

import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { planSourceKey } from "../explorer-planning/graph";
import { enforcedRules, findPlanGuide } from "../explorer-planning/guide-rules";
import type { PlanGuide } from "../explorer-planning/guide-types";
import { loadBoundPlanGuides, loadPlanGuides } from "../explorer-planning/guides";
import { getLegacyBinding } from "../explorer-planning/legacy-bindings";
import { isLegacyImportCurrent } from "../explorer-planning/legacy-progress";
import type { PlanSource, ResolvedRoute } from "../explorer-planning/route-types";
import { questObjectiveScopeKey } from "../quest-objectives";
import { decodeState, encodeState, refSchema, RunError, sameSource, unavailable } from "./state";
import type { ExplorerRun, RunProgress, RunSummary } from "./types";
import { resolveRunRoute, validatedRun } from "./validation";

// Only the first migrated base grant also preserves a classic read-by-ID address.
// Revocation destroys it. Direct shares always use an independent namespace.
const legacyPrefix = "lg1";
export function newShareToken(grant: "direct" | "legacy") {
  return (grant === "legacy" ? legacyPrefix : "dr1") + randomBytes(30).toString("base64url");
}

export function legacyGrantWhere(importedFromId: string) {
  return {
    importedFromId, scopeKey: "base", AND: { shareToken: { startsWith: legacyPrefix } },
  } satisfies Prisma.ExplorerQuestRunWhereUniqueInput;
}

export const originalSelect = {
  id: true, playerId: true, scopeKey: true, questPlanId: true, questObjectiveId: true,
  questPlan: { select: { status: true } },
  questObjective: { select: { id: true, questPlanId: true, isVisible: true } },
} satisfies Prisma.PlayerQuestPlanSelect;

export const summarySelect = {
  id: true, sourceKey: true, sourceRef: true, sourceVersion: true,
  title: true, scopeKey: true, revision: true, updatedAt: true,
  playerId: true, importedFromId: true,
  importedFrom: { select: originalSelect },
} satisfies Prisma.ExplorerQuestRunSelect;

export const runSelect = {
  ...summarySelect, state: true, shareToken: true, sourceDigest: true,
} satisfies Prisma.ExplorerQuestRunSelect;
export type RunRecord = Prisma.ExplorerQuestRunGetPayload<{ select: typeof runSelect }>;
type SummaryRecord = Prisma.ExplorerQuestRunGetPayload<{ select: typeof summarySelect }>;
type Original = Prisma.PlayerQuestPlanGetPayload<{ select: typeof originalSelect }>;

function matchesOriginal(original: Original, playerId: string, scopeKey: string) {
  const objective = original.questObjective;
  return original.playerId === playerId &&
    original.scopeKey === scopeKey && scopeKey === questObjectiveScopeKey(original.questObjectiveId) &&
    (original.questObjectiveId === null
      ? objective === null
      : !!objective && !!original.questObjectiveId.trim() && objective.id === original.questObjectiveId &&
        objective.questPlanId === original.questPlanId);
}

function published(original: Original) {
  return original.questPlan.status === "VISIBLE" && (!original.questObjective || original.questObjective.isVisible);
}

export function originalVisible(original: Original, playerId: string, scopeKey: string) {
  return matchesOriginal(original, playerId, scopeKey) && published(original);
}

/** Recovery survives archival and map changes, never an owner or scope mismatch. */
export function hasOriginalIdentity(row: SummaryRecord) {
  return row.importedFromId === null ? row.importedFrom === null :
    row.importedFrom?.id === row.importedFromId && matchesOriginal(row.importedFrom, row.playerId, row.scopeKey);
}

function personalSummary(row: SummaryRecord): RunSummary | null {
  if (!hasOriginalIdentity(row)) return null;
  const ref = refSchema.safeParse(row.sourceRef);
  if (!ref.success || planSourceKey(ref.data) !== row.sourceKey) return null;
  return {
    id: row.id, ref: ref.data, sourceVersion: row.sourceVersion, scopeKey: row.scopeKey,
    title: row.title, revision: row.revision, updatedAt: row.updatedAt.toISOString(),
  };
}

/** Only for an authenticated owner's snapshot or explicit revocation. Never publish this projection. */
export function personalProgress(row: SummaryRecord & Pick<RunRecord, "state">) {
  const summary = personalSummary(row);
  if (!summary) unavailable();
  return { ...summary, ...decodeState(row.state) };
}

export function recordSummary(row: SummaryRecord): RunSummary | null {
  if (row.importedFrom && !published(row.importedFrom)) return null;
  return personalSummary(row);
}

export function editableRun(row: RunRecord): ExplorerRun {
  const summary = recordSummary(row);
  if (!summary) unavailable();
  return { ...summary, ...decodeState(row.state), shareToken: row.shareToken };
}

export function verifyCurrentSource(source: PlanSource, row: RunRecord): ExplorerRun {
  const run = editableRun(row);
  if (row.sourceKey !== source.key || !sameSource(source.ref, run.ref)) unavailable();
  if (row.sourceVersion !== source.version) {
    throw new RunError("stale", "The map has changed. Your saved plan has been kept.");
  }
  return run;
}

// Pin what the player could see when they saved. A later endpoint edit must
// never make previously dormant decisions appear on an existing public link.
export function ruleDigest(source: PlanSource, guide: PlanGuide, route: ResolvedRoute) {
  return createHash("sha256").update(JSON.stringify([
    1, source.key, source.version, guide.scopeKey, enforcedRules(guide),
    route.encounters.map(fight => fight.id),
  ])).digest("hex");
}

export function checkedState(...args: Parameters<typeof validatedRun>) {
  const [source, guide] = args;
  const { progress, route } = validatedRun(...args);
  return { ...encodeState(progress), ruleDigest: ruleDigest(source, guide, route) };
}

export function verifyPinnedRoute(
  source: PlanSource, guide: PlanGuide, progress: Pick<RunProgress, "choices">, row: Pick<RunRecord, "state">,
) {
  const route = resolveRunRoute(source, guide, progress);
  const state = row.state;
  if (!state || typeof state !== "object" || Array.isArray(state) ||
      state.ruleDigest !== ruleDigest(source, guide, route)) {
    throw new RunError("stale", "The planning rules have changed. Your saved plan has been kept.");
  }
  return route;
}

/** Never silently reinterpret an imported plan as generic when its guide is archived or changes. */
type GuideDb = Pick<Prisma.TransactionClient, "questPlan" | "playerQuestPlan" | "tag">;

export async function currentGuide(
  db: GuideDb,
  source: PlanSource,
  scopeKey: string,
  original?: Original | null,
  sourceDigest?: string | null,
): Promise<PlanGuide> {
  if (original) {
    const binding = getLegacyBinding(source);
    if (!binding || binding.questPlanId !== original.questPlanId) unavailable();
    const guides = await loadBoundPlanGuides(source, binding, db);
    const guide = guides && findPlanGuide(guides, scopeKey);
    if (!guide || !await isLegacyImportCurrent(db, original.id, sourceDigest ?? null, source, binding, guide)) {
      unavailable();
    }
    return guide;
  }
  const guide = findPlanGuide(await loadPlanGuides(source, { db }), scopeKey);
  if (!guide) unavailable();
  return guide;
}

export async function verifiedRunRoute(db: GuideDb, source: PlanSource, row: RunRecord) {
  const run = verifyCurrentSource(source, row);
  const guide = await currentGuide(db, source, run.scopeKey, row.importedFrom, row.sourceDigest);
  const route = verifyPinnedRoute(source, guide, run, row);
  return { run, route };
}

export async function readCurrentRun(
  db: GuideDb,
  source: PlanSource,
  row: RunRecord,
  readOnly: boolean,
): Promise<ExplorerRun> {
  const { run, route } = await verifiedRunRoute(db, source, row);
  if (!readOnly) return run;
  if (!row.shareToken) unavailable();
  const active = new Set(route.encounters.map(e => e.id));
  return {
    ...run,
    id: "shared",
    shareToken: null,
    inactiveChoices: {},
    selections: Object.fromEntries(Object.entries(run.selections).filter(([id]) => active.has(id))),
  };
}

import type { Prisma } from "@prisma/client";
import { planSourceKey } from "./explorer-planning/graph";
import type { PlanSourceRef } from "./explorer-planning/route-types";
import { refSchema, runIdSchema, sameSource } from "./explorer-quest-runs/state";
import type { RunSummary } from "./explorer-quest-runs/types";
import {
  createInitialQuestRouteChoices, projectQuestRouteProgress,
  type QuestPlanningRouteSection, type QuestPlanningRouteEncounter, type QuestPlanningSavedRouteChoice,
} from "./quest-planning-route-progress";
import { questObjectiveScopeKey } from "./quest-objectives";

export const legacyScopeSelect = {
  id: true,
  playerId: true,
  questPlanId: true,
  scopeKey: true,
  questObjectiveId: true,
  questObjective: {
    select: { id: true, questPlanId: true, isVisible: true, slug: true, title: true },
  },
} satisfies Prisma.PlayerQuestPlanSelect;

// Only select the fields needed to identify the original binding. The public
// reader verifies sharing and the current source separately. Never fetch its token here.
export const legacyLinkSelect = {
  ...legacyScopeSelect,
  explorerRun: {
    select: {
      id: true, playerId: true, importedFromId: true, scopeKey: true,
      sourceKey: true, sourceRef: true, sourceVersion: true,
    },
  },
} satisfies Prisma.PlayerQuestPlanSelect;

type LegacyScope = Prisma.PlayerQuestPlanGetPayload<{ select: typeof legacyScopeSelect }>;
type LinkedPlan = Prisma.PlayerQuestPlanGetPayload<{ select: typeof legacyLinkSelect }>;

export function hasExactLegacyScope(plan: LegacyScope) {
  const objective = plan.questObjective;
  if (plan.questObjectiveId === null) return objective === null && plan.scopeKey === "base";
  return !!objective?.isVisible && !!objective.slug && objective.id === plan.questObjectiveId &&
    objective.questPlanId === plan.questPlanId && plan.scopeKey === questObjectiveScopeKey(objective.id);
}

export function personalQuestHref(questId: string, slug?: string | null) {
  return `/planning/quests/${encodeURIComponent(questId)}${slug ? `?objective=${encodeURIComponent(slug)}` : ""}`;
}

export function savedRunHref(id: string) {
  return "/planning/quests/saved/" + encodeURIComponent(id);
}

export function explorerPlanHref(ref: PlanSourceRef, target: { run: string } | { legacy: string }) {
  const tower = ref.kind === "tower";
  const id = tower ? ref.towerId : ref.questId;
  if (!id.trim() || id === "." || id === ".." || /[\\/]/.test(id)) return null;
  const query = new URLSearchParams();
  if (tower) query.set("block", String(ref.blockNumber));
  query.set("plan", "1");
  if ("run" in target) query.set("run", target.run);
  else query.set("legacy", target.legacy);
  return `/quests/${tower ? "towers/" : ""}${encodeURIComponent(id)}?${query}`;
}

/** A linked row must resolve exactly or fail closed, even if an old snapshot remains. */
export function importedPlanHref(plan: LinkedPlan, access: { owner: string } | { shared: RunSummary | null }) {
  const run = plan.explorerRun;
  if (!run || !hasExactLegacyScope(plan) || run.importedFromId !== plan.id ||
    run.playerId !== plan.playerId || run.scopeKey !== plan.scopeKey ||
    !runIdSchema.safeParse(run.id).success || !run.sourceVersion) return null;
  const ref = refSchema.safeParse(run.sourceRef);
  if (!ref.success || planSourceKey(ref.data) !== run.sourceKey) return null;
  if ("owner" in access) {
    return access.owner === plan.playerId ? explorerPlanHref(ref.data, { run: run.id }) : null;
  }
  const summary = access.shared;
  if (plan.scopeKey !== "base" || !summary || summary.id !== run.id || summary.scopeKey !== plan.scopeKey ||
    summary.sourceVersion !== run.sourceVersion || !sameSource(ref.data, summary.ref)) return null;
  return explorerPlanHref(ref.data, { legacy: plan.id });
}

/** A named classic pick is public only on its owner's current, valid base route. */
export function projectPublicBaseRoute(
  quest: { routeSections: QuestPlanningRouteSection[]; encounters: QuestPlanningRouteEncounter[] },
  savedRouteChoices: QuestPlanningSavedRouteChoice[],
) {
  const { routeSections, encounters } = quest;
  const paths = new Map<string, string>();
  for (const section of routeSections) {
    if (!section.paths.length) return null;
    for (const path of section.paths) paths.set(path.id, section.id);
  }
  if (savedRouteChoices.some(c => paths.get(c.questRoutePathId) !== c.questRouteSectionId) ||
      routeSections.some(section => section.parentPathId && !paths.has(section.parentPathId)) ||
      encounters.some(encounter => encounter.routePathId && !paths.has(encounter.routePathId))) return null;

  const routeChoices = createInitialQuestRouteChoices({ routeSections, savedRouteChoices });
  const route = projectQuestRouteProgress({ routeSections, encounters, routeChoices });
  return {
    activeEncounterIds: route.activeEncounterIds,
    routeChoices: route.visibleRouteSections.map(section => ({
      questRouteSectionId: section.id, questRoutePathId: routeChoices[section.id],
    })),
  };
}

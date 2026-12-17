import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { ImportRunInput, RunPick, RunSelection } from "../explorer-quest-runs/types";
import { questObjectiveScopeKey } from "../quest-objectives";
import { createInitialQuestRouteChoices, projectQuestRouteProgress } from "../quest-planning-route-progress";
import { enforcedRules, hasSwapModeConflict } from "./guide-rules";
import type { PlanGuide } from "./guide-types";
import { isLegacyBindingCurrent, resolveLegacyChoices, type LegacyBinding } from "./legacy-bindings";
import { resolveRoute, RouteError } from "./route";
import type { PlanSource } from "./route-types";

const choice = { questRouteSectionId: true, questRoutePathId: true } as const;

export const legacyDefinitionSelect = {
  id: true, status: true, teamLimit: true,
  routeSections: {
    orderBy: { order: "asc" },
    select: { id: true, parentPathId: true, paths: { orderBy: { order: "asc" }, select: { id: true } } },
  },
  encounters: {
    orderBy: { sequence: "asc" },
    select: { id: true, sequence: true, routePathId: true, defenderId: true },
  },
} satisfies Prisma.QuestPlanSelect;

export const legacyPlayerSelect = {
  id: true, playerId: true, questPlanId: true, scopeKey: true, questObjectiveId: true,
  questPlan: { select: legacyDefinitionSelect },
  questObjective: {
    select: {
      id: true, questPlanId: true, isVisible: true, endpointEncounterId: true,
      routeChoices: { select: { ...choice, isLocked: true } },
      routeRecommendations: { orderBy: { order: "asc" }, take: 1, select: { choices: { select: choice } } },
    },
  },
  routeChoices: { select: choice },
  encounters: { select: {
    questEncounterId: true, selectedChampionId: true, selectedChampionStars: true,
    prefightChampionId: true, prefightChampionStars: true, revivesUsed: true,
  } },
  synergyChampions: { select: { championId: true } },
} satisfies Prisma.PlayerQuestPlanSelect;

export type LegacyPlayerPlan = Prisma.PlayerQuestPlanGetPayload<{ select: typeof legacyPlayerSelect }>;

export class LegacyPortError extends Error {
  constructor(public readonly reason: "unavailable" | "scope" | "binding" | "route" | "collision" | "assignment" | "swapModeConflict") {
    super(reason);
  }
}

function pick(championId: number | null, stars: number | null): RunPick | null {
  if (championId === null && stars !== null) throw new LegacyPortError("assignment");
  return championId === null ? null : { championId, stars };
}

function selectionsByEncounter(plan: LegacyPlayerPlan, binding: LegacyBinding) {
  const rows = new Map<string, RunSelection>();
  for (const row of plan.encounters) {
    if (!Object.hasOwn(binding.encounters, row.questEncounterId) || rows.has(row.questEncounterId)) {
      throw new LegacyPortError("assignment");
    }
    rows.set(row.questEncounterId, {
      counter: pick(row.selectedChampionId, row.selectedChampionStars),
      prefight: pick(row.prefightChampionId, row.prefightChampionStars),
      revivesUsed: row.revivesUsed,
    });
  }
  for (const ids of Object.values(binding.aliases ?? {})) {
    // An absent pick on just one path must not silently acquire its sibling's pick.
    if (new Set(ids.map(id => JSON.stringify(rows.get(id)))).size !== 1) throw new LegacyPortError("collision");
  }
  return rows;
}

function projectRoute(source: PlanSource, binding: LegacyBinding, plan: LegacyPlayerPlan, guide: PlanGuide) {
  const { routeSections, encounters } = plan.questPlan;
  const objective = plan.questObjective;
  const saved = plan.routeChoices;
  const recommended = saved.length ? [] : objective?.routeRecommendations[0]?.choices ?? [];
  const locks = objective?.routeChoices.filter(c => c.isLocked) ?? [];
  for (const group of [saved, recommended, locks]) {
    if (!resolveLegacyChoices(binding, group)) throw new LegacyPortError("route");
  }
  // Recover the old planner's default *legacy path IDs* before translating them.
  // Never pick a native branch by array position or let the resolver fill a gap.
  const initial = createInitialQuestRouteChoices({ routeSections, savedRouteChoices: saved });
  for (const c of recommended) initial[c.questRouteSectionId] = c.questRoutePathId;
  for (const c of locks) {
    if (saved.some(s => s.questRouteSectionId === c.questRouteSectionId && s.questRoutePathId !== c.questRoutePathId)) {
      throw new LegacyPortError("route");
    }
    initial[c.questRouteSectionId] = c.questRoutePathId;
  }
  const old = projectQuestRouteProgress({ routeSections, encounters, routeChoices: initial });
  const translate = (sections: typeof routeSections) => resolveLegacyChoices(binding, sections.map(({ id }) =>
    ({ questRouteSectionId: id, questRoutePathId: initial[id] })));
  const visible = translate(old.visibleRouteSections);
  const all = translate(routeSections);
  if (!visible || !all) throw new LegacyPortError("route");

  const full = resolveRoute(source, { choices: { ...binding.fixedChoices, ...visible }, strict: true });
  const active = resolveRoute(source, { choices: full.choices, rules: guide.rules });
  if (!active.nodes.every((node, i) => full.nodes[i] === node)) throw new LegacyPortError("route");

  const endpoint = objective?.endpointEncounterId;
  const end = endpoint ? encounters.find(e => e.id === endpoint) : null;
  if ((endpoint && (!end || !old.activeEncounterIds.has(endpoint))) ||
      guide.rules.endEncounterId !== (endpoint ? binding.encounters[endpoint] : undefined)) {
    throw new LegacyPortError("route");
  }
  const expected = new Set(old.routeFilteredEncounters.filter(e => !end || e.sequence <= end.sequence)
    .map(e => binding.encounters[e.id]));
  const actual = new Set(active.encounters.map(e => e.id));
  for (const id of Object.values(binding.encounters)) {
    if (expected.has(id) !== actual.has(id)) throw new LegacyPortError("route");
  }
  const inactiveChoices = Object.fromEntries(Object.entries({ ...binding.fixedChoices, ...all })
    .filter(([from]) => !Object.hasOwn(active.choices, from)));
  return { choices: active.choices, inactiveChoices };
}

/** Object keys are unordered in Postgres JSONB. Keep semantic lists ordered. */
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value, (_key, item) => {
    if (!item || Array.isArray(item) || typeof item !== "object") return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  })).digest("hex");
}

export function projectLegacyRun(
  source: PlanSource, binding: LegacyBinding, plan: LegacyPlayerPlan, guide: PlanGuide,
): ImportRunInput {
  if (plan.questPlan.status !== "VISIBLE") throw new LegacyPortError("unavailable");
  if (hasSwapModeConflict(source, plan.questPlan)) throw new LegacyPortError("swapModeConflict");
  const objective = plan.questObjective;
  if (guide.demo || guide.scopeKey !== plan.scopeKey || plan.scopeKey !== questObjectiveScopeKey(plan.questObjectiveId) ||
      (plan.questObjectiveId === null ? objective !== null :
        !plan.questObjectiveId.trim() || !objective?.isVisible ||
        objective.id !== plan.questObjectiveId || objective.questPlanId !== plan.questPlanId)) {
    throw new LegacyPortError("scope");
  }
  if (plan.questPlanId !== binding.questPlanId || !isLegacyBindingCurrent(binding, plan.questPlan, source)) {
    throw new LegacyPortError("binding");
  }
  let route;
  try {
    route = projectRoute(source, binding, plan, guide);
  } catch (error) {
    if (error instanceof RouteError) throw new LegacyPortError("route");
    throw error;
  }
  const rows = selectionsByEncounter(plan, binding);
  const result = {
    playerId: plan.playerId, importedFromId: plan.id, ref: source.ref,
    sourceVersion: source.version, scopeKey: plan.scopeKey, ...route,
    selections: Object.fromEntries([...rows].map(([id, value]) => [binding.encounters[id], value])),
    synergyChampionIds: plan.synergyChampions.map(s => s.championId).sort((a, b) => a - b),
  };
  const aliases = Object.fromEntries(Object.entries(binding.aliases ?? {}).map(([id, ids]) => [id, [...ids].sort()]));
  const sourceDigest = digest({
    version: 1, binding: { ...binding, aliases }, result, oldSelections: Object.fromEntries(rows),
    oldChoices: Object.fromEntries(plan.routeChoices.map(c => [c.questRouteSectionId, c.questRoutePathId])),
    endpoint: objective?.endpointEncounterId ?? null, rules: enforcedRules(guide),
  });
  return { ...result, title: "Imported plan", sourceDigest };
}

/** Recheck only the immutable import baseline. Later edits to the new run are independent. */
export async function isLegacyImportCurrent(
  tx: Pick<Prisma.TransactionClient, "playerQuestPlan">,
  importedFromId: string, sourceDigest: string | null, source: PlanSource, binding: LegacyBinding, guide: PlanGuide,
): Promise<boolean> {
  if (!sourceDigest) return false;
  const plan = await tx.playerQuestPlan.findUnique({ where: { id: importedFromId }, select: legacyPlayerSelect });
  if (!plan) return false;
  try {
    return projectLegacyRun(source, binding, plan, guide).sourceDigest === sourceDigest;
  } catch (error) {
    if (error instanceof LegacyPortError) return false;
    throw error;
  }
}

import { effectiveTeamLimit, validateGuidePick } from "../explorer-planning/guide-rules";
import type { PlanGuide } from "../explorer-planning/guide-types";
import { resolveRoute } from "../explorer-planning/route";
import { isEpochRoute, isSoloRoute, routeEditConflict } from "../explorer-planning/route-eligibility";
import { RouteError } from "../explorer-planning/route-graph";
import type { PlanSource } from "../explorer-planning/route-types";
import { championRarityKey } from "../player-quest-selection";
import { runChampionStars, toRunRosterEntry } from "./champion";
import { RunError } from "./state";
import type { RunChampion, RunPick, RunProgress } from "./types";

function invalid(message: string): never {
  throw new RunError("invalid", message);
}

/** Only an actual walk can become active. Inactive picks remain private draft memory. */
export function resolveRunRoute(source: PlanSource, guide: PlanGuide, progress: Pick<RunProgress, "choices">) {
  try {
    return resolveRoute(source, { choices: progress.choices, rules: guide.rules, strict: true });
  } catch (error) {
    if (error instanceof RouteError) invalid("The selected route does not match this objective.");
    throw error;
  }
}

export function assignmentChampionIds(progress: RunProgress) {
  const ids = new Set(progress.synergyChampionIds);
  for (const { counter, prefight } of Object.values(progress.selections)) {
    if (counter) ids.add(counter.championId);
    if (prefight) ids.add(prefight.championId);
  }
  return [...ids];
}

function samePick(pick: RunPick, saved?: RunPick | null) {
  return saved?.championId === pick.championId && saved.stars === pick.stars;
}

/** Preserved legacy picks may have no rarity, or no remaining roster/catalog copy.
 * They cannot be manufactured by a client or copied to another fight. */
function checkPick(
  guide: PlanGuide,
  champions: Map<number, RunChampion>,
  id: string,
  role: "counter" | "prefight",
  pick: RunPick,
  saved?: RunPick | null,
) {
  const champion = champions.get(pick.championId);
  const unchanged = samePick(pick, saved);
  if (!champion || pick.stars == null || !runChampionStars(champion).includes(pick.stars)) {
    if (unchanged) return;
    invalid("Choose a playable champion and an owned or obtainable rarity.");
  }
  const decision = validateGuidePick(guide, toRunRosterEntry(champion, pick.stars), id, role, {
    preserveWheelPick: unchanged, preserveTowerPick: unchanged,
  });
  if (!decision.valid) invalid(decision.reason);
}

export function validatedRun(
  source: PlanSource,
  guide: PlanGuide,
  progress: RunProgress,
  catalog: RunChampion[],
  previous?: RunProgress,
  options: { recheckEligibility?: boolean } = {},
) {
  const route = resolveRunRoute(source, guide, progress);
  const inactiveChoices = { ...progress.inactiveChoices };
  const reachableEdge = (from: string, to: string) => route.availableEdges.some(e => e.from === from && e.to === to);
  for (const [from, to] of Object.entries(previous?.inactiveChoices ?? {})) {
    if (!Object.hasOwn(route.choices, from) && !reachableEdge(from, to)) inactiveChoices[from] ??= to;
  }
  for (const [from, to] of Object.entries(inactiveChoices)) {
    if (Object.hasOwn(route.choices, from) || !Object.hasOwn(source.nodes, from) ||
        source.nodes[from].next.length < 2 || !source.nodes[from].next.includes(to) ||
        (!reachableEdge(from, to) && previous?.inactiveChoices[from] !== to)) {
      invalid("A saved branch does not belong to this route.");
    }
  }

  const champions = new Map(catalog.map(champion => [champion.id, champion]));
  const active = new Set(route.encounters.map(fight => fight.id));
  const solo = isSoloRoute(source);
  // Only edits of an existing run may keep its old eligibility exceptions.
  // Private branch memory and unrelated legacy layouts keep their original handling.
  const recheck = options.recheckEligibility && (solo || isEpochRoute(source) || !!guide.towerRestriction);
  const available = new Set(route.availableNodes.flatMap(node => source.nodes[node].encounterIds));
  const team = new Set(progress.synergyChampionIds);
  if (Object.keys(progress.synergyStars ?? {}).some(key => String(Number(key)) !== key || !team.has(Number(key)))) {
    invalid("Choose a rarity only for an assigned synergy champion.");
  }
  for (const id of team) {
    const champion = champions.get(id);
    const rarity = progress.synergyStars?.[id];
    const unchanged = !recheck && previous?.synergyChampionIds.includes(id) && previous.synergyStars?.[id] === rarity;
    const stars = champion ? runChampionStars(champion) : [];
    if (!champion || !stars.length || (rarity != null && !stars.includes(rarity))) {
      if (unchanged) continue;
      invalid("Choose a playable synergy champion with an eligible rarity.");
    }
    if (rarity == null && !unchanged) invalid("Choose a rarity for this synergy champion.");
    const candidates = rarity == null ? stars : [rarity];
    if (!candidates.some(star => validateGuidePick(guide, toRunRosterEntry(champion, star), null, "synergy", {
      preserveTowerPick: unchanged,
    }).valid)) {
      invalid("This synergy champion does not meet the objective requirements.");
    }
  }

  const selections = { ...progress.selections };
  const consumed = new Set<string>();
  // A partial objective may hide the rest of an older route. A client cannot
  // clear inaccessible assignments by leaving them out of its editable form.
  for (const [id, saved] of Object.entries(previous?.selections ?? {})) {
    if (!available.has(id)) selections[id] ??= saved;
  }
  for (const [id, selection] of Object.entries(selections)) {
    const saved = previous?.selections[id];
    const { counter, prefight } = selection;
    if (!available.has(id)) {
      // A partial objective can hide existing continuation data. Never invent or change it.
      if (!saved || selection.revivesUsed !== saved.revivesUsed ||
          (counter ? !samePick(counter, saved.counter) : saved.counter) ||
          (prefight ? !samePick(prefight, saved.prefight) : saved.prefight)) {
        invalid("This encounter is outside the current quest or objective.");
      }
      continue;
    }
    if (guide.unlimitedSwaps) {
      // This rule comes from a verified classic definition. An unknown
      // native team limit by itself says nothing about copy consumption.
      if (prefight && (!counter || !samePick(prefight, counter))) {
        invalid("For Unlimited Swaps, use the same counter and rarity for the pre-fight.");
      }
      const key = championRarityKey(counter?.championId, counter?.stars);
      if (key && active.has(id)) {
        if (consumed.has(key)) invalid("This champion rarity is already used on this route.");
        consumed.add(key);
      }
    } else if (!solo && counter && prefight && counter.championId === prefight.championId) {
      invalid("Choose different champions for the counter and pre-fight.");
    }
    for (const role of ["counter", "prefight"] as const) {
      const pick = selection[role];
      if (!pick) continue;
      checkPick(guide, champions, id, role, pick, recheck && active.has(id) ? undefined : saved?.[role]);
      if (active.has(id)) team.add(pick.championId);
    }
  }
  const limit = effectiveTeamLimit(source, guide);
  if (team.size > limit) invalid(`The active route allows up to ${limit} champions.`);
  const conflict = routeEditConflict(source, {
    route, selections, synergyChampionIds: progress.synergyChampionIds, synergyStars: progress.synergyStars,
    saved: options.recheckEligibility ? undefined : previous,
  }, catalog);
  if (conflict) invalid(conflict);
  const validated: RunProgress = {
    choices: route.choices,
    inactiveChoices,
    selections,
    synergyChampionIds: progress.synergyChampionIds,
    ...(progress.synergyStars && { synergyStars: progress.synergyStars }),
  };
  return { progress: validated, route };
}

export function validateRunProgress(...args: Parameters<typeof validatedRun>): RunProgress {
  return validatedRun(...args).progress;
}

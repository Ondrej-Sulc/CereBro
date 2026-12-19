import type { RunChampion, RunPick, RunProgress } from "../explorer-quest-runs/types";
import { championRarityKey } from "../player-quest-selection";
import type { PlanSource, ResolvedRoute } from "./route-types";
import { isWheelLayout } from "./wheel-rules";

type Source = Pick<PlanSource, "key" | "version">;
type Draft = Pick<RunProgress, "selections" | "synergyChampionIds" | "synergyStars"> & {
  route: Pick<ResolvedRoute, "encounters" | "nodes" | "choices">;
  saved?: RunProgress | null;
};
type Replacement = { role: "counter" | "prefight" | "synergy"; fightId: string | null; pick: RunPick };

// Only these reviewed layouts have a single active champion and elimination between fights.
// A null run cap, a one-person entry limit or a choice tile alone does not establish that.
// https://playcontestofchampions.com/news/the-crucible/
// https://forums.playcontestofchampions.com/en/discussion/400356/enter-the-act-8-crucible-august-13th
// https://playcontestofchampions.com/news/v51-0-release-notes/
const crucibleVersions = new Map([
  ["quest:me_crucible_ch01_q01", "80e673f41348d5d9bfd234094492dd7a69f1ab908c55c0f2b613f6f1882aa414"],
  ["quest:me_crucible_ch01_q02", "6656fdb1e5b4a63a4a48f255d154c349ef243ea2a21c216df1707ecf615bf637"],
  ["quest:me_crucible_ch02_q01", "8315da58b5f462ff9b1df688f968da8b5c3a3af94a2a1e823d9a7ec01ea72bd9"],
  ["quest:me_crucible_ch02_q02", "9132eccd9f93049c203c15a34a0c471c1dc9dcf1578a05c516e3fb39b08bfc4c"],
]);

export function isSoloRoute(source: Source) {
  const version = crucibleVersions.get(source.key);
  return isWheelLayout(source) || (version !== undefined && version === source.version);
}

export function hasSingleUseCounters(source: Source) {
  return isSoloRoute(source);
}

function same(a?: RunPick | null, b?: RunPick | null) {
  return a?.championId === b?.championId && a?.stars === b?.stars;
}

// Preserve existing assignments only in their saved context. A path change can
// activate a previously dormant copy or put a shared defender behind a new gate.
function savedOnRoute({ saved, route }: Draft) {
  if (!saved || Object.keys(saved.choices).length !== Object.keys(route.choices).length) return;
  if (Object.entries(route.choices).every(([from, to]) => saved.choices[from] === to)) return saved;
}

const noSynergy = "This path allows one champion at a time. There is no separate synergy slot.";
function prefightError(index: number) {
  return `Fight ${index + 1} allows only the counter's own pre-fight. Choose the same champion and rarity.`;
}
function duplicateError(a: number, b: number) {
  return `Fights ${Math.min(a, b) + 1} and ${Math.max(a, b) + 1} use the same champion rarity. Choose a different copy.`;
}

function soloConflict(draft: Draft, saved?: RunProgress, replacement?: Replacement) {
  const { encounters } = draft.route;
  if (replacement) {
    const { role, fightId, pick } = replacement;
    if (role === "synergy") return noSynergy;
    const index = encounters.findIndex(f => f.id === fightId);
    if (index < 0) return "Choose a fight on the active path.";
    if (role === "prefight") {
      return same(pick, draft.selections[encounters[index].id]?.counter) ? null : prefightError(index);
    }
    // Changing the counter also clears any incompatible paired pre-fight.
    // A conflict between two other fights must not prevent this repair.
    const other = encounters.findIndex(f => f.id !== fightId && same(pick, draft.selections[f.id]?.counter));
    return other < 0 ? null : duplicateError(index, other);
  }
  if (draft.synergyChampionIds.some(id =>
    !saved?.synergyChampionIds.includes(id) || saved.synergyStars?.[id] !== draft.synergyStars?.[id])) {
    return noSynergy;
  }
  const used = new Map<string, { index: number; unchanged: boolean }>();
  for (const [index, { id }] of encounters.entries()) {
    const { counter, prefight } = draft.selections[id] ?? {};
    const old = saved?.selections[id];
    const unchanged = same(counter, old?.counter);
    if (counter && !unchanged && counter.stars == null) return `Choose a rarity for the counter in fight ${index + 1}.`;
    if (prefight && !same(prefight, counter) && !(unchanged && same(prefight, old?.prefight))) {
      return prefightError(index);
    }
    const key = championRarityKey(counter?.championId, counter?.stars);
    if (!key) continue;
    const prior = used.get(key);
    if (prior && !(unchanged && prior.unchanged)) return duplicateError(prior.index, index);
    used.set(key, { index, unchanged });
  }
  return null;
}

// me_pain2024_fin_quest has a fixed team of three. Its hasTags and hasRarity
// barriers are independent. Match the walked coordinates, never a path label,
// example index or defender (multiple paths share the same placements).
export function isEpochRoute(source: Source) {
  return source.key === "quest:me_pain2024_fin_quest" &&
    source.version === "d7fbb51710d7eb987c1c2bf293a870295a9b0ad61032c64b27e604083b992231";
}

const classGates = new Map<string, string[]>([
  ["18,47", ["SCIENCE", "TECH"]],
  ["27,47", ["SKILL", "COSMIC"]],
  ["36,47", ["MYSTIC", "MUTANT"]],
]);
const starGates = new Map([["13,42", 2], ["23,42", 2], ["33,42", 2], ["21,42", 3], ["31,42", 3], ["41,42", 3]]);

function epochConflict(draft: Draft, saved: RunProgress | undefined, champions: readonly RunChampion[], replacement?: Replacement) {
  const { nodes, encounters } = draft.route;
  const classes = classGates.get(nodes.find(node => classGates.has(node)) ?? "");
  const minimum = starGates.get(nodes.find(node => starGates.has(node)) ?? "") ?? 0;
  const team = new Set<string>(), belowSeven = new Set<string>();
  let changed = false, newLower = false, wrongClass = false, missingRarity = false;
  let replacedKey: string | undefined;
  const keyOf = (pick: RunPick) => championRarityKey(pick.championId, pick.stars) ?? String(pick.championId);
  function add(pick: RunPick, unchanged: boolean) {
    if (!unchanged) {
      changed = true;
      if (pick.stars == null) missingRarity = true;
      const champion = champions.find(c => c.id === pick.championId);
      if (classes && (!champion || !classes.includes(champion.class))) wrongClass = true;
    }
    const key = keyOf(pick);
    team.add(key);
    if (pick.stars != null && pick.stars < 7) {
      belowSeven.add(key);
      if (!unchanged) newLower = true;
    }
  }
  for (const { id } of encounters) {
    for (const role of ["counter", "prefight"] as const) {
      const pick = draft.selections[id]?.[role];
      if (!pick) continue;
      if (replacement?.fightId === id && replacement.role === role) replacedKey = keyOf(pick);
      else add(pick, !!replacement || same(pick, saved?.selections[id]?.[role]));
    }
  }
  for (const id of draft.synergyChampionIds) {
    const stars = draft.synergyStars?.[id];
    add({ championId: id, stars: stars ?? null },
      !!replacement || (!!saved?.synergyChampionIds.includes(id) && saved.synergyStars?.[id] === stars));
  }
  // For a preview, other assignments occupy slots but only the proposed copy
  // is checked for class. A player may need to repair several assignments.
  const originalSize = team.size + (replacedKey && !team.has(replacedKey) ? 1 : 0);
  if (replacement) add(replacement.pick, false);
  if (wrongClass && classes) return `This path requires all three champions to be ${classes.join(" or ")}.`;
  if (missingRarity) return "Choose a rarity for each assigned champion to check this path's 7★ requirement.";
  if (changed && team.size > 3 && (!replacement || team.size > originalSize)) {
    return "This path allows three champion copies. Free a slot to use a different copy.";
  }
  if (newLower && belowSeven.size > 3 - minimum) return `This path requires at least ${minimum} of 3 champions to be 7★. Choose a 7★ copy.`;
  return null;
}

/** Report all active issues, or only conflicts caused by a proposed replacement. */
export function routeEligibilityConflict(
  source: Source, draft: Draft, champions: readonly RunChampion[], replacement?: Replacement,
): string | null {
  if (isSoloRoute(source)) return soloConflict(draft, undefined, replacement);
  if (isEpochRoute(source)) return epochConflict(draft, undefined, champions, replacement);
  return null;
}

/** Only owner edits may retain a saved violation, even while the draft warns about it. */
export function routeEditConflict(source: Source, draft: Draft, champions: readonly RunChampion[]): string | null {
  if (isSoloRoute(source)) return soloConflict(draft, savedOnRoute(draft));
  if (isEpochRoute(source)) return epochConflict(draft, savedOnRoute(draft), champions);
  return null;
}

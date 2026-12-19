import { validateGuidePick } from "@/lib/explorer-planning/guide-rules";
import { routeEligibilityConflict } from "@/lib/explorer-planning/route-eligibility";
import { runChampionStars, toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import {
  unlimitedSwapsSelectionConflictReason, validateRosterEntryForQuestSelection,
  type QuestSelectionAssignment, type QuestSelectionRosterEntry,
} from "@/lib/player-quest-selection";
import type { GuideAdvice } from "@/lib/explorer-planning/guide-types";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { activeTeam, type Draft } from "./run-draft";
import type { Planner } from "./use-run-planner";

export type PickKind = "counter" | "prefight" | "synergy";
export type Filter = "all" | "owned" | "team" | "suggested" | "featured" | "popular";
export type PickCandidate = ReturnType<typeof candidate>;
type Options = {
  filter?:Filter;
  // The displayed subset may omit teammates that affect gate eligibility.
  route?:Pick<Planner,"source" | "champions" | "pairedPrefight" | "readOnly">;
};

/** Advisory fit is separate from the rules that actually govern an assignment. */
export function fitsAdvice(advice:GuideAdvice, fight:string, entry:QuestSelectionRosterEntry) {
  return validateRosterEntryForQuestSelection(entry,advice.restrictions ?? {},advice.encounters[fight]?.restrictions).valid;
}

// The inline guide and the full roster must evaluate the same replacement,
// including any currently occupied slot the replacement would free.
export function pickCandidates(champions: RunChampion[], draft: Draft, kind: PickKind, limit: number,
  advice?: GuideAdvice, options:Options = {}) {
  const replacing = kind !== "synergy" && draft.focus ? {
    fightId:draft.focus, role:kind, pairedPrefight:options.route?.pairedPrefight,
  } : undefined;
  const occupied = activeTeam(draft, replacing);
  const swaps = draft.guide.unlimitedSwaps ? draft.route.encounters.map(({id}) => {
    const counter = draft.selections[id]?.counter;
    return {questEncounterId:id, selectedChampionId:counter?.championId, selectedChampionStars:counter?.stars};
  }) : null;
  return { occupied, candidates:champions.map(champion =>
    candidate(champion, draft, kind, occupied, limit, swaps, advice, options)) };
}

function candidate(champion: RunChampion, draft: Draft, kind: PickKind, occupied: Set<number>, limit: number,
  swaps:QuestSelectionAssignment[] | null, advice:GuideAdvice | undefined, {filter,route}:Options) {
  const role = kind === "counter" ? "prefight" : "counter";
  const fight = kind !== "synergy" ? draft.focus : null;
  let reason: string | null = null;
  if (!swaps && !route?.pairedPrefight && fight && draft.selections[fight]?.[role]?.championId === champion.id) {
    reason = "Use different champions for the counter and pre-fight.";
  } else if (kind === "synergy" && draft.synergyChampionIds.includes(champion.id)) {
    reason = "Already on the team for synergy.";
  } else if (occupied.size >= limit && !occupied.has(champion.id)) {
    reason = `The team has ${limit} champions. Free a slot to add another.`;
  }
  // Calculate the summary from the visible copies. A manual 7★ cannot
  // qualify an owned 6★ when browsing only the player's roster.
  const rarities = runChampionStars(champion).filter(stars =>
    filter !== "owned" || champion.owned.some(owned => owned.stars === stars));
  const copies = rarities.map(stars => {
    const entry = toRunRosterEntry(champion, stars);
    const check = validateGuidePick(draft.guide, entry, fight, kind);
    const conflict = swaps && fight ? unlimitedSwapsSelectionConflictReason({
      encounters:swaps,
      replacement:{
        field:kind === "counter" ? "selectedChampionId" : "prefightChampionId",
        questEncounterId:fight, championId:champion.id, championStars:stars,
      },
    }) : null;
    const blocked = reason ?? conflict ?? (check.valid ? null : check.reason) ??
      (route && !route.readOnly ? routeEligibilityConflict(route.source,draft,route.champions,{
        role:kind,fightId:fight,pick:{championId:champion.id,stars},
      }) : null);
    const outside = !blocked && kind === "counter" && !!fight && !!advice && !fitsAdvice(advice,fight,entry);
    return { stars, rank:entry.rank, owned:!entry.isUnowned, outside, error:blocked };
  }).sort((a,b) => Number(b.owned)-Number(a.owned) || b.stars-a.stars);
  const hasEligible = copies.some(copy => !copy.error);
  const outside = copies.some(copy => copy.outside) && !copies.some(copy => !copy.error && !copy.outside);
  return { champion, copies, hasEligible, outside, owned:copies.some(copy => copy.owned && !copy.error),
    reason:hasEligible ? null : copies[0]?.error ?? "No playable rarity is recorded." };
}

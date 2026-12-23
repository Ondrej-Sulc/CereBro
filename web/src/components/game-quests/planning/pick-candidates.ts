import { validateGuidePick } from "@/lib/explorer-planning/guide-rules";
import { isEpochRoute, routeEligibilityConflict } from "@/lib/explorer-planning/route-eligibility";
import { runChampionStars, toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import {
  championRarityKey, unlimitedSwapsSelectionConflictReason, validateRosterEntryForQuestSelection,
  type QuestSelectionAssignment, type QuestSelectionRosterEntry,
} from "@/lib/player-quest-selection";
import type { GuideAdvice } from "@/lib/explorer-planning/guide-types";
import type { RouteEncounter } from "@/lib/explorer-planning/route-types";
import type { RunChampion, RunPick } from "@/lib/explorer-quest-runs/types";
import { activeTeam, type Draft } from "./run-draft";
import type { Planner } from "./use-run-planner";

export type PickKind = "counter" | "prefight" | "synergy";
export type PickSource = "all" | "team" | "suggested" | "featured" | "popular";
export type PickCandidate = ReturnType<typeof candidate>;
export type CopyFilter = (championId:number,stars:number,isAwakened?:boolean)=>boolean;
type Options = {
  filter?:PickSource;
  ownedOnly?:boolean;
  matchesCopy?:CopyFilter;
  // The displayed subset may omit teammates that affect gate eligibility.
  route?:Pick<Planner,"source" | "champions" | "pairedPrefight" | "readOnly">;
};

export type FightRole = Exclude<PickKind,"synergy">;
type Assignment = { fight:RouteEncounter; index:number; role:FightRole; pick:RunPick };
export type TeamSlot = { pick:RunPick; assignments:Assignment[]; synergy?:RunPick };

function visitTeam(draft:Draft, assigned:(pick:RunPick,role:FightRole,index:number)=>void, synergy:(pick:RunPick)=>void) {
  for (const [index,fight] of draft.route.encounters.entries()) {
    const row = draft.selections[fight.id];
    if (row?.counter) assigned(row.counter,"counter",index);
    if (row?.prefight) assigned(row.prefight,"prefight",index);
  }
  for (const championId of draft.synergyChampionIds) {
    synergy({championId,stars:draft.synergyStars[championId] ?? null});
  }
}

// Epoch counts copies. Other teams keep one slot per champion, even if a
// different star level is assigned later on the route.
export function teamSlots(draft:Draft, byCopy:boolean) {
  const slots = new Map<string,TeamSlot>();
  function slotFor(pick:RunPick) {
    const rarity = byCopy ? championRarityKey(pick.championId,pick.stars) : null;
    const key = rarity ?? String(pick.championId);
    let slot = slots.get(key);
    if (!slot) {
      slot = {pick,assignments:[]};
      slots.set(key,slot);
    }
    return slot;
  }
  visitTeam(draft, (pick,role,index) => {
    slotFor(pick).assignments.push({fight:draft.route.encounters[index],index,role,pick});
  }, pick => { slotFor(pick).synergy = pick; });
  return slots;
}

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
  // Badges always identify an assigned rarity, even when two rarities
  // share one champion slot. Only Epoch limits the Team filter by copy.
  const teamCopies = new Set<string>();
  function addCopy(pick:RunPick) {
    const key = championRarityKey(pick.championId,pick.stars);
    if (key) teamCopies.add(key);
  }
  visitTeam(draft,addCopy,addCopy);
  const swaps = draft.guide.unlimitedSwaps ? draft.route.encounters.map(({id}) => {
    const counter = draft.selections[id]?.counter;
    return {questEncounterId:id, selectedChampionId:counter?.championId, selectedChampionStars:counter?.stars};
  }) : null;
  return { occupied, candidates:champions.map(champion =>
    candidate(champion, draft, kind, occupied, limit, swaps, advice, options, teamCopies)) };
}

function candidate(champion: RunChampion, draft: Draft, kind: PickKind, occupied: Set<number>, limit: number,
  swaps:QuestSelectionAssignment[] | null, advice:GuideAdvice | undefined, {filter,ownedOnly,route,matchesCopy}:Options,
  teamCopies:ReadonlySet<string>) {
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
  const onTeam = (stars:number) => teamCopies.has(championRarityKey(champion.id,stars)!);
  const exactTeam = filter === "team" && route && isEpochRoute(route.source);
  const rarities = runChampionStars(champion).filter(stars => {
    if (exactTeam && !onTeam(stars)) return false;
    const owned = champion.owned.find(copy => copy.stars === stars);
    if (ownedOnly && !owned) return false;
    return !matchesCopy || matchesCopy(champion.id,stars,owned?.isAwakened);
  });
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
    return { stars, teamCopy:onTeam(stars), rank:entry.rank, owned:!entry.isUnowned, outside, error:blocked };
  }).sort((a,b) => Number(b.owned)-Number(a.owned) || b.stars-a.stars);
  const hasEligible = copies.some(copy => !copy.error);
  const outside = copies.some(copy => copy.outside) && !copies.some(copy => !copy.error && !copy.outside);
  return { champion, copies, hasEligible, outside, owned:copies.some(copy => copy.owned && !copy.error),
    reason:hasEligible ? null : copies[0]?.error ?? "No playable rarity is recorded." };
}

import type { ChampionClass } from "@prisma/client";
import { isChampionObtainableAs } from "../champion-obtainable";
import {
  validateRosterEntryForQuestSelection, type QuestSelectionChampion,
  type QuestSelectionRestrictions, type QuestSelectionRosterEntry, type QuestSelectionValidation,
} from "../player-quest-selection";
import type { PlanGuide } from "./guide-types";
import type { PlanSource } from "./route-types";
import { wheelPickError, wheelRulesForSource } from "./wheel-rules";

const towerClasses = new Map<string, ChampionClass>([
  ["cosmic", "COSMIC"], ["skill", "SKILL"], ["trained", "SKILL"], ["mutant", "MUTANT"],
  ["tech", "TECH"], ["mystic", "MYSTIC"], ["science", "SCIENCE"], ["chemical", "SCIENCE"],
]);

export function towerAttackerRestriction(
  { ref, heroRestrictions, encounters }: Pick<PlanSource, "ref" | "heroRestrictions" | "encounters">,
): PlanGuide["towerRestriction"] {
  if (ref.kind !== "tower") return;
  if (ref.towerId === "event_ggsfa1" && (ref.blockNumber === 1 || ref.blockNumber === 2) &&
      encounters.length === 1 && encounters[0].kind === "floor" && heroRestrictions === "green_goblin_stellar:t7") {
    return { gameId: "green_goblin_stellar", stars: 7, label: "7★ Green Goblin (Stellar-Forged)" };
  }
  // These literal hero restrictions map to unique Alliance Wars tag names in tags.json.
  // Membership comes from each champion's current tags. Other blocks only apply tactic modifiers.
  if (ref.towerId === "challenge_saga") {
    if (ref.blockNumber === 1 && heroRestrictions === "aw_meteor") return { tag: "Meteor", label: "#Meteor attackers" };
    if (ref.blockNumber === 4 && heroRestrictions === "aw_water") return { tag: "Water", label: "#Water attackers" };
  }
}

export function basePlanGuide(source: PlanSource): PlanGuide {
  const towerClass = source.ref.kind === "tower" && towerClasses.get(source.heroRestrictions ?? "");
  const towerRestriction = towerAttackerRestriction(source);
  const wheelRules = wheelRulesForSource(source);
  return {
    scopeKey: "base", slug: "base", title: "Base Quest", shortTitle: null,
    description: null, imageUrl: null, demo: false, teamLimit: source.teamLimit,
    allowPrefights: true, rules: {}, recommendations: [], encounters: {},
    ...(source.championRequirement && { championRequirement: source.championRequirement }),
    ...(towerRestriction && { towerRestriction }),
    ...(wheelRules && { wheelRules }),
    restrictions: { teamLimit: source.teamLimit, ...(towerClass && { requiredClasses: [towerClass] }) },
  };
}

export function findPlanGuide(guides: readonly PlanGuide[], scopeKey?: string | null): PlanGuide | null {
  return guides.find(guide => guide.scopeKey === (scopeKey ?? "base")) ?? null;
}

/** Apply the planner default outside the recorded source and guide rules so saved runs can reopen for correction. */
export function effectiveTeamLimit(source: PlanSource, guide: PlanGuide): number {
  const fallback = guide.unlimitedSwaps ? undefined : source.defaultTeamLimit;
  return Math.min(source.teamLimit ?? fallback ?? Infinity, guide.teamLimit ?? Infinity);
}

/** The original planner uses an explicit null for Unlimited Swaps, incompatible with a fixed native team. */
export function hasSwapModeConflict(source: PlanSource, quest: { teamLimit?: number | null }): boolean {
  return source.teamLimit != null && quest.teamLimit === null;
}

function normalizedRestrictions(scope?: QuestSelectionRestrictions | null) {
  const classes = [...(scope?.requiredClasses ?? [])].sort();
  const tags = scope?.requiredTags?.map(tag => String(tag.id)).sort() ?? [];
  if (!classes.length && !tags.length && scope?.minStarLevel == null && scope?.maxStarLevel == null) return null;
  return [scope?.minStarLevel, scope?.maxStarLevel, classes, tags, tags.length > 1 && (scope?.requiredTagMode ?? "ALL")];
}

/** Stable eligibility for the import digest and equivalent-card detection. Excludes display and suggestions.
 * The native Wheel layout and Tower heroRestrictions are pinned by source version. Keep saved links valid. */
export function enforcedRules(guide: PlanGuide): string {
  const requirement = guide.championRequirement;
  return JSON.stringify([
    guide.teamLimit, guide.unlimitedSwaps === true, guide.allowPrefights, guide.rules.endEncounterId,
    Object.entries(guide.rules.required ?? {}).sort(),
    guide.requiredTeam?.stars, guide.requiredTeam?.members.map(member => member.gameId).sort(),
    requirement?.resolved ? requirement.groups.map(group => [...group].sort()).sort() : null,
    normalizedRestrictions(guide.restrictions), normalizedRestrictions(guide.restrictions.objective),
    Object.entries(guide.encounters).flatMap(([id, fight]) => {
      const limits = normalizedRestrictions(fight.restrictions);
      return limits ? [[id, limits]] : [];
    }).sort(),
  ]);
}

type GuidePick = QuestSelectionRosterEntry & {
  champion: QuestSelectionChampion & { gameId?: string | null; isPlayable?: boolean };
};

// The game-only projection encodes alternatives as groups of simultaneous conditions.
// Keep non-contiguous rarities intact. Unresolved expressions remain display-only.
const rarities = new Map([
  ["common", 1], ["uncommon", 2], ["rare", 3], ["epic", 4], ["legendary", 5], ["t6", 6], ["t7", 7],
]);

function meetsRequirement(entry: GuidePick, groups: string[][]) {
  return !groups.length || groups.some(group => group.every(token => {
    if (token === "carina_white") return entry.champion.gameId === token;
    if (token === "tg_deathless") return entry.champion.tags?.some(tag => tag.name === "Deathless");
    const rarity = rarities.get(token);
    return rarity === undefined || rarity === entry.stars;
  }));
}

/** Validate one roster candidate. Run validation also checks ownership, active route and team composition. */
export function validateGuidePick(
  guide: PlanGuide,
  entry: GuidePick,
  encounterId?: string | null,
  kind: "counter" | "prefight" | "synergy" = "counter",
  options?: { preserveWheelPick?: boolean; preserveTowerPick?: boolean },
): QuestSelectionValidation {
  if (entry.championId !== entry.champion.id || entry.champion.isPlayable === false) {
    return { valid: false, reason: "Choose a playable champion." };
  }
  if (!Number.isInteger(entry.stars) || entry.stars < 1 || entry.stars > 7 ||
      (entry.isUnowned && !isChampionObtainableAs({ obtainable: entry.champion.obtainable ?? [] }, entry.stars))) {
    return { valid: false, reason: "Choose an available champion rarity." };
  }
  if (kind === "prefight" && !guide.allowPrefights) {
    return { valid: false, reason: "This plan does not allow prefights." };
  }
  const tower = guide.towerRestriction;
  if (tower && !options?.preserveTowerPick) {
    if ("tag" in tower) {
      if (!entry.champion.tags?.some(tag => tag.name === tower.tag)) {
        return { valid: false, reason: `Choose a champion with the #${tower.tag} tag.` };
      }
    } else if (entry.champion.gameId !== tower.gameId || entry.stars !== tower.stars) {
      return { valid: false, reason: `Choose ${tower.label}.` };
    }
  }
  const team = guide.requiredTeam;
  if (team && (entry.stars !== team.stars || !team.members.some(member => member.gameId === entry.champion.gameId))) {
    return { valid: false, reason: `Choose a ${team.stars}★ member of the required team for ${guide.title}.` };
  }
  const requirement = guide.championRequirement;
  if (requirement?.resolved && !meetsRequirement(entry, requirement.groups)) {
    return { valid: false, reason: requirement.label };
  }
  const fightId = kind === "synergy" ? null : encounterId;
  // Only an unchanged saved assignment may keep its pre-existing tag mismatch.
  if (fightId && guide.wheelRules && !options?.preserveWheelPick) {
    const reason = wheelPickError(guide, entry, fightId);
    if (reason) return { valid: false, reason };
  }
  const fight = fightId ? guide.encounters[fightId] : undefined;
  return validateRosterEntryForQuestSelection(entry, guide.restrictions, fight?.restrictions);
}

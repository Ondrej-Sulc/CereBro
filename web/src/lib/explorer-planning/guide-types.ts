import type { QuestSelectionQuest, QuestSelectionRestrictions } from "../player-quest-selection";
import type { PlanSource, RouteChoices, RouteRules } from "./route-types";

/** Distinct accounts with active counters at this placement. An account can try several
 * champions. No denominator is published when all champion counts are suppressed. */
export type CounterStats = {
  playerCount: number | null;
  picks: { championId: number; playerCount: number }[];
  featuredIds: number[];
  /** Beta only. UTC capture time when this fight's figures and Featured flags come from Classic. */
  classicSnapshotAt?: string;
};

export type EncounterGuide = {
  headline: string | null;
  tips: string | null;
  counterIds: number[];
  /** Display-only advice from the original encounter, independent of eligibility. */
  recommendedTags?: string[];
  /** Classic author assessment. It has no effect on fight or team rules. */
  difficulty?: "EASY" | "NORMAL" | "HARD";
  videos: { url: string }[];
  restrictions: QuestSelectionRestrictions;
};

/** An optional, separately authored guide. Its identity and contents never become saved run rules. */
export type GuideAdvice = {
  key: string;
  /** Shared fight totals, with featured picks specific to this published variant. */
  counterStats?: Record<string, CounterStats>;
  /** Public variant name, independent of the run and its objective. */
  slug?: string;
  /** Fresh, reviewed route only. Never includes a run, profile or share address. */
  guideHref?: string;
  /** Advice about the classic guide's team. Only PlanGuide restrictions govern a saved run. */
  restrictions?: QuestSelectionRestrictions;
  title: string;
  videoUrl: string | null;
  encounters: Record<string, EncounterGuide>;
};

/** Safe to serialize. A scope identifies rules, never a particular saved run. */
export type PlanGuide = {
  scopeKey: string;
  /** Display only. Keyed by exact placement, region or floor within this scope. */
  counterStats?: Record<string, CounterStats>;
  slug: string;
  title: string;
  shortTitle: string | null;
  description: string | null;
  imageUrl: string | null;
  /** Canonical public video for the whole plan, independent of fight chapters. */
  videoUrl?: string | null;
  /** One or more independently reviewed variants for this exact map and scope. */
  advice?: GuideAdvice[];
  demo: boolean;
  /** Existing runs can still resolve this scope if a matching published objective takes its place. */
  hiddenFromPicker?: boolean;
  teamLimit: number | null;
  /** Explicit legacy mode. Native maps with unknown run caps do not opt in. */
  unlimitedSwaps?: boolean;
  allowPrefights: boolean;
  /** Full challenge roster, distinct from a team size cap. Drafts may be incomplete. */
  requiredTeam?: { stars: number; members: { gameId: string; name: string }[] };
  championRequirement?: PlanSource["championRequirement"];
  towerRestriction?: { gameId: string; stars: number; label: string } | { tag: "Meteor" | "Water"; label: string };
  wheelRules?: import("./wheel-rules").WheelRules;
  restrictions: QuestSelectionQuest;
  rules: RouteRules;
  recommendations: { slug: string; title: string; choices: RouteChoices }[];
  /** Keyed by the source placement, region or floor ID, including repeated defenders. */
  encounters: Record<string, EncounterGuide>;
};

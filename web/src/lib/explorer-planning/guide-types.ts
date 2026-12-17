import type { QuestSelectionQuest, QuestSelectionRestrictions } from "../player-quest-selection";
import type { PlanSource, RouteChoices, RouteRules } from "./route-types";

export type EncounterGuide = {
  headline: string | null;
  tips: string | null;
  counterIds: number[];
  /** Display-only advice from the original encounter, independent of eligibility. */
  recommendedTags?: string[];
  videos: { url: string }[];
  restrictions: QuestSelectionRestrictions;
};

/** Safe to serialize. A scope identifies rules, never a particular saved run. */
export type PlanGuide = {
  scopeKey: string;
  slug: string;
  title: string;
  shortTitle: string | null;
  description: string | null;
  imageUrl: string | null;
  /** Canonical public video for the whole plan, independent of fight chapters. */
  videoUrl?: string | null;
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
  restrictions: QuestSelectionQuest;
  rules: RouteRules;
  recommendations: { slug: string; title: string; choices: RouteChoices }[];
  /** Keyed by the source placement, region or floor ID, including repeated defenders. */
  encounters: Record<string, EncounterGuide>;
};

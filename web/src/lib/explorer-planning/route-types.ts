/** JSON-only boundary between the Explorer reader, planner UI and server validation. */
export type PlanSourceRef =
  | { kind: "quest"; questId: string }
  | { kind: "tower"; towerId: string; blockNumber: number };

/** A branch is identified by its actual junction and outgoing destination. */
export type RouteChoices = Record<string, string>;
export type RouteRules = {
  required?: RouteChoices;
  recommended?: RouteChoices;
  endEncounterId?: string;
};

export type RouteEncounter = {
  /** Native placement ID, distinct region ID or tower floor ID. Never a champion slug. */
  id: string;
  nodeId: string;
  kind: "fight" | "region" | "floor";
  name: string;
  gameId: string | null;
  imageUrl: string | null;
  rarity: number | null;
  boss: boolean;
  href: string;
  floorNumber?: number;
};

export type RouteNode = {
  id: string;
  next: string[];
  encounterIds: string[];
  /** Display only. The key is a destination ID and the order follows next. */
  labels?: Record<string, string>;
  gates?: string[];
  swap?: boolean;
  portals?: string[];
};

export type PlanSource = {
  ref: PlanSourceRef;
  /** Stable source identity. Version identifies the underlying recorded layout. */
  key: string;
  version: string;
  title: string;
  explorerHref: string;
  /** Enforce across the whole run only when the team is known to stay fixed. */
  teamLimit: number | null;
  /** Planner default for a fixed team without a recorded maximum. */
  defaultTeamLimit?: number;
  /** Native maximum at one time. null means no maximum was recorded. */
  simultaneousTeamLimit?: number | null;
  swapCoverage?: "captured" | "partial" | "uncaptured";
  championRequirement?: { groups: string[][]; label: string; resolved: boolean };
  heroRestrictions?: string;
  start: string;
  end: string;
  nodes: Record<string, RouteNode>;
  encounters: RouteEncounter[];
  /** Recorded paths are suggestions, never an exhaustive list of routes. */
  examples: { index: number; choices: RouteChoices }[];
  notices: string[];
};

export type RouteOptions = {
  choices?: RouteChoices;
  rules?: RouteRules;
  pathIndex?: number;
  /** Focus is optional. A map node is a coordinate key such as "5,1". */
  focusEncounterId?: string;
  node?: string;
  /** Reject invalid, locked or inactive choices on writes. Default is tolerant for UI transitions. */
  strict?: boolean;
};

export type RouteAlternative = {
  id: string;
  label: string;
  selected: boolean;
  locked: boolean;
  lockedReason?: string;
  recommended: boolean;
  nodes: string[];
  encounters: RouteEncounter[];
};

export type RouteSection =
  | { kind: "choice"; id: string; label: string; options: RouteAlternative[] }
  | { kind: "shared"; id: string; label: string; encounters: RouteEncounter[] };

export type ResolvedRoute = {
  /** Only traversed junctions. Keep inactive drafts separately if desired. */
  choices: RouteChoices;
  nodes: string[];
  availableNodes: string[];
  availableEdges: { from: string; to: string }[];
  encounters: RouteEncounter[];
  sections: RouteSection[];
  gates: string[];
  swapNodes: string[];
  focusEncounterId: string | null;
  /** Present only when this complete walk is a recorded example. */
  pathIndex: number | null;
};

export type RouteTarget =
  | { node: string }
  | { from: string; to: string }
  | { encounterId: string };

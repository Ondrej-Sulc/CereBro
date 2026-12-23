import type { ChampionClass } from "@prisma/client";
import type { PlanSourceRef, RouteChoices } from "../explorer-planning/route-types";

export const RUN_TITLE_MAX = 100;
export const RUN_REVIVES_MAX = 99;

/** A null rarity is retained when an old assignment predates roster rarity tracking. */
export type RunPick = { championId: number; stars: number | null };
export type RunSelection = {
  counter: RunPick | null;
  prefight: RunPick | null;
  revivesUsed: number;
};

export type RunProgress = {
  choices: RouteChoices;
  inactiveChoices: RouteChoices;
  /** Includes inactive branches, keyed by stable encounter occurrence ID. */
  selections: Record<string, RunSelection>;
  synergyChampionIds: number[];
  /** Keyed by champion ID. An absent entry preserves an old ID-only synergy. */
  synergyStars?: Record<string, number>;
};

export type RunSummary = {
  id: string;
  ref: PlanSourceRef;
  sourceVersion: string;
  title: string;
  scopeKey: string;
  revision: number;
  updatedAt: string;
};

export type ExplorerRun = RunSummary & RunProgress & { shareToken: string | null };

export type RunPortrait = { id: number; name: string; imageUrl: string | null };

export type RunPreview = {
  picks: RunPortrait[];
  otherPicks: RunPortrait[];
  progress?: { picked: number; total: number };
};

export type ArchivedRunSummary = Pick<RunSummary, "id" | "title" | "revision" | "updatedAt"> & { shareEnabled: boolean };

/** Owner-only recovery of personal decisions even when the original map is gone. */
export type RunSnapshot = RunSummary & RunProgress & {
  shareEnabled: boolean;
  champions: { id: number; name: string; imageUrl?: string | null }[];
  /** Verified metadata for assigned encounters only. Other saved branches have no route position. */
  route?: {
    title: string;
    pathIndex: number | null;
    fightCount: number;
    fights: { id: string; name: string; imageUrl: string | null; rarity: number | null; number: number | null }[];
  };
};

export type RunChampion = {
  id: number;
  gameId: string | null;
  name: string;
  slug: string | null;
  imageUrl: string | null;
  class: ChampionClass;
  tags: string[];
  tagRefs: { id: number; name: string }[];
  obtainable: number[];
  owned: { stars: number; rank: number; isAwakened?: boolean }[];
};

export type RunWorkspace = {
  signedIn: boolean;
  readOnly: boolean;
  profileId: string | null;
  champions: RunChampion[];
  runs: RunSummary[];
  run: ExplorerRun | null;
};

export type RunQuery = { run?: string; share?: string; legacy?: string };

type RunContent = Omit<RunProgress, "inactiveChoices"> & {
  ref: PlanSourceRef;
  sourceVersion: string;
  scopeKey: string;
  title: string;
  inactiveChoices?: RouteChoices;
};

/** The server compares the profile identity rendered at edit time to the current session. */
export type SaveRunInput = RunContent & {
  profileId: string;
  id?: string;
  revision?: number;
  /** UUIDv4 per new draft, reused only when retrying its initial save. */
  createKey?: string;
  /** Private duplicate of an exact owned revision. Never combined with id or revision. */
  copyOf?: { id: string; revision: number };
};

export type SetRunSharedInput = { id: string; revision: number; shared: boolean };
export type RevokeRunInput = Pick<SetRunSharedInput, "id" | "revision">;

export type ImportRunInput = RunContent & {
  playerId: string;
  importedFromId: string;
  sourceDigest: string;
};

export type RunErrorCode = "auth" | "profile" | "invalid" | "conflict" | "unavailable" | "stale";
type RunFailure = { ok: false; code: RunErrorCode; error: string };
export type RunResult = { ok: true; run: ExplorerRun } | RunFailure;
export type RevokeRunResult = { ok: true; revision: number } | RunFailure;

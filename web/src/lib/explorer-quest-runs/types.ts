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
  owned: { stars: number; rank: number }[];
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
};

export type SetRunSharedInput = { id: string; revision: number; shared: boolean };

export type ImportRunInput = RunContent & {
  playerId: string;
  importedFromId: string;
  sourceDigest: string;
};

export type RunErrorCode = "auth" | "profile" | "invalid" | "conflict" | "unavailable" | "stale";
export type RunResult = { ok: true; run: ExplorerRun } | { ok: false; code: RunErrorCode; error: string };

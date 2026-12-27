import { getMaxRank } from "./championHelper";
import { getObtainableStarLevels } from "./champion-obtainable";
import { maxSigForRarity } from "./mcoc-prestige";

const STORAGE_KEY = "cerebro:roster-add-defaults";
export const ROSTER_ADD_STARS = [2, 3, 4, 5, 6, 7];
export const rosterRarityOptions = [...ROSTER_ADD_STARS].reverse().map(value => ({ value, label: `${value}★` }));

export function rosterStarChoices(champion?: { obtainable: string[] }) {
  const choices = champion?.obtainable?.length
    ? getObtainableStarLevels(champion).filter(stars => ROSTER_ADD_STARS.includes(stars))
    : [];
  return choices.length ? choices : ROSTER_ADD_STARS;
}

export function rosterBuildForSelection(input: RosterAddDefaults & { sigLevel: number }, champion?: { obtainable: string[] }) {
  const choices = rosterStarChoices(champion);
  const stars = choices.includes(input.stars) ? input.stars : choices[choices.length - 1];
  return { ...normalizeRosterAddDefaults({ stars, rank: input.rank }), sigLevel: Math.min(input.sigLevel, maxSigForRarity(stars)) };
}

export interface RosterAddDefaults {
  stars: number;
  rank: number;
}

export function normalizeRosterAddDefaults(input: unknown): RosterAddDefaults {
  const value = typeof input === "object" && input !== null ? input : {};
  const stars = "stars" in value && typeof value.stars === "number" && ROSTER_ADD_STARS.includes(value.stars) ? value.stars : 6;
  const rank = "rank" in value && typeof value.rank === "number" && Number.isInteger(value.rank) ? value.rank : 1;
  return { stars, rank: Math.max(1, Math.min(rank, getMaxRank(stars))) };
}

export function loadRosterAddDefaults(fallback: RosterAddDefaults = { stars: 6, rank: 1 }): RosterAddDefaults {
  try {
    if (typeof window !== "undefined") {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) return normalizeRosterAddDefaults(JSON.parse(stored) as unknown);
    }
  } catch {
    // Optional browser preferences must not prevent manual roster entry.
  }
  return normalizeRosterAddDefaults(fallback);
}

export function saveRosterAddDefaults(defaults: RosterAddDefaults): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeRosterAddDefaults(defaults)));
    }
  } catch {
    // Keep the current form usable when browser storage is unavailable or full.
  }
}

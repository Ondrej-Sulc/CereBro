import type { ChampionClass, PlayerCollectiveSettings } from "@prisma/client";

export const classList = ["COSMIC", "TECH", "MUTANT", "SKILL", "SCIENCE", "MYSTIC"] as const;
export type Ranks = Partial<Record<ChampionClass, number>>;
export type CollectiveSettings = { enabled: boolean; overrides: Ranks };
export type CollectiveChange =
  | { enabled: boolean }
  | { reset: true }
  | { className: (typeof classList)[number]; rank: number | null };

export function rankField(cls: (typeof classList)[number]) {
  return cls.toLowerCase() as Lowercase<typeof cls>;
}

export function readCollectives(row: PlayerCollectiveSettings | null): CollectiveSettings {
  const overrides: Ranks = {};
  for (const cls of classList) {
    const rank = row?.[rankField(cls)];
    if (rank != null) overrides[cls] = rank;
  }
  return { enabled: row?.enabled ?? true, overrides };
}

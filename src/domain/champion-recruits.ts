import type { Champion } from "@prisma/client";

// The 2★ tg_recruit tiers use two sets of class suffixes. Match complete IDs
// so NPCs such as the Superior Doombot never qualify by name alone.
const suffixes = {
  COSMIC: "cos", TECH: "tch", MUTANT: "mut", SKILL: "skl", SCIENCE: "sci", MYSTIC: "mys",
} as const;
type RecruitClass = keyof typeof suffixes;

function family(name: string, prefix: string, abbreviated = false) {
  const gameIds = Object.fromEntries(
    Object.entries(suffixes).map(([cls, short]) => [cls, prefix + "_" + (abbreviated ? short : cls.toLowerCase())]),
  ) as Record<RecruitClass, string>;
  return { name, gameIds };
}

export const recruitFamilies = [
  family("Anti-Venomoid", "antivenomoid"),
  family("Doombot", "doombot"),
  family("Henchpool", "hnchpl", true),
  family("Sentinelbot", "sentinelbot"),
  family("Symbioid", "symbioid", true),
];

const recruitIds = new Set(recruitFamilies.flatMap(({ gameIds }) => Object.values(gameIds)));

export function isClassRecruit(champion: Pick<Champion, "gameId">): boolean {
  return recruitIds.has(champion.gameId ?? "");
}

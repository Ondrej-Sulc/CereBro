import type { RunChampion } from "./types";

/** Hypothetical assignments use catalog rarities, never another profile's roster. */
export function toRunRosterEntry(champion: RunChampion, stars: number) {
  const owned = champion.owned.find(entry => entry.stars === stars);
  return {
    championId: champion.id,
    stars,
    rank: owned?.rank,
    isUnowned: !owned,
    champion: {
      id: champion.id,
      gameId: champion.gameId,
      class: champion.class,
      tags: champion.tagRefs,
      obtainable: champion.obtainable.map(String),
    },
  };
}

export function runChampionStars(champion: RunChampion) {
  return [...new Set([...champion.owned.map(entry => entry.stars), ...champion.obtainable])].sort((a, b) => b - a);
}

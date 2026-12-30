// Official @MarvelContestofChampions uploads only. Match the exact playable
// game ID, never a partial name or an alias shared by another variant.
export type ChampionDeepDive = { videoId: string; publishedOn: string }

const videos = new Map<string, ChampionDeepDive>([
  ["baronzemo", { videoId: "QpEz1Ir9M80", publishedOn: "2023-01-07" }],
  ["bastion", { videoId: "sBkwcgdwbuk", publishedOn: "2025-03-02" }],
  ["countnefaria", { videoId: "aOBXUp1fICc", publishedOn: "2024-08-31" }],
  ["dazzler", { videoId: "W6bubDDK1ko", publishedOn: "2024-11-03" }],
  ["enchantress", { videoId: "bC-T-diu0X0", publishedOn: "2024-08-04" }],
  ["galan", { videoId: "yB6V4qDmhVs", publishedOn: "2022-07-31" }],
  ["hercules", { videoId: "5YI8G_Cv7fA", publishedOn: "2021-07-04" }],
  ["hulkling", { videoId: "iIOYOa5ovSE", publishedOn: "2022-06-04" }],
  ["ironheart", { videoId: "sbS4a03gm5I", publishedOn: "2024-02-03" }],
  ["katebishop", { videoId: "H3QvYOWvp2U", publishedOn: "2023-03-05" }],
  ["kindred", { videoId: "KujZ-9wP1OQ", publishedOn: "2023-07-09" }],
  ["kittypryde", { videoId: "W4SN-Ltqv3o", publishedOn: "2021-08-29" }],
  ["kushala", { videoId: "1YmkjYa0qPY", publishedOn: "2023-11-04" }],
  ["ladydeathstrike", { videoId: "60v9A22v4D8", publishedOn: "2023-06-04" }],
  ["nicominoru", { videoId: "5KpyND4MbLg", publishedOn: "2025-05-31" }],
  ["onslaught", { videoId: "HTZtQwlbGhs", publishedOn: "2023-12-02" }],
  ["photon", { videoId: "6ngCX1F4dwk", publishedOn: "2023-08-06" }],
  ["prowler", { videoId: "A_9evv-eTgI", publishedOn: "2024-03-30" }],
  ["scorpion", { videoId: "7zX7bAzThvM", publishedOn: "2022-04-03" }],
  ["serpent", { videoId: "n2KxqavxHSQ", publishedOn: "2024-03-02" }],
  ["shathra", { videoId: "nglYWe8YGz0", publishedOn: "2024-09-01" }],
  ["silk", { videoId: "TeRtJa0EtzI", publishedOn: "2023-07-08" }],
  ["spiderman_pavitr", { videoId: "tVwDMySRAE4", publishedOn: "2025-11-02" }],
  ["spiderwoman", { videoId: "V16SF1s9AiM", publishedOn: "2025-04-05" }],
  ["starlord_kittypryde", { videoId: "8B2Xbe4OlRM", publishedOn: "2026-11-01" }],
  ["thanos_deathless_trophy", { videoId: "J7tvCyLRmdc", publishedOn: "2024-12-08" }],
])

export function getChampionDeepDive(champion: { gameId: string | null; isPlayable: boolean }) {
  return champion.isPlayable && champion.gameId ? videos.get(champion.gameId) : undefined
}

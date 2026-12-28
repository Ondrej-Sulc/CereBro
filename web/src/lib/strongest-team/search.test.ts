import { describe, expect, it } from "vitest";
import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { candidates, type Candidate } from "./model";
import { classRanks, collectivePoints, estimateRank } from "./collectives";
import { search, shortlist } from "./search";
import { calculateRosterPrestigeInsights } from "../roster-prestige-insights";

function row(gameId: string, prestige: number, rank = 4, ascensionLevel = 0, stars = 7, cls = "TECH") {
  return {
    id: gameId + stars,
    championId: gameId,
    champion: { gameId, class: cls },
    stars,
    rank,
    ascensionLevel,
    sigLevel: 200,
    powerRating: 60000,
    prestige,
  } as unknown as ProfileRosterEntry & { prestige: number };
}
function projected(rows: ReturnType<typeof row>[]) {
  return candidates(rows, Object.fromEntries(rows.map(r => [r.id, r.prestige])));
}
function solve(pool: Candidate[], size = 5, locked = 0) {
  const iter = search(pool, locked, size);
  let result = iter.next();
  while (!result.done) result = iter.next();
  return result.value;
}
describe("Strongest team", () => {
  it("reproduces the recorded leaderboard score with signature, ascension, Collectives and final rounding", () => {
    const builds = [
      row("kingpin", 38870, 5, 0, 7, "SKILL"),
      row("nova", 35850, 4, 1, 7, "COSMIC"),
      row("phoenix_dark", 34040, 4, 0, 7, "COSMIC"),
      row("mistersinister", 32650, 4, 0, 7, "MUTANT"),
      row("jeangrey_current", 32300, 4, 0, 7, "MUTANT"),
    ].map((r, i) => ({
      ...r, championId: i + 1, sigLevel: i === 4 ? 160 : 200,
      champion: { ...r.champion, name: r.id, tags: [] },
    }));
    const endpoints = [
      [29220, 29510, 29512, 38870, 38866],
      [24190, 25250, 25255, 33190, 33190],
      [24300, 26260, 26258, 34040, 34038],
      [23620, 25010, 25009, 32650, 32646],
      [24950, 25450, 25446, 33430, 33431],
    ].flatMap(([base, first, low, max, high], i) => [
      { sig: 0, prestige: base }, { sig: 1, prestige: first, ratingSum: low },
      { sig: 200, prestige: max, ratingSum: high },
    ].map(endpoint => ({ ...endpoint, championId: i + 1, rank: builds[i].rank, rarity: 7 })));
    const { prestigeMap, teamRatingMap } = calculateRosterPrestigeInsights(builds, endpoints, {
      targetRank: 5, sigBudget: 0, rankClassFilter: [], sigClassFilter: [], rankSagaFilter: false, sigSagaFilter: false,
    });
    expect(builds.map(r => prestigeMap[r.id])).toEqual(builds.map(r => r.prestige));
    const pool = candidates(builds, teamRatingMap!, { SKILL: 17, COSMIC: 17, MUTANT: 15 });
    const team = solve(pool).teams[0];
    expect(team).toMatchObject({ total: 216820, solo: 203330, rounding: 3 });
    expect(team.members.map((c, i) => c.solo + team.gains[i])).toEqual([48910, 44630, 43200, 40160, 39920]);
    expect(team.solo + team.active.reduce((s, a) => s + a.gain, 0) + team.rounding).toBe(team.total);
  });
  it("finds synergy partners outside the top 40 without including much lower ranks", () => {
    const [filler] = projected([row("sentinel", 50000)]);
    const others = Array.from({ length: 40 }, (_, i) => ({
      ...filler,
      tier: "filler" + i,
      entry: { ...filler.entry, id: "filler" + i },
    }));
    const [low, magik, kushala] = projected(
      [row("kingpin", 60000, 2), row("magik", 49990), row("kushala", 49980, 3)],
    );
    const { pool } = shortlist([low, ...others, magik, kushala], {}, 2);
    expect(pool).toHaveLength(42);
    const result = solve(pool, 2);
    expect(result.teams[0].members).toEqual([magik, kushala]);
    expect(result.baseline?.members).toEqual(others.slice(0, 2));
  });
  it("compares nearby rarities and expands through the entire rank required to fill the team", () => {
    const heroes = projected(
      [
        row("kingpin", 50000, 3),
        row("nova", 48000, 5, 1, 6),
        row("sentinel", 47000, 1),
        row("magik", 46000, 5, 0, 6),
        row("kushala", 30000, 2, 0, 6),
      ],
    );
    expect(shortlist(heroes, {}, 2).pool).toEqual(heroes.slice(0, 2));
    expect(shortlist(heroes, {}, 3).pool).toEqual(heroes.slice(0, 4));
    expect(shortlist(heroes, { kingpin7: "exclude" }, 2).pool).toEqual(heroes.slice(1, 4));
    expect(shortlist(heroes, { kushala6: "lock" }, 3).pool).toEqual([heroes[4], heroes[0], heroes[1]]);
    expect(shortlist(heroes, {}, 5).pool).toEqual(heroes);
  });
  it("returns the same top five as scoring every lineup, including locked picks and shared synergies", () => {
    const names = [
      "magik",
      "sentinel",
      "kushala",
      "scarletwitch",
      "cyclops_90s",
      "colossus",
      "gladiator",
      "captainbritain",
    ];
    const heroes = projected(
      names.map((name, i) => row(name, 50000 - i * 95)),
    );
    expect(heroes).toHaveLength(names.length);
    for (const [size, locked] of [
      [2, 0],
      [3, 1],
      [4, 2],
      [5, 0],
      [5, 4],
      [5, 5],
    ]) {
      const lineups = [];
      // Enumerate in pick order so stable sorting also checks the tie break.
      for (let mask = 2 ** heroes.length - 1; mask > 0; mask--) {
        const team = heroes.filter((_, i) => mask & (1 << (heroes.length - 1 - i)));
        if (team.length !== size || team.slice(0, locked).some((c, i) => c !== heroes[i])) continue;
        lineups.push(solve(team, size, size).teams[0]);
      }
      const result = solve(heroes, size, locked);
      expect(result.count).toBe(lineups.length);
      expect(result.baseline).toEqual(lineups[0]);
      expect(result.teams).toEqual(lineups.sort((a, b) => b.total - a.total).slice(0, 5));
    }
  });
  it("keeps the first five tied lineups and yields during a long search without synergies", () => {
    const pool = projected(Array.from({ length: 30 }, (_, i) => row("unknown" + i, 30005)));
    const result = solve(pool.slice(0, 9), 5, 1);
    expect(result.teams.map((team) => team.members)).toEqual(
      pool.slice(4, 9).map((last) => [...pool.slice(0, 4), last]),
    );
    const batch = search(pool, 0, 5).next();
    expect(batch.done).toBe(false);
    expect(batch.value).toBeGreaterThan(0);
  });
  it("uses only the highest owned copy and counts signature and ascension once", () => {
    const rows = [
      row("a", 0, 5),
      row("a", 0, 5, 1, 6),
      row("b", 0, 4, 1),
      { ...row("c", 0), isUnowned: true },
    ];
    expect(collectivePoints(rows)).toEqual({ TECH: 1670 + 1870 });
    expect(collectivePoints(rows.reverse())).toEqual({ TECH: 3540 });
  });
  it("counts all 30 two-star recruit variants once in their permanent classes", () => {
    const classes = ["cosmic", "tech", "mutant", "skill", "science", "mystic"];
    const short = ["cos", "tch", "mut", "skl", "sci", "mys"];
    const recruits = classes.flatMap((cls, i) => [
      "antivenomoid_" + cls, "doombot_" + cls, "hnchpl_" + short[i], "sentinelbot_" + cls, "symbioid_" + short[i],
    ].map((id) => {
      const entry = row(id, 0, 3, 0, 2, cls.toUpperCase());
      entry.sigLevel = 99;
      entry.champion.tags = [{ id: 641, name: "Recruit" }];
      return entry;
    }));
    const complete = [...recruits, recruits[0]];
    expect(collectivePoints(complete)).toEqual({ COSMIC: 50, TECH: 50, MUTANT: 50, SKILL: 50, SCIENCE: 50, MYSTIC: 50 });
  });
  it("labels inferred intervals and respects manual and locked ranks", () => {
    for (const [rank, target] of [
      [4, 15000],
      [5, 19800],
      [8, 28110],
      [10, 33650],
      [11, 36420],
      [14, 44730],
    ]) {
      expect(estimateRank(target - 1).rank).toBe(rank - 1);
      expect(estimateRank(target)).toMatchObject({ rank, estimated: true });
    }
    expect(estimateRank(86750)).toMatchObject({ rank: 25, estimated: false });
    expect(classRanks({ SCIENCE: 53067 }, {}, false).SCIENCE).toBe(17);
    expect(classRanks({ SCIENCE: 53067 }, { SCIENCE: 16 }, false).SCIENCE).toBe(16);
    expect(classRanks({ SCIENCE: 53067 }, { SCIENCE: 16 }, true).SCIENCE).toBe(0);
  });
  it("ranks by ascended prestige plus synergies even when roster PI favors another team", () => {
    const rows = [
      row("highevolutionary", 43120, 4, 3, 7, "SCIENCE"),
      row("lizard", 39090, 4, 2, 7, "SCIENCE"),
      row("maestro_trophy", 38760, 4, 2, 7, "COSMIC"),
      row("abomination_immortal", 38750, 4, 2, 7, "SCIENCE"),
      row("spiderman_pavitr", 36690, 4, 1, 7, "MYSTIC"),
      row("phoenix_dark", 34040, 4, 0, 7, "COSMIC"),
      row("jeangrey_current", 32300, 4, 0, 7, "MUTANT"),
    ];
    rows[6].sigLevel = 160;
    rows[6].powerRating = 99000;
    const pool = projected(rows);
    const result = solve(pool);
    expect(result.count).toBe(21);
    expect(result.teams[0]).toMatchObject({ total: 196410, solo: 196410 });
    expect(result.teams[1]).toMatchObject({ total: 195750, solo: 187310 });
    expect(result.teams[1].active.reduce((s, a) => s + a.gain, 0)).toBe(8438);
    const restricted = shortlist(pool, { phoenix_dark7: "lock", spiderman_pavitr7: "exclude" });
    expect(solve(restricted.pool, 5, restricted.locked).count).toBe(5);
    expect(restricted.pool[0].entry.id).toBe("phoenix_dark7");
    expect(restricted.pool.some((c) => c.entry.id === "spiderman_pavitr7")).toBe(false);
  });
  it("retains a missing owner and partner, crediting only recipients with rating components", () => {
    for (const [first, second] of [["wolverine_weaponx", "sabretooth"], ["wolverine_weaponx", "frankencastle"], ["isophyne", "gladiator"]]) {
      const pool = projected([row(first, 51000), row(second, 48000)]);
      const team = solve(pool, 2).teams[0];
      expect(team).toMatchObject({ solo: 99000, unknownGains: [true, false] });
      expect(team.gains[1]).toBeGreaterThan(0);
      expect(team.total).toBe(99000 + team.gains[1]);
      expect(team.active.some(a => a.partial)).toBe(true);
    }
  });
  it("keeps an active rule even if its only recipient has unknown components", () => {
    const team = solve(projected([row("isophyne", 45000), row("imperiosa", 42000)]), 2).teams[0];
    expect(team.active).toContainEqual(expect.objectContaining({ partial: true, gain: 0 }));
    expect(team.unknownGains).toEqual([true, false]);
  });
  it("retains prestige-only builds when the catalog lags", () => {
    const pool = candidates([row("unmapped", 12000), row("isophyne", 0), row("unused", 50000, 4, 0, 5)],
      { unmapped7: 12000, isophyne7: 11000, unused5: 50000 }, { TECH: 17 });
    expect(pool).toMatchObject([
      { missingTier: true, solo: 12000, hp: null },
      { missingTier: false, solo: 11000, attack: null },
    ]);
  });
  it("includes the corrected Hercules and supplemental Platinumpool components", () => {
    const pool = projected([row("hercules", 50000), row("hercules", 40000, 5, 0, 6),
      row("deadpool_platinum", 30000), row("deadpool_platinum", 20000, 5, 0, 6)]);
    expect(pool).toMatchObject([{ hp: 11152, attack: 13805 }, { hp: 6109, attack: 7532 },
      { hp: 13554, attack: 10485 }, { hp: 7423, attack: 5721 }]);
  });
  it("never fills a missing prestige value with roster PI, including in the comparison", () => {
    const rows = [row("kingpin", 0), row("nova", 0), { ...row("sentinel", 55000), isUnowned: true }];
    const prestige = { kingpin7: 30000, sentinel7: 55000 };
    expect(candidates(rows, {})).toEqual([]);
    expect(candidates(rows, prestige)).toMatchObject([{ solo: 30000 }]);
    const comparison = candidates(rows, prestige, { TECH: 17 });
    expect(comparison).toHaveLength(1);
    expect(comparison[0].solo).toBeGreaterThan(30000);
    expect(comparison[0].solo).toBeLessThan(60000);
  });
});

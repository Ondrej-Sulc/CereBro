import { describe, expect, it } from "vitest";
import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { candidates, type Candidate } from "./model";
import { classRanks, collectivePoints, estimateRank } from "./collectives";
import { search, shortlist } from "./search";

function row(gameId: string, pi: number, rank = 4, ascensionLevel = 0, stars = 7, cls = "TECH") {
  return {
    id: gameId + stars,
    championId: gameId,
    champion: { gameId, class: cls },
    stars,
    rank,
    ascensionLevel,
    sigLevel: 200,
    powerRating: pi,
  } as unknown as ProfileRosterEntry;
}
function solve(pool: Candidate[], size = 5, locked = 0) {
  const iter = search(pool, locked, size);
  let result = iter.next();
  while (!result.done) result = iter.next();
  return result.value;
}
describe("Strongest team", () => {
  it("finds synergy partners outside the top 40 without including much lower ranks", () => {
    const [filler] = candidates([row("sentinel", 50000)], {}, {}, {});
    const others = Array.from({ length: 40 }, (_, i) => ({
      ...filler,
      tier: "filler" + i,
      entry: { ...filler.entry, id: "filler" + i },
    }));
    const [low, magik, kushala] = candidates(
      [row("kingpin", 60000, 2), row("magik", 49999), row("kushala", 49998, 3)],
      {},
      {},
      {},
    );
    const { pool } = shortlist([low, ...others, magik, kushala], {}, 2);
    expect(pool).toHaveLength(42);
    const result = solve(pool, 2);
    expect(result.teams[0].members).toEqual([magik, kushala]);
    expect(result.baseline?.members).toEqual(others.slice(0, 2));
  });
  it("compares nearby rarities and expands through the entire rank required to fill the team", () => {
    const heroes = candidates(
      [
        row("kingpin", 50000, 3),
        row("nova", 48000, 5, 1, 6),
        row("sentinel", 47000, 1),
        row("magik", 46000, 5, 0, 6),
        row("kushala", 30000, 2, 0, 6),
      ],
      {},
      {},
      {},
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
    const heroes = candidates(
      names.map((name, i) => row(name, 50000 - i * 95)),
      {},
      {},
      {},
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
      for (let mask = 0; mask < 2 ** heroes.length; mask++) {
        const team = heroes.filter((_, i) => mask & (1 << i));
        if (team.length !== size || team.slice(0, locked).some((c, i) => c !== heroes[i])) continue;
        lineups.push(solve(team, size, size).teams[0].total);
      }
      const result = solve(heroes, size, locked);
      expect(result.count).toBe(lineups.length);
      expect(result.teams.map((t) => t.total)).toEqual(lineups.sort((a, b) => b - a).slice(0, 5));
      expect(result.baseline?.members).toEqual(heroes.slice(0, size));
    }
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
  it("reproduces the live sample estimate and its breakdown", () => {
    const rows = [
      row("kingpin", 62175, 5, 0, 7, "SKILL"),
      row("nova", 55900, 4, 1, 7, "COSMIC"),
      row("phoenix_dark", 55376, 4, 0, 7, "COSMIC"),
      row("sentinel", 54046),
      row("jeangrey_current", 53558, 4, 0, 7, "MUTANT"),
      row("patriot", 55434, 4, 1, 7, "SKILL"),
      row("yelenabelova", 55377, 4, 0, 7, "SKILL"),
    ];
    const pool = candidates(rows, {}, { TECH: 15, SKILL: 17, COSMIC: 17, MUTANT: 15 }, {});
    const result = solve(pool);
    expect(result.count).toBe(21);
    expect(result.teams[0]).toMatchObject({ total: 293565, solo: 281055 });
    expect(result.teams[0].active.reduce((s, a) => s + a.gain, 0)).toBe(12510);
    const restricted = shortlist(pool, { patriot7: "lock", sentinel7: "exclude" });
    expect(solve(restricted.pool, 5, restricted.locked).count).toBe(5);
    expect(restricted.pool[0].entry.id).toBe("patriot7");
    expect(restricted.pool.some((c) => c.entry.id === "sentinel7")).toBe(false);
  });
  it("retains a missing owner and partner, crediting only recipients with rating components", () => {
    for (const [first, second] of [["wolverine_weaponx", "sabretooth"], ["wolverine_weaponx", "frankencastle"], ["isophyne", "gladiator"]]) {
      const pool = candidates([row(first, 51000), row(second, 48000)], {}, {}, {});
      const team = solve(pool, 2).teams[0];
      expect(team).toMatchObject({ solo: 99000, unknownGains: [true, false] });
      expect(team.gains[1]).toBeGreaterThan(0);
      expect(team.total).toBe(99000 + team.gains[1]);
      expect(team.active.some(a => a.partial)).toBe(true);
    }
  });
  it("keeps an active rule even if its only recipient has unknown components", () => {
    const team = solve(candidates([row("isophyne", 45000), row("imperiosa", 42000)], {}, {}, {}), 2).teams[0];
    expect(team.active).toContainEqual(expect.objectContaining({ partial: true, gain: 0 }));
    expect(team.unknownGains).toEqual([true, false]);
  });
  it("retains recorded or prestige-only builds when the catalog lags", () => {
    const pool = candidates([row("unmapped", 12000), row("isophyne", 0), row("unused", 50000, 4, 0, 5)],
      { isophyne7: 11000 }, { TECH: 17 }, {});
    expect(pool).toMatchObject([
      { missingTier: true, solo: 12000, source: "roster", hp: null },
      { missingTier: false, solo: 11000, source: "estimated", attack: null },
    ]);
  });
  it("includes the corrected Hercules and supplemental Platinumpool components", () => {
    const pool = candidates([row("hercules", 50000), row("hercules", 40000, 5, 0, 6),
      row("deadpool_platinum", 30000), row("deadpool_platinum", 20000, 5, 0, 6)], {}, {}, {});
    expect(pool).toMatchObject([{ hp: 11152, attack: 13805 }, { hp: 6109, attack: 7532 },
      { hp: 13554, attack: 10485 }, { hp: 7423, attack: 5721 }]);
  });
  it("allows manual ratings and skips unsupported or unowned builds", () => {
    const rows = [row("kingpin", 0), row("unmapped", 0), { ...row("sentinel", 55000), isUnowned: true }];
    expect(candidates(rows, { kingpin7: 30000 }, {}, {})).toMatchObject([
      { source: "estimated", solo: 30000 },
    ]);
    const pool = candidates(rows, { kingpin7: 30000 }, {}, { kingpin7: 50000 });
    expect(pool).toMatchObject([{ source: "entered", solo: 50000 }]);
    expect(solve(pool).teams).toEqual([]);
  });
});

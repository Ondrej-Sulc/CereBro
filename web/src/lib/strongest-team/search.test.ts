import { describe, expect, it } from "vitest";
import type { ProfileRosterEntry } from "@/app/profile/roster/types";
import { candidates, classRanks, collectivePoints, estimateRank, type Candidate } from "./model";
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
  it("allows manual ratings and skips unsupported or unowned builds", () => {
    const rows = [row("kingpin", 0), row("unmapped", 12000), { ...row("sentinel", 55000), isUnowned: true }];
    expect(candidates(rows, { kingpin7: 30000 }, {}, {})).toMatchObject([
      { source: "estimated", solo: 30000 },
    ]);
    const pool = candidates(rows, { kingpin7: 30000 }, {}, { kingpin7: 50000 });
    expect(pool).toMatchObject([{ source: "entered", solo: 50000 }]);
    expect(solve(pool).teams).toEqual([]);
  });
});

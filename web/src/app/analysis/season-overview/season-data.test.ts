import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSeasonData } from "./season-data";
import { clearCache } from "../../../lib/cache";

const db = vi.hoisted(() => ({ warFight: { aggregate: vi.fn() }, war: { findMany: vi.fn() }, warTactic: { findMany: vi.fn() }, $queryRaw: vi.fn() }));
const viewer = vi.hoisted(() => ({ getUserPlayerWithAlliance: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => viewer);

const fight = (id: string, death: number, assigned = true) => ({
  id, death, battlegroup: 2, defenderId: null, attacker: null, defender: null,
  player: assigned ? { id: "former-member", ingameName: "Former member", avatar: null, allianceId: "other-alliance", battlegroup: 1 } : null,
  node: { nodeNumber: 4 }, video: null, videoId: null, notes: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  clearCache("", true);
  db.warFight.aggregate.mockResolvedValue({ _sum: { attemptRevision: null } });
  db.$queryRaw.mockResolvedValue([]);
  db.warTactic.findMany.mockResolvedValue([]);
  viewer.getUserPlayerWithAlliance.mockResolvedValue({ allianceId: "my-alliance" });
});

describe("season placement artwork", () => {
  const war = { id: "war", season: 60, warNumber: 1, warTier: 1, mapType: "STANDARD" };
  const champion = (id: number, images: Record<string, string> | null) => ({
    id, name: `Champion ${id}`, class: "COSMIC", images,
  });

  it("shares complete portraits across roles without combining placements", async () => {
    const images = {
      p_32: "p32", p_64: "p64", p_128: "p128", full_primary: "primary",
      s_32: "s32", s_64: "s64", s_128: "s128", full_secondary: "secondary", hero: "hero",
    };
    const sparse = { s_128: "secondary-only", s_64: "small-secondary" };
    db.war.findMany.mockResolvedValue([{ ...war, fights: [
      { ...fight("first", 1), attacker: champion(1, images), defender: champion(2, sparse) },
      { ...fight("second", 0), attacker: champion(2, { ...sparse }), defender: champion(1, { ...images }) },
    ] }]);

    const { placementStats } = await getSeasonData("my-alliance", 60);
    expect(placementStats).toEqual([
      {
        nodeNumber: 4, attackerId: 1, attackerName: "Champion 1", attackerClass: "COSMIC", attackerImages: images,
        defenderId: 2, defenderName: "Champion 2", defenderClass: "COSMIC", defenderImages: sparse,
        fights: 1, assignments: 1, nonSolos: 1, deaths: 1,
      },
      {
        nodeNumber: 4, attackerId: 2, attackerName: "Champion 2", attackerClass: "COSMIC", attackerImages: sparse,
        defenderId: 1, defenderName: "Champion 1", defenderClass: "COSMIC", defenderImages: images,
        fights: 1, assignments: 1, nonSolos: 0, deaths: 0,
      },
    ]);
    expect(placementStats[1].defenderImages).toBe(placementStats[0].attackerImages);
    expect(placementStats[1].attackerImages).toBe(placementStats[0].defenderImages);
  });

  it("keeps missing and differing artwork on its own fight and skips incomplete matchups", async () => {
    db.war.findMany.mockResolvedValue([{ ...war, fights: [
      { ...fight("first", 0), attacker: champion(1, null), defender: champion(2, { p_64: "old", hero: "hero" }) },
      { ...fight("second", 0), attacker: champion(1, { hero: "hero" }), defender: champion(2, { p_64: "new", hero: "hero" }) },
      { ...fight("empty", 0), attacker: champion(1, {}), defender: champion(2, null) },
      { ...fight("missing", 0), attacker: champion(1, {}) },
    ] }]);
    const { placementStats } = await getSeasonData("my-alliance", 60);
    expect(placementStats.map(row => [row.attackerImages, row.defenderImages])).toEqual([
      [null, { p_64: "old", hero: "hero" }],
      [{ hero: "hero" }, { p_64: "new", hero: "hero" }],
      [{}, null],
    ]);
  });
});

describe("season death statistics", () => {
  it("includes recorded unassigned deaths and historical members without requiring today's membership", async () => {
    db.war.findMany.mockImplementation(async (query: { include: { fights: { where?: { player?: unknown } } } }) => {
      const fights = [fight("assigned", 3), fight("unassigned", 2, false)];
      return [{ id: "war-1", season: 60, warNumber: 1, warTier: 1, enemyAlliance: "Opponent", mapType: "STANDARD", fights: query.include.fights.where?.player ? fights.filter(f => f.player) : fights }];
    });
    const result = await getSeasonData("my-alliance", 60);
    expect(result.globalDeaths).toBe(5);
    expect(result.bgTotals[2].deaths).toBe(5);
    expect(result.deathDistribution.path).toBe(5);
    expect(result.hardestNodes).toMatchObject([{ nodeNumber: 4, deaths: 5 }]);
    expect(result.allPlayers).toMatchObject([{ playerId: "former-member", playerName: "Former member", battlegroup: 2, deaths: 3 }]);
    expect(result.warDeathSummaries[0].battlegroups[1].players).toMatchObject([
      { playerId: "former-member", deaths: 3 }, { playerId: null, playerName: "Unassigned / deleted player", deaths: 2 },
    ]);
    expect(db.war.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { season: 60, allianceId: "my-alliance", status: { not: "PLANNING" }, warNumber: { not: null } } }));
  });

  it.each([null, { allianceId: null }, { allianceId: "other-alliance", isBotAdmin: true }])("rejects a season read outside the active alliance before fetching/caching data (%j)", async player => {
    viewer.getUserPlayerWithAlliance.mockResolvedValue(player);
    await expect(getSeasonData("my-alliance", 60)).rejects.toThrow("Alliance membership required");
    expect(db.war.findMany).not.toHaveBeenCalled();
  });

  it.each([true, false])("splits difficulty credit, keeps the death penalty and counts one defender (cleanup first %s)", async cleanupFirst => {
    const first = { ...fight("first", 1), attemptCount: 2, attemptNumber: 1, contribution: 30 };
    const cleanup = { ...fight("second", 0), player: { id: "helper", ingameName: "Helper" },
      attemptOfId: "first", attemptNumber: 2, attemptCount: 2, contribution: 70 };
    db.war.findMany.mockResolvedValue([{ id: "war", season: 60, warNumber: 1, warTier: 1, mapType: "STANDARD", fights: cleanupFirst ? [cleanup, first] : [first, cleanup] }]);
    const data = await getSeasonData("my-alliance", 60);
    expect(data).toMatchObject({ globalFights: 1, globalDeaths: 1, globalSoloRate: 0 });
    expect(data.hardestNodes).toMatchObject([{ fights: 1, deaths: 1 }]);
    const [a, b] = [data.bgStats[2]["former-member"], data.bgStats[2].helper];
    expect(a).toMatchObject({ fights: 1, fightCredit: 0.3, sharedFights: 1, deaths: 1, cleanups: 0 });
    expect(b).toMatchObject({ fights: 1, fightCredit: 0.7, sharedFights: 1, deaths: 0, cleanups: 1 });
    expect(a.ratingBreakdown.baseFightScore).toBeCloseTo(-2.2);
    expect(b.ratingBreakdown.baseFightScore).toBeCloseTo(0.7);
    expect(b.ratingBreakdown.soloBonus).toBe(0);
    expect(b.warStats[0].fightDetails[0]).toMatchObject({ isSolo: false, attempt: "Cleanup", share: "70%" });
  });

  it("counts a retry by the same player once and shares unreported credit equally", async () => {
    const attempts = [1, 2, 3].map(n => ({
      ...fight("attempt-" + n, n === 3 ? 0 : 1), attemptCount: 3, attemptNumber: n, contribution: null,
      attemptOfId: n === 1 ? null : "attempt-1",
    }));
    db.war.findMany.mockResolvedValue([{ id: "war", season: 60, warNumber: 1, warTier: 1, mapType: "STANDARD", fights: attempts }]);
    const data = await getSeasonData("my-alliance", 60);
    expect(data.allPlayers[0]).toMatchObject({ fights: 1, sharedFights: 1, estimatedFights: 1, fightCredit: 1, deaths: 2 });
    expect(data.allPlayers[0].warStats[0].fightDetails[2].share).toBe("≈33.3%");
    expect(data.globalFights).toBe(1);
    expect(data.globalSoloRate).toBe(0);
  });

  it("returns zero deaths for an empty season and does not attribute empty planned slots", async () => {
    db.war.findMany.mockResolvedValue([{ id: "war-empty", season: 60, warNumber: 1, warTier: 1, mapType: "STANDARD", enemyAlliance: "Opponent", fights: [fight("empty-slot", 0, false)] }]);
    const result = await getSeasonData("my-alliance", 60);
    expect(result.globalDeaths).toBe(0);
    expect(result.allPlayers).toEqual([]);
    expect(result.hardestNodes).toEqual([]);
    expect(result.warDeathSummaries[0].battlegroups.map(bg => bg.deaths)).toEqual([0, 0, 0]);
    expect(result.warDeathSummaries[0].battlegroups.flatMap(bg => bg.players)).toEqual([]);
  });

  it("refreshes a finished war after a correction in a different worker", async () => {
    const war = { id: "war", season: 60, warNumber: 1, warTier: 1, mapType: "STANDARD" };
    db.war.findMany.mockResolvedValueOnce([{ ...war, fights: [fight("first", 1)] }]);
    expect((await getSeasonData("my-alliance", 60)).globalDeaths).toBe(1);
    db.warFight.aggregate.mockResolvedValue({ _sum: { attemptRevision: 2 } });
    db.war.findMany.mockResolvedValueOnce([{ ...war, fights: [{ ...fight("first", 3), attemptRevision: 2 }] }]);
    expect((await getSeasonData("my-alliance", 60)).globalDeaths).toBe(3);
    expect((await getSeasonData("my-alliance", 60)).globalDeaths).toBe(3);
    expect(db.war.findMany).toHaveBeenCalledTimes(2);
  });

  it("does not return cached alliance statistics after the viewer changes alliance", async () => {
    db.war.findMany.mockResolvedValue([]);
    await getSeasonData("my-alliance", 60);
    db.war.findMany.mockClear();
    viewer.getUserPlayerWithAlliance.mockResolvedValue({ allianceId: "different-alliance" });
    await expect(getSeasonData("my-alliance", 60)).rejects.toThrow("Alliance membership required");
    expect(db.war.findMany).not.toHaveBeenCalled();
  });
});

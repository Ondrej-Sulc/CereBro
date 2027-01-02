import { randomInt, randomUUID } from "node:crypto";
import { PrismaClient, WarStatus } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { updateWarFight } from "./actions";

const mock = vi.hoisted(() => ({ viewer: vi.fn(), connection: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mock.viewer }));
vi.mock("@/lib/prisma", async () => ({ get prisma() { return mock.connection(); }, WarStatus: (await import("@prisma/client")).WarStatus }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, handler: unknown) => handler }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@cerebro/core/config", () => ({ config: { BOT_TOKEN: "test" } }));
vi.mock("@cerebro/core/services/mapImageService", () => ({ MapImageService: vi.fn() }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: vi.fn() }));

const url = process.env.WAR_RECORDINGS_TEST_DATABASE_URL;
describe.skipIf(!url)("war planner saves in PostgreSQL", () => {
  const db = new PrismaClient({ datasourceUrl: url || "postgresql://localhost/recordings_test_disabled" });
  const warId = randomUUID();
  const playerId = randomUUID();
  let nodeId: number;
  const champions: number[] = [];
  beforeAll(async () => {
    const target = new URL(url!);
    if (!["127.0.0.1", "localhost", "postgres"].includes(target.hostname) ||
        target.pathname !== "/cerebro_recordings_test" || target.search) {
      throw new Error("Local cerebro_recordings_test database required");
    }
    mock.connection.mockReturnValue(db);
    mock.viewer.mockResolvedValue({ id: playerId, allianceId: warId, isPlanner: true });
    await db.alliance.create({ data: { id: warId, name: warId } });
    await db.player.create({ data: { id: playerId, discordId: playerId, ingameName: "Planner", allianceId: warId } });
    for (const shortName of ["attacker", "support"]) {
      const row = await db.champion.create({ data: {
        name: warId + shortName, shortName, class: "TECH", obtainable: [], images: {}, fullAbilities: {},
      } });
      champions.push(row.id);
    }
    nodeId = (await db.warNode.create({ data: { nodeNumber: randomInt(100000, 1000000000) } })).id;
    await db.war.create({ data: {
      id: warId, season: 62, warNumber: null, warTier: 1, allianceId: warId, status: WarStatus.PLANNING,
    } });
  });

  afterAll(async () => {
    if (!mock.connection()) return;
    await db.war.deleteMany({ where: { id: warId } });
    await db.player.deleteMany({ where: { id: playerId } });
    await db.alliance.deleteMany({ where: { id: warId } });
    await db.champion.deleteMany({ where: { id: { in: champions } } });
    if (nodeId) await db.warNode.delete({ where: { id: nodeId } });
    await db.$disconnect();
  });

  it("applies concurrent retries once, preserves later edits and allows another fight at that node", async () => {
    const slot = { warId, nodeId, battlegroup: 1 };
    const request = { ...slot, createKey: randomUUID(), defenderId: champions[0] };
    const attempts = await Promise.all([updateWarFight(request), updateWarFight(request)]);
    const fight = await db.warFight.findFirstOrThrow({ where: slot });
    expect(attempts).toEqual([
      expect.objectContaining({ success: true, fightId: fight.id }),
      expect.objectContaining({ success: true, fightId: fight.id }),
    ]);
    await updateWarFight({ id: fight.id, playerId, defenderId: champions[1], notes: "Later edit" });
    expect(await updateWarFight(request)).toMatchObject({
      success: true, replayed: true, convertedExtras: [],
      committed: { id: fight.id, playerId, defenderId: champions[1], notes: "Later edit" },
    });
    expect(await db.warFight.findMany({ where: slot })).toEqual([
      expect.objectContaining({ id: fight.id, playerId, defenderId: champions[1] }),
    ]);
    await updateWarFight({ ...request, createKey: randomUUID() });
    expect(await db.warFight.count({ where: slot })).toBe(2);
    const otherGroup = await updateWarFight({ ...request, battlegroup: 3 });
    if (!otherGroup.success) throw new Error(otherGroup.error);
    expect(otherGroup.fightId).not.toBe(fight.id);
  });

  it("rolls a fight back if extra cleanup fails and retries without touching another BG", async () => {
    const [attackerId, support] = champions;
    const slot = { warId, battlegroup: 2, nodeId };
    const assignments = { playerId, attackerId, prefightUpdates: [{ championId: support, playerId }] };
    const request = { ...slot, ...assignments, createKey: randomUUID() };
    await db.warExtraChampion.createMany({
      data: [1, 2].flatMap(battlegroup => champions.map(championId => ({ warId, playerId, battlegroup, championId }))),
    });

    // Fail after the database has deleted extras but before the transaction commits.
    mock.connection.mockReturnValue(db.$extends({
      query: { warExtraChampion: { async deleteMany({ args, query }) {
        await query(args);
        throw new Error("interrupted cleanup");
      } } },
    }));
    try {
      await expect(updateWarFight(request)).rejects.toThrow("interrupted cleanup");
    } finally {
      mock.connection.mockReturnValue(db);
    }
    expect(await db.warFight.count({ where: slot })).toBe(0);
    expect(await db.warExtraChampion.count({ where: { warId } })).toBe(4);

    const saved = await updateWarFight(request);
    if (!saved.success) throw new Error(saved.error);
    expect(await db.warFight.findUniqueOrThrow({
      where: { id: saved.fightId }, include: { prefightChampions: true },
    })).toMatchObject({ playerId, attackerId, prefightChampions: [{ championId: support, playerId }] });
    const remaining = await db.warExtraChampion.findMany({ where: { warId } });
    expect(remaining.map(row => row.battlegroup)).toEqual([1, 1]);

    // Replaying the original create cannot consume an extra that was later added back.
    await db.warExtraChampion.create({ data: { warId, playerId, battlegroup: 2, championId: support } });
    expect(await updateWarFight(request)).toMatchObject({
      success: true, fightId: saved.fightId, replayed: true,
      committed: { playerId, attackerId, prefightChampions: [{ championId: support, playerId }] },
    });
    expect(await db.warExtraChampion.count({ where: { warId, battlegroup: 2 } })).toBe(1);
  });
});

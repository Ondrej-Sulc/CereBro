import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, describe, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { saveWarAttempts } from "./attempt-actions";
import { submitWarRecording } from "@/lib/api/war-recording-submission";
import { briefingSourceSelect } from "@cerebro/core/services/warBriefings";

const mock = vi.hoisted(() => ({ viewer: vi.fn(), db: null as PrismaClient | null }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mock.viewer }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, handler: unknown) => handler }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return mock.db; } }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const url = process.env.WAR_RECORDINGS_TEST_DATABASE_URL;
describe.skipIf(!url)("planner shared fight transactions", () => {
  const db = new PrismaClient({ datasourceUrl: url || "postgresql://localhost/recordings_test_disabled" });
  const prefix = "attempts-" + randomUUID();
  const id = (suffix: string) => prefix + suffix;
  let attacker: number, defender: number, nodeId: number;
  beforeAll(async () => {
    const target = new URL(url!);
    if (!["localhost", "127.0.0.1", "postgres"].includes(target.hostname) || !target.pathname.includes("recordings_test")) throw Error("Local recordings_test database required");
    mock.db = db;
    await db.alliance.create({ data: { id: prefix, name: prefix, guildId: prefix } });
    for (const name of ["first", "second"]) await db.player.create({ data: {
      id: id(name), discordId: id(name), ingameName: name, allianceId: prefix, isTrustedUploader: true,
    } });
    [attacker, defender] = await Promise.all(["a", "d"].map(async name => (await db.champion.create({ data: {
      name: id(name), shortName: name, class: "COSMIC", releaseDate: new Date(), obtainable: [], images: {}, fullAbilities: {},
    } })).id));
    nodeId = (await db.warNode.upsert({ where: { nodeNumber: 9978 }, update: {}, create: { nodeNumber: 9978 } })).id;
    await db.war.create({ data: {
      id: prefix, allianceId: prefix, status: "FINISHED", season: 61, warNumber: 3, warTier: 1,
      fights: { create: { id: id("root"), nodeId, battlegroup: 1, attackerId: attacker, defenderId: defender, playerId: id("first") } },
    } });
  });
  afterAll(async () => {
    if (!mock.db) return;
    await db.warVideo.deleteMany({ where: { submittedById: { in: [id("first"), id("second")] } } });
    await db.war.deleteMany({ where: { allianceId: prefix } });
    await db.player.deleteMany({ where: { allianceId: prefix } });
    await db.champion.deleteMany({ where: { id: { in: [attacker, defender].filter(Boolean) } } });
    await db.alliance.deleteMany({ where: { id: prefix } });
    await db.$disconnect();
  });

  it("protects the original assignment, estimates, recordings, stale saves and permissions", async () => {
    const first = { id: id("root"), playerId: id("first"), attackerId: attacker, death: 1, contribution: 30 };
    const next = { playerId: id("second"), attackerId: attacker, death: 0, contribution: 70 };
    const payload = { fightId: first.id, defenderId: defender, revision: 0, previousDeaths: 0, attempts: [first, next] };
    for (const user of [{ allianceId: prefix }, { allianceId: "other", isOfficer: true }]) {
      mock.viewer.mockResolvedValue(user);
      expect(await saveWarAttempts(payload)).toHaveProperty("error");
    }
    mock.viewer.mockResolvedValue({ allianceId: prefix, isOfficer: true });
    expect(await saveWarAttempts({ ...payload, attempts: [first, { ...next, playerId: "outsider" }] })).toHaveProperty("error");
    expect(await saveWarAttempts({ ...payload, attempts: [first, { ...next, contribution: 69 }] })).toHaveProperty("error");
    expect(await db.warFight.count({ where: { warId: prefix } })).toBe(1);
    const writes = await Promise.all([saveWarAttempts(payload), saveWarAttempts(payload)]);
    expect(writes.filter(r => r.success)).toHaveLength(1);
    expect(await saveWarAttempts(payload)).toHaveProperty("error");
    const plan = await db.war.findUniqueOrThrow({ where: { id: prefix }, select: briefingSourceSelect() });
    expect(plan.fights).toMatchObject([{ id: first.id, playerId: first.playerId }]);
    const second = await db.warFight.findFirstOrThrow({ where: { attemptOfId: first.id } });
    expect(second).toMatchObject({ attemptNumber: 2, contribution: 70, death: 0, playerId: next.playerId });
    const restore = { ...payload, previousDeaths: 1, revision: 1, attempts: [{ ...first, contribution: null }] };
    expect(await saveWarAttempts(restore)).toEqual({ success: true });
    expect(await db.warFight.count({ where: { warId: prefix } })).toBe(1);
    expect(await saveWarAttempts({ ...restore, revision: 2, attempts: [...restore.attempts, { ...next, contribution: null }] })).toEqual({ success: true });
    const player = await db.player.findUniqueOrThrow({ where: { id: next.playerId }, include: { alliance: true } });
    const recording = { url: "https://example.com/" + prefix, season: 61, warNumber: 3, warTier: 1,
      battlegroup: 1, mapType: "STANDARD" as const };
    const details = { nodeId: String(nodeId), attackerId: String(attacker), defenderId: String(defender), death: 0 };
    const video = await submitWarRecording(db, player, { ...recording, fights: [details] });
    const last = await db.warFight.findFirstOrThrow({ where: { attemptOfId: first.id } });
    expect(video.fightIds).toEqual([last.id]);
    expect(await saveWarAttempts({ ...restore, revision: 3 })).toHaveProperty("error");
    await expect(submitWarRecording(db, player, { ...recording, fightUpdates: [{ ...details, id: last.id, death: 2 }] })).rejects.toThrow("shared fight");
    expect(await db.warFight.findUniqueOrThrow({ where: { id: last.id } })).toMatchObject({ death: 0, contribution: null, attemptCount: 2 });
  });
});

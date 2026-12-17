import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  war: { findUnique: vi.fn() },
  warFight: { findMany: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() },
  warNode: { findMany: vi.fn() },
  warDefenseImportTrial: { findUnique: vi.fn(), createMany: vi.fn() },
  champion: { count: vi.fn() },
  supportDonation: { findMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { prisma } from "@/lib/prisma";
import { checkImportTarget, saveWarDefenseImport, startWarDefenseImportTrial } from "./war-defense-import-server";

const actor = { id: "officer", allianceId: "alliance", isBotAdmin: false, isOfficer: true, isPlanner: false };
const target = { warId: "war", battlegroup: 2 };
const fight = { id: "fight-37", defenderId: 7, node: { nodeNumber: 37 } };
const replacement = { node: 37, defenderId: 54, expectedDefenderId: 7 };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(callback => callback(db));
  db.war.findUnique.mockResolvedValue({ allianceId: actor.allianceId, status: "PLANNING", mapType: "STANDARD" });
  db.warFight.findMany.mockResolvedValue([fight]);
  db.warNode.findMany.mockResolvedValue([{ id: 101, nodeNumber: 37 }]);
  db.warDefenseImportTrial.findUnique.mockResolvedValue(null);
  db.warFight.updateMany.mockResolvedValue({ count: 1 });
  db.warFight.createMany.mockResolvedValue({ count: 1 });
  db.champion.count.mockResolvedValue(1);
  db.supportDonation.findMany.mockResolvedValue([
    { amountMinor: 1000, stripeSubscriptionId: null, createdAt: new Date(Date.now() - 60_000) },
    { amountMinor: 1500, stripeSubscriptionId: "subscription", createdAt: new Date(Date.now() - 60_000) },
  ]);
});

describe("attack planner defender import", () => {
  it("uses war planning permissions and checks the target alliance, map and status", async () => {
    await expect(checkImportTarget(prisma, { ...actor, isOfficer: false }, target.warId)).rejects.toMatchObject({ status: 403 });
    expect(db.war.findUnique).not.toHaveBeenCalled();

    await expect(checkImportTarget(prisma, { ...actor, allianceId: "other" }, target.warId)).rejects.toMatchObject({ status: 404 });
    await expect(checkImportTarget(prisma, { ...actor, isOfficer: false, isPlanner: true }, target.warId))
      .resolves.toEqual({ allianceId: actor.allianceId, mode: "paid" });
    db.war.findUnique.mockResolvedValueOnce({ allianceId: actor.allianceId, status: "FINISHED", mapType: "STANDARD" });
    await expect(checkImportTarget(prisma, actor, target.warId)).rejects.toMatchObject({ status: 409 });
    db.war.findUnique.mockResolvedValueOnce({ allianceId: actor.allianceId, status: "PLANNING", mapType: "BIG_THING" });
    await expect(checkImportTarget(prisma, actor, target.warId)).rejects.toMatchObject({ status: 409 });
  });

  it("checks the war alliance's combined support for both preview and save", async () => {
    db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: "previous-free-war" });
    db.supportDonation.findMany.mockResolvedValue([
      { amountMinor: 500, stripeSubscriptionId: "personal", createdAt: new Date(Date.now() - 60_000) },
    ]);
    await expect(checkImportTarget(prisma, actor, target.warId)).rejects.toMatchObject({
      status: 403, message: expect.stringContaining("used its free war"),
    });
    await expect(saveWarDefenseImport(actor, target, [replacement])).rejects.toMatchObject({ status: 403 });
    expect(db.warFight.updateMany).not.toHaveBeenCalled();
    expect(db.warFight.createMany).not.toHaveBeenCalled();

    db.war.findUnique.mockResolvedValueOnce({ allianceId: "other", status: "PLANNING", mapType: "STANDARD" });
    await expect(checkImportTarget(prisma, { ...actor, isBotAdmin: true }, target.warId)).rejects.toMatchObject({ status: 403 });
    expect(db.supportDonation.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ player: { allianceId: "other" } }),
    }));
  });

  it("allows paid scans without using the free war", async () => {
    await expect(startWarDefenseImportTrial(actor, target.warId)).resolves.toEqual({ mode: "paid", started: false });
    expect(db.warDefenseImportTrial.createMany).not.toHaveBeenCalled();
  });

  it("requires a successful scan to start the free war and lets another planner save to any battlegroup in that war", async () => {
    db.supportDonation.findMany.mockResolvedValue([]);
    await expect(checkImportTarget(prisma, actor, target.warId))
      .resolves.toEqual({ allianceId: actor.allianceId, mode: "trial_available" });
    await expect(saveWarDefenseImport(actor, target, [replacement])).rejects.toMatchObject({ status: 409 });
    expect(db.warDefenseImportTrial.createMany).not.toHaveBeenCalled();

    db.warDefenseImportTrial.createMany.mockResolvedValue({ count: 1 });
    await expect(startWarDefenseImportTrial(actor, target.warId)).resolves.toEqual({ mode: "trial_active", started: true });
    expect(db.warDefenseImportTrial.createMany).toHaveBeenCalledExactlyOnceWith({
      data: { allianceId: actor.allianceId, warId: target.warId }, skipDuplicates: true,
    });

    db.warDefenseImportTrial.findUnique.mockResolvedValue({ warId: target.warId });
    const planner = { ...actor, id: "another-planner", isOfficer: false, isPlanner: true };
    await expect(saveWarDefenseImport(planner, { ...target, battlegroup: 3 }, [replacement]))
      .resolves.toEqual({ changed: 1, mode: "trial_active" });
    await expect(startWarDefenseImportTrial(planner, target.warId)).resolves.toEqual({ mode: "trial_active", started: false });
    expect(db.warDefenseImportTrial.createMany).toHaveBeenCalledTimes(1);
  });

  it("honors the winning war if another scanner claims the free war during the scan", async () => {
    db.supportDonation.findMany.mockResolvedValue([]);
    db.warDefenseImportTrial.createMany.mockResolvedValue({ count: 0 });
    db.warDefenseImportTrial.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ warId: target.warId })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ warId: "different-war" });

    await expect(startWarDefenseImportTrial(actor, target.warId)).resolves.toEqual({ mode: "trial_active", started: false });
    await expect(startWarDefenseImportTrial(actor, target.warId)).rejects.toMatchObject({ status: 403 });
  });

  it("updates only defenders and adds missing fights to the selected battlegroup in one transaction", async () => {
    db.warNode.findMany.mockResolvedValue([{ id: 101, nodeNumber: 37 }, { id: 102, nodeNumber: 38 }]);
    db.champion.count.mockResolvedValue(2);
    await expect(saveWarDefenseImport(actor, target, [
      replacement, { node: 38, defenderId: 55, expectedDefenderId: null },
    ])).resolves.toEqual({ changed: 2, mode: "paid" });
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.warFight.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...target, node: { nodeNumber: { in: [37, 38] } } },
    }));
    expect(db.warFight.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: fight.id, defenderId: 7, attemptCount: 1 },
      data: { defenderId: 54 },
    });
    expect(db.warFight.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [{ ...target, nodeId: 102, defenderId: 55 }],
    });
  });

  it("rejects stale reviews and a concurrent change without overwriting the latest defender", async () => {
    await expect(saveWarDefenseImport(actor, target, [{ ...replacement, expectedDefenderId: null }]))
      .rejects.toMatchObject({ status: 409 });
    expect(db.warFight.updateMany).not.toHaveBeenCalled();

    db.warFight.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(saveWarDefenseImport(actor, target, [replacement])).rejects.toMatchObject({ status: 409 });
    expect(db.warFight.createMany).not.toHaveBeenCalled();
  });

  it("rejects multiple fights on the same node and makes an already saved selection safe to retry", async () => {
    db.warFight.findMany.mockResolvedValueOnce([fight, { ...fight, id: "another-fight" }]);
    await expect(saveWarDefenseImport(actor, target, [replacement])).rejects.toMatchObject({ status: 409 });
    db.warFight.findMany.mockResolvedValueOnce([{ ...fight, defenderId: replacement.defenderId }]);
    await expect(saveWarDefenseImport(actor, target, [replacement])).resolves.toEqual({ changed: 0, mode: "paid" });
    expect(db.warFight.updateMany).not.toHaveBeenCalled();
  });

  it("rejects duplicate nodes, off-map nodes, and unavailable champions", async () => {
    await expect(saveWarDefenseImport(actor, target, [replacement, replacement])).rejects.toMatchObject({ status: 400 });
    await expect(saveWarDefenseImport(actor, target, [{ ...replacement, node: 51 }])).rejects.toMatchObject({ status: 400 });
    db.champion.count.mockResolvedValueOnce(0);
    await expect(saveWarDefenseImport(actor, target, [replacement])).rejects.toMatchObject({ status: 400 });
    expect(db.warFight.updateMany).not.toHaveBeenCalled();
  });
});

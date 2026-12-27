import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  viewer: vi.fn(), active: vi.fn(), plan: vi.fn(), previous: vi.fn(), lock: vi.fn(),
  remove: vi.fn(), insert: vi.fn(), invalidate: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.viewer }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, handler: unknown) => handler }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.invalidate }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: (fn: (tx: unknown) => unknown) => fn({
    war: { findFirst: mocks.active, findUnique: mocks.plan }, $queryRaw: mocks.lock,
    warBriefing: { findMany: mocks.previous, deleteMany: mocks.remove, createMany: mocks.insert },
  }),
} }));

import { publishMyWar, type PublicationRequest } from "./publish-my-war";

const target = { warId: "w", battlegroup: 2 };
const fight = {
  battlegroup: 2, playerId: "a", player: { ingameName: "A" }, nodeId: 7, node: { nodeNumber: 7 },
  id: "f", attackerId: 1, defenderId: 2, notes: "First", prefightChampions: [],
};
const plan = {
  id: "w", allianceId: "ours", season: 69, warNumber: 2, warTier: 1, mapType: "STANDARD", enemyAlliance: null,
  fights: [fight, { ...fight, id: "f2", playerId: "b", attackerId: null, node: { nodeNumber: 16 } }],
  extraChampions: [{ battlegroup: 3, playerId: "c", championId: 8 }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.viewer.mockResolvedValue({ allianceId: "ours", isPlanner: true, isBotAdmin: false });
  mocks.active.mockResolvedValue({ allianceId: "ours" });
  mocks.plan.mockResolvedValue(plan);
  mocks.previous.mockResolvedValue([]);
  mocks.lock.mockResolvedValue([{ id: "w" }]);
});

async function review(scope: PublicationRequest) {
  const result = await publishMyWar(scope);
  if (!("review" in result)) throw Error("No review");
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
  return result.review;
}

it("blocks guests, non-planners, invalid scopes and cross-alliance or finished wars", async () => {
  for (const viewer of [null, { allianceId: "ours", isOfficer: false }]) {
    mocks.viewer.mockResolvedValueOnce(viewer);
    expect(await publishMyWar(target)).toHaveProperty("error");
  }
  expect(await publishMyWar({ ...target, battlegroup: 0 })).toHaveProperty("error");
  expect(await publishMyWar({ ...target, battlegroup: "all", playerId: "a" })).toHaveProperty("error");
  expect(mocks.active).not.toHaveBeenCalled();
  mocks.active.mockResolvedValueOnce(null);
  expect(await publishMyWar(target)).toHaveProperty("error");
  expect(mocks.active).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "w", status: "PLANNING", allianceId: "ours" },
  }));
  expect(mocks.plan).not.toHaveBeenCalled();
});

it("warns about incomplete assignments and publishes only the confirmed BG without a bot job", async () => {
  const preview = await review(target);
  expect(preview).toMatchObject({ players: 2, fights: 2, missing: [{ bg: 2, nodes: [16] }] });
  expect(await publishMyWar({ ...target, confirmation: preview.confirmation })).toEqual({ published: true });
  expect(mocks.remove.mock.calls[0][0].where.battlegroup).toEqual({ in: [2] });
  expect(mocks.insert.mock.calls[0][0].data.map((r: { playerId: string }) => r.playerId)).toEqual(["a", "b"]);
  expect(mocks.invalidate).toHaveBeenCalledWith("/planning/w/my-war");
});

it("keeps personal releases scoped and includes support assignments for all BGs", async () => {
  const personal = { ...target, playerId: "a" };
  const single = await review(personal);
  expect(single).toMatchObject({ players: 1, fights: 1, missing: [] });
  expect(await review({ ...target, battlegroup: "all" })).toMatchObject({ players: 3, fights: 2 });
  await publishMyWar({ ...personal, confirmation: single.confirmation });
  expect(mocks.remove.mock.calls[0][0].where.playerId).toBe("a");
  expect(mocks.insert.mock.calls[0][0].data).toHaveLength(1);
});

it("requires a fresh confirmation for a changed plan and rechecks authorization", async () => {
  const preview = await review(target);
  mocks.plan.mockResolvedValue({ ...plan, fights: [{ ...fight, notes: "New" }, plan.fights[1]] });
  const changed = await review({ ...target, confirmation: preview.confirmation });
  expect(changed.confirmation).not.toBe(preview.confirmation);
  mocks.lock.mockResolvedValueOnce([]);
  expect(await publishMyWar({ ...target, confirmation: changed.confirmation })).toHaveProperty("error");
  mocks.viewer.mockResolvedValueOnce(null);
  expect(await publishMyWar({ ...target, confirmation: changed.confirmation })).toHaveProperty("error");
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("rechecks fight mastery rules on confirmation and publishes only the reviewed requirements", async () => {
  const first = await review(target);
  expect(mocks.plan.mock.calls[0][0].select.fights.select.masteryRequirements).toBe(true);
  const masteryRequirements = [{ id: "recoil", rank: 0, mode: "disabled" }];
  mocks.plan.mockResolvedValue({ ...plan, fights: [{ ...fight, masteryRequirements }, plan.fights[1]] });
  const revised = await review({ ...target, confirmation: first.confirmation });
  expect(revised.confirmation).not.toBe(first.confirmation);
  expect(await publishMyWar({ ...target, confirmation: revised.confirmation })).toEqual({ published: true });
  const [a, b] = mocks.insert.mock.calls[0][0].data;
  expect(a.snapshot.fights[0].masteryRequirements).toEqual(masteryRequirements);
  expect(b.snapshot.fights[0]).not.toHaveProperty("masteryRequirements");
});

it("shows removal before revoking a previous briefing with no remaining assignments", async () => {
  mocks.plan.mockResolvedValue({ ...plan, fights: [] });
  expect(await publishMyWar(target)).toHaveProperty("error");
  mocks.previous.mockResolvedValue([{ playerId: "a", battlegroup: 2, fingerprint: "old", capturedAt: new Date(0) }]);
  const preview = await review(target);
  expect(preview).toMatchObject({ players: 0, removed: 1 });
  expect(await publishMyWar({ ...target, confirmation: preview.confirmation })).toEqual({ published: true });
  expect(mocks.remove).toHaveBeenCalledOnce();
  expect(mocks.insert).not.toHaveBeenCalled();
});

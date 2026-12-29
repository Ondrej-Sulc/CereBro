import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const db = vi.hoisted(() => ({
  uploadToken: { findUnique: vi.fn() },
  warVideo: { findUnique: vi.fn(), create: vi.fn() },
  war: { upsert: vi.fn() }, warFight: { findMany: vi.fn() },
  append: vi.fn(), log: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db),
} }));
vi.mock("@/lib/logger", () => ({ default: { error: db.log, warn: db.log, info: db.log } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@cerebro/core/services/warRecordingService", () => ({ appendFightRecording: db.append }));

const post = (body: object) => POST(new Request("https://example.test/api/war-videos/link", {
  method: "POST", body: JSON.stringify({ token: "secret", videoUrl: "https://example.test/clip", ...body }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  db.uploadToken.findUnique.mockResolvedValue({
    expiresAt: new Date(Date.now() + 60000), player: { id: "p", allianceId: "a" },
  });
  db.warVideo.create.mockResolvedValue({ id: "v" });
  db.war.upsert.mockResolvedValue({ id: "war" });
  db.append.mockResolvedValue([]);
});

it.each([{ videoUrl: " " }, { fights: [{ nodeId: "7bad", attackerId: "1", defenderId: "2", death: 0 }] },
  { fightIds: ["f", "f"], startSeconds: [0, 10] }, { fightIds: "{" }, {}])(
  "rejects malformed or duplicate fights and invalid URLs before writing (%#)", async data => {
    expect((await post(data)).status).toBe(400);
    expect(db.war.upsert).not.toHaveBeenCalled();
    expect(db.warVideo.create).not.toHaveBeenCalled();
    expect(db.append).not.toHaveBeenCalled();
  },
);

it("uses the matching player when two independent attempts have the same matchup", async () => {
  const match = { nodeId: 7, attackerId: 1, defenderId: 2, attemptCount: 1 };
  db.warFight.findMany.mockResolvedValue([
    { ...match, id: "first", playerId: "other" }, { ...match, id: "second", playerId: "p" },
  ]);
  const result = await post({ season: 69, warNumber: 1, battlegroup: 1, warTier: 1,
    fights: [{ nodeId: "7", attackerId: "1", defenderId: "2", death: 0 }] });
  expect(await result.json()).toMatchObject({ fightIds: ["second"] });
});

it("denies private recordings from other uploaders even on the same team", async () => {
  db.warVideo.findUnique.mockResolvedValue({ status: "PUBLISHED", visibility: "private", submittedById: "other" });
  expect((await post({ fightIds: ["f"] })).status).toBe(403);
  expect(db.append).not.toHaveBeenCalled();
});

it("cannot link a concurrent insert that skipped the visibility check", async () => {
  db.warFight.findMany.mockResolvedValue([{ id: "f", playerId: "p" }]);
  db.warVideo.create.mockRejectedValue(new Error("unique conflict: secret"));
  const result = await post({ fightIds: ["f"] });
  expect(result.status).toBe(500);
  expect(await result.text()).not.toContain("secret");
  expect(db.warVideo.create).toHaveBeenCalledOnce();
  expect(db.append).not.toHaveBeenCalled();
});

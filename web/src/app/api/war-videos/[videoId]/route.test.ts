import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { PATCH } from "./route";

const db = vi.hoisted(() => ({
  warVideo: { findUnique: vi.fn(), update: vi.fn() },
  warFight: { findMany: vi.fn(), update: vi.fn() },
  warFightVideo: { update: vi.fn() },
  war: { upsert: vi.fn() },
  uploadVideo: vi.fn(), deleteVideo: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db),
} }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/war-video-edit-auth", () => ({ getWarVideoEditAccess: async () => ({ canEdit: true, isAdmin: true }) }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@cerebro/core/services/warRecordingService", () => ({ appendFightRecording: vi.fn(), detachFightRecording: vi.fn() }));
vi.mock("@cerebro/core/services/youtubeService", () => ({ getYouTubeService: () => ({
  uploadVideo: db.uploadVideo, deleteVideo: db.deleteVideo, getVideoUrl: (id: string) => "https://youtu.be/" + id,
}) }));

const fight = { id: "f", nodeId: "7", attackerId: "1", defenderId: "2", death: 0, startSeconds: 30 };
const payload = { season: 69, warNumber: 1, warTier: 2, battlegroup: 1, fights: [fight] };
const edit = (overrides: Record<string, unknown> | FormData = {}) =>
  PATCH(new NextRequest("https://example.test/api/war-videos/v", {
    method: "PATCH", body: overrides instanceof FormData ? overrides : JSON.stringify({ ...payload, ...overrides }),
  }), { params: Promise.resolve({ videoId: "v" }) });

beforeEach(() => {
  vi.resetAllMocks();
  db.warVideo.findUnique.mockResolvedValueOnce({
    url: "https://youtu.be/123456789ab", description: "original", visibility: "private",
    submittedById: "p", submittedBy: { allianceId: "a" },
  });
  db.war.upsert.mockResolvedValue({ id: "w" });
  db.warFight.findMany.mockResolvedValue([{
    id: "f", attemptCount: 1, nodeId: 7,
    prefightChampions: [{ championId: 3, playerId: "teammate" }, { championId: 4, playerId: null }],
  }]);
});

it.each([{}, { prefightChampionIds: ["4", "3"] }])("leaves visibility, description, war status and prefights alone on a timestamp edit (%#)", async fields => {
  expect((await edit({ fights: [{ ...fight, ...fields }] })).status).toBe(200);
  expect(db.warFight.update.mock.calls[0][0].data.prefightChampions).toBeUndefined();
  expect(db.warVideo.update.mock.calls[0][0].data).toEqual({});
  expect(db.war.upsert.mock.calls[0][0].update).toEqual({});
  expect(db.warFightVideo.update).toHaveBeenCalledWith(expect.objectContaining({ data: { startSeconds: 30 } }));
});

it("applies explicit visibility changes and only adds and removes changed prefights", async () => {
  expect((await edit({ visibility: "alliance", fights: [{ ...fight, prefightChampionIds: ["3", "5"] }] })).status).toBe(200);
  expect(db.warFight.update.mock.calls[0][0].data.prefightChampions).toEqual({
    deleteMany: { championId: { in: [4] } }, create: [{ championId: 5, playerId: "p" }],
  });
  expect(db.warVideo.update.mock.calls[0][0].data).toEqual({ visibility: "alliance" });
});

it.each([{ visibility: "unexpected" }, { visibility: null }, { videoUrl: "javascript:alert(1)" }, { fights: "{" },
  { fights: [{ ...fight, prefightChampionIds: ["invalid"] }] }])(
  "rejects invalid changes before writes (%#)", async fields => {
    expect((await edit(fields)).status).toBe(400);
    expect(db.warVideo.update).not.toHaveBeenCalled();
  },
);

it.each([false, true])("only cleans up a freshly uploaded file if the edit fails (failure %s)", async failure => {
  const form = new FormData();
  form.append("videoFile", new Blob(["clip"]), "clip.mp4");
  for (const [name, value] of Object.entries(payload)) form.append(name, JSON.stringify(value));
  db.uploadVideo.mockResolvedValue("new-video");
  db.warVideo.findUnique.mockResolvedValue(null);
  if (failure) db.warVideo.update.mockRejectedValue(new Error("collision"));
  expect((await edit(form)).status).toBe(failure ? 500 : 200);
  if (failure) expect(db.deleteVideo).toHaveBeenCalledWith("new-video");
  else expect(db.deleteVideo).not.toHaveBeenCalled();
});

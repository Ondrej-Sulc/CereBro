import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { POST as approve } from "./approve/route";
import { POST as reject } from "./reject/route";

const db = vi.hoisted(() => ({
  warVideo: { findUnique: vi.fn(), updateManyAndReturn: vi.fn() },
  player: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
  adminAuditEvent: { create: vi.fn(), createMany: vi.fn() },
  deleteVideo: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db),
} }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/admin-war-video-auth", () => ({ getModerationActor: async () => ({ id: "mod", ingameName: "Mod" }) }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@cerebro/core/services/youtubeService", () => ({ getYouTubeService: () => ({ deleteVideo: db.deleteVideo }) }));

const request = () => new NextRequest("https://example.test", { method: "POST", body: JSON.stringify({ videoId: "v" }) });
beforeEach(() => {
  vi.resetAllMocks();
  db.player.findUniqueOrThrow.mockResolvedValue({ id: "p", isTrustedUploader: false });
  db.player.update.mockResolvedValue({ id: "p", isTrustedUploader: true, ingameName: "Name" });
  db.warVideo.findUnique.mockResolvedValue({ id: "v", status: "UPLOADED", submittedById: "p", url: "https://youtu.be/123456789ab" });
});

it.each(["REJECTED", "PLANNING", "PUBLISHED"])("refuses a stale approval of %s without trusting the uploader", async status => {
  db.warVideo.findUnique.mockResolvedValue({ status, submittedById: "p" });
  expect((await approve(request())).status).toBe(409);
  expect(db.warVideo.updateManyAndReturn).not.toHaveBeenCalled();
  expect(db.player.update).not.toHaveBeenCalled();
  expect(db.adminAuditEvent.createMany).not.toHaveBeenCalled();
});

it("approves and audits only pending uploads by this player", async () => {
  db.warVideo.updateManyAndReturn.mockResolvedValue(["v", "other"].map(id => ({ id, status: "PUBLISHED" })));
  const response = await approve(request());
  expect(await response.json()).toMatchObject({ approvedCount: 2, trustedUploader: { id: "p" } });
  expect(db.warVideo.updateManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
    where: { status: "UPLOADED", submittedById: "p" }, data: { status: "PUBLISHED" },
  }));
  expect(db.adminAuditEvent.createMany.mock.calls[0][0].data.map((event: { targetId: string }) => event.targetId)).toEqual(["v", "other"]);
  expect(db.adminAuditEvent.create).toHaveBeenCalledOnce();
});

it("reports a concurrent decision as a conflict", async () => {
  db.warVideo.updateManyAndReturn.mockRejectedValue(Object.assign(new Error(), { code: "P2034" }));
  expect((await approve(request())).status).toBe(409);
  expect(db.player.update).not.toHaveBeenCalled();
});

it.each([false, true])("rejects only a pending record and never deletes an editable URL (pending %s)", async pending => {
  db.warVideo.updateManyAndReturn.mockResolvedValue(pending ? [{ id: "v", status: "REJECTED" }] : []);
  expect((await reject(request())).status).toBe(pending ? 200 : 409);
  expect(db.warVideo.updateManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "v", status: "UPLOADED" }, data: { status: "REJECTED" },
  }));
  expect(db.deleteVideo).not.toHaveBeenCalled();
  expect(db.adminAuditEvent.create).toHaveBeenCalledTimes(pending ? 1 : 0);
});

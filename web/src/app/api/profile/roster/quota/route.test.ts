import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rosterSubscriptionCheckoutAvailable } from "@/lib/roster-quota-summary";
import { GET } from "./route";
import { POST } from "../update/route";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(), target: vi.fn(), quota: vi.fn(), capture: vi.fn(),
  scan: vi.fn(), reserve: vi.fn(), record: vi.fn(), lock: vi.fn(), close: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "session-user" } }) }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  account: { findFirst: async () => ({ providerAccountId: "discord" }) },
  player: { findUnique: mocks.target },
  $transaction: (fn: (tx: object) => unknown) => fn({
    $executeRaw: mocks.lock,
    rosterUploadEvent: { create: mocks.reserve },
  }),
  rosterUploadEvent: { update: mocks.record, updateMany: mocks.close },
} }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: mocks.capture }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/cache", () => ({ clearCache: vi.fn() }));
vi.mock("@cerebro/core/services/rosterScreenshotQuotaService", async original => ({
  ...await original<object>(), getRosterScreenshotQuota: mocks.quota,
}));
vi.mock("@cerebro/core/commands/roster/ocr/process", () => ({ processBGViewScreenshot: mocks.scan, processRosterScreenshot: mocks.scan }));

const actor = { id: "uploader", botUserId: "bot", discordId: "discord", allianceId: "alliance", isOfficer: true };
const blocked = {
  used: 5, remaining: 0, limit: 5, requested: 1, allowed: false, reason: "free_limit_exceeded",
  allianceCurrentMonthMinor: 1900, supportUrl: "/support", resetAt: "2027-01-01T00:00:00Z",
};
const read = () => GET(new NextRequest("https://example.test/api/profile/roster/quota?playerId=someone-else"));
const screenshot = sharp({ create: { width: 800, height: 480, channels: 3, background: "black" } })
  .composite([{ input: { create: { width: 400, height: 240, channels: 3, background: "white" } } }]).png().toBuffer();

async function upload(inputs?: Uint8Array[], target = "teammate", mode = "stats-view") {
  const form = new FormData();
  for (const input of inputs ?? [await screenshot]) {
    form.append("images", new File([new Uint8Array(input)], "private.png", { type: "image/png" }));
  }
  form.set("mode", mode);
  form.set("targetPlayerId", target);
  if (mode === "grid-view") { form.set("stars", "7"); form.set("rank", "3"); }
  return POST(new NextRequest("https://example.test/api/profile/roster/update", { method: "POST", body: form }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(actor);
  mocks.target.mockResolvedValue({ id: "teammate", allianceId: "alliance" });
  mocks.quota.mockResolvedValue(blocked);
  mocks.reserve.mockResolvedValue({ id: "event" });
  mocks.close.mockResolvedValue({ count: 1 });
  vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "eur");
  vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "5");
  vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "1000");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("roster upload allowance", () => {
  it("only offers diagnostic sharing for individual problem images on your own stats-view import", async () => {
    vi.stubEnv("AUTH_SECRET", "test-only-signing-key");
    vi.stubEnv("ROSTER_DIAGNOSTICS_BUCKET", "example");
    vi.stubEnv("ROSTER_DIAGNOSTICS_ENDPOINT", "https://storage.example.test");
    vi.stubEnv("ROSTER_DIAGNOSTICS_REGION", "auto");
    vi.stubEnv("ROSTER_DIAGNOSTICS_ACCESS_KEY_ID", "test");
    vi.stubEnv("ROSTER_DIAGNOSTICS_SECRET_ACCESS_KEY", "test");
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true });
    const inputs = [await screenshot, await screenshot, await screenshot];
    mocks.scan.mockResolvedValueOnce({ champions: [[{ id: 1 }]] })
      .mockResolvedValueOnce({ champions: [[{ id: 2 }]], review: { slots: [{ confidence: "uncertain" }], choices: [] } })
      .mockResolvedValue({ champions: [[]] });
    const body = await (await upload(inputs, "uploader")).json();
    expect(body.diagnostics).toEqual([
      expect.objectContaining({ imageIndex: 1, reason: "review", signature: expect.any(String) }),
      expect.objectContaining({ imageIndex: 2, reason: "empty", signature: expect.any(String) }),
    ]);
    expect(JSON.stringify(mocks.record.mock.calls)).not.toContain(body.diagnostics[0].signature);
    expect(await (await upload()).json()).not.toHaveProperty("diagnostics");
    expect(await (await upload(undefined, "uploader", "grid-view")).json()).not.toHaveProperty("diagnostics");
    vi.stubEnv("ROSTER_DIAGNOSTICS_SECRET_ACCESS_KEY", "");
    expect(await (await upload(undefined, "uploader")).json()).not.toHaveProperty("diagnostics");
  });

  it.each([
    ["stats-view", "No text detected in image", "Battlegrounds"],
    ["grid-view", "Could not detect any text in the image.", "My Champions"],
  ])("treats a text-free %s screenshot as an empty result", async (mode, message, guidance) => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true });
    mocks.scan.mockRejectedValueOnce(new Error(message));
    const body = await (await upload(undefined, "uploader", mode)).json();
    expect(body).toMatchObject({ count: 0, errors: [expect.stringContaining(guidance)] });
    expect(mocks.record.mock.calls[0][0].data.metadata.failureReasons).toEqual(["no_champions"]);
  });

  it("only advertises the monthly plan when the exact price is available", () => {
    expect(rosterSubscriptionCheckoutAvailable()).toBe(true);
    vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "6");
    expect(rosterSubscriptionCheckoutAvailable()).toBe(false);
    vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "1");
    vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "4");
    expect(rosterSubscriptionCheckoutAvailable()).toBe(false);
    vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "10");
    vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "usd");
    expect(rosterSubscriptionCheckoutAvailable()).toBe(false);
  });

  it("exposes the uploader's grace deadline without looking up a target or sharing contribution totals", async () => {
    mocks.actor.mockResolvedValueOnce(null);
    expect((await read()).status).toBe(401);
    expect(mocks.quota).not.toHaveBeenCalled();
    const graceExpiresAt = "2027-03-26T23:00:00.000Z";
    mocks.quota.mockResolvedValueOnce({ ...blocked, allowed: true, graceExpiresAt, unlimitedReason: "personal_grace" });
    const response = await read();
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ graceExpiresAt, unlimitedReason: "personal_grace", subscriptionCheckoutAvailable: false });
    expect(body).not.toHaveProperty("personalLifetimeMinor");
    expect(body).not.toHaveProperty("lifetimeCheckoutMinor");
    expect(body).not.toHaveProperty("allianceCurrentMonthMinor");
    expect(mocks.quota).toHaveBeenCalledWith(expect.objectContaining({ playerId: "uploader" }), 0, expect.objectContaining({ webRoster: true }));
    expect(mocks.target).not.toHaveBeenCalled();
  });

  it("distinguishes an officer's quota rejection from access denial and omits the target and file name", async () => {
    mocks.target.mockResolvedValueOnce({ id: "teammate", allianceId: "other" });
    expect((await upload()).status).toBe(403);
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.quota).not.toHaveBeenCalled();
    const response = await upload();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      reason: "free_limit_exceeded", subscriptionCheckoutAvailable: true, requested: 1,
    });
    expect(mocks.capture).toHaveBeenCalledWith("roster_screenshot_quota_rejected", {
      source: "roster_screenshots", upload_mode: "stats-view", requested: 1, on_behalf: true, remaining: 0,
    }, { distinctId: "session-user" });
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("rejects a bad selection before quota, OCR or writes, despite a PNG filename", async () => {
    const blank = sharp({ create: { width: 800, height: 480, channels: 3, background: "black" } });
    for (const [image, hint] of [
      [new Uint8Array([0]), "could not be read"],
      [await blank.clone().png().toBuffer(), "little contrast"],
      [await blank.clone().resize(200, 80).jpeg().toBuffer(), "too small"],
      [await blank.clone().gif().toBuffer(), "PNG, JPG or WebP"],
    ] as const) {
      const response = await upload([await screenshot, image]);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ reason: "screenshot_preflight", error: expect.stringContaining(hint) });
    }
    expect(mocks.quota).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it("limits the request before multipart decoding", async () => {
    const response = await POST(new NextRequest("https://example.test/api/profile/roster/update", {
      method: "POST", body: new FormData(), headers: { "content-length": String(65 * 1024 * 1024) },
    }));
    expect(response.status).toBe(413);
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it("closes only pending reservations after an interrupted final write, without crediting a successful import", async () => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true });
    mocks.scan.mockResolvedValue({ champions: [[{ id: 1 }]] });
    mocks.record.mockRejectedValueOnce(new Error("lost connection"));
    expect((await upload()).status).toBe(500);
    expect(mocks.close).toHaveBeenCalledWith({
      where: { id: "event", status: "processing" },
      data: expect.objectContaining({ metadata: expect.objectContaining({ retryEligible: false }) }),
    });
  });

  it("reserves against the uploader, records empty outcomes and returns current free allowance", async () => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true, used: 4, remaining: 1 });
    mocks.scan.mockResolvedValue({ champions: [[]] });
    const response = await upload();
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), "bot");
    expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      actorPlayerId: "uploader", targetPlayerId: "teammate", fileCount: 1, status: "processing",
    }) }));
    expect(mocks.reserve.mock.invocationCallOrder[0]).toBeLessThan(mocks.scan.mock.invocationCallOrder[0]);
    expect(await response.json()).toMatchObject({
      count: 0, errors: [expect.stringContaining("Battlegrounds")], quota: { remaining: 1 },
    });
    expect(mocks.record).toHaveBeenCalledWith({ where: { id: "event" }, data: expect.objectContaining({
      status: "failed", successCount: 0, errorCount: 1,
      metadata: expect.objectContaining({ retryEligible: true, failureReasons: ["no_champions"] }),
    }) });
    expect(mocks.quota).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: "uploader" }), 0, expect.objectContaining({ webRoster: true }));
  });

  it("keeps optional card checks out of errors and ties them to the correct uploaded image", async () => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true });
    const slot = { confidence: "uncertain", bounds: { x: 15, y: 30, width: 40, height: 60 } };
    const choices = [{ id: 2, name: "Angela" }];
    mocks.scan.mockResolvedValueOnce({ champions: [[{ id: 1 }]] })
      .mockResolvedValueOnce({ champions: [[{ id: 2 }]], review: { slots: [slot], choices } });
    const payload = await (await upload([await screenshot, await screenshot])).json();
    expect(payload).toMatchObject({ count: 2, errors: [], review: {
      playerId: "teammate", choices, slots: [{ ...slot, imageIndex: 1 }],
    } });
    const event = mocks.record.mock.calls[0][0].data;
    expect(event).toMatchObject({ status: "success", metadata: { likelySlots: 0, uncertainSlots: 1 } });
    expect(JSON.stringify(event)).not.toContain("bounds");
  });

  it("does not grant a retry on partial success or leak backend errors", async () => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true });
    mocks.scan.mockResolvedValueOnce({ champions: [[{ id: 1 }]] }).mockRejectedValueOnce(new Error("private info"));
    const response = await upload([await screenshot, await screenshot]);
    const payload = await response.json();
    expect(payload).toMatchObject({ count: 1, errors: [expect.stringContaining("Image 2")] });
    expect(JSON.stringify(payload)).not.toContain("private");
    expect(mocks.record).toHaveBeenCalledWith({ where: { id: "event" }, data: expect.objectContaining({
      status: "partial", successCount: 1, errorCount: 1,
      metadata: expect.objectContaining({ retryEligible: false, failureReasons: ["processing_error"] }),
    }) });
  });

  it("records processing outcomes without making uploads depend on telemetry", async () => {
    mocks.quota.mockResolvedValue({ ...blocked, allowed: true, unlimitedReason: "personal_supporter" });
    mocks.scan.mockResolvedValue({ champions: [[{ id: 1 }]] });
    mocks.capture.mockImplementation(() => { throw new Error("offline"); });
    expect((await upload()).status).toBe(200);
    expect(mocks.capture).toHaveBeenCalledWith("roster_upload_completed",
      expect.objectContaining({ champion_count: 1, processed_files: 1, error_count: 0 }), { distinctId: "session-user" });
    expect(mocks.record).toHaveBeenCalledOnce();
  });
});

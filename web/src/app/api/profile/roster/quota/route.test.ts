import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rosterLifetimeCheckoutMinor } from "@/lib/roster-quota-summary";
import { GET } from "./route";
import { POST } from "../update/route";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(), target: vi.fn(), quota: vi.fn(), capture: vi.fn(),
  scan: vi.fn(), record: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "session-user" } }) }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  account: { findFirst: async () => ({ providerAccountId: "discord" }) },
  player: { findUnique: mocks.target },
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
vi.mock("@cerebro/core/services/rosterUploadTrackingService", () => ({ recordRosterUploadEvent: mocks.record }));

const actor = { id: "uploader", botUserId: "bot", discordId: "discord", allianceId: "alliance", isOfficer: true };
const blocked = {
  used: 5, remaining: 0, limit: 5, requested: 1, allowed: false, reason: "free_limit_exceeded",
  personalLifetimeMinor: 750, allianceCurrentMonthMinor: 1900, supportUrl: "/support", resetAt: "2027-01-01T00:00:00Z",
};
const read = () => GET(new NextRequest("https://example.test/api/profile/roster/quota?playerId=someone-else"));
function upload() {
  const form = new FormData();
  form.set("images", new File(["sample"], "private.png", { type: "image/png" }));
  form.set("mode", "stats-view");
  form.set("targetPlayerId", "teammate");
  return POST(new NextRequest("https://example.test/api/profile/roster/update", { method: "POST", body: form }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(actor);
  mocks.target.mockResolvedValue({ id: "teammate", allianceId: "alliance" });
  mocks.quota.mockResolvedValue(blocked);
  vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "eur");
  vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "5");
  vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "1000");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("roster upload allowance", () => {
  it("uses the outstanding amount, applies the payment minimum, and falls back for unsupported prices", () => {
    expect(rosterLifetimeCheckoutMinor(0)).toBe(1000);
    expect(rosterLifetimeCheckoutMinor(326)).toBe(674);
    expect(rosterLifetimeCheckoutMinor(999)).toBe(500);
    expect(rosterLifetimeCheckoutMinor(1000)).toBeNull();
    vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "8");
    expect(rosterLifetimeCheckoutMinor(0)).toBeNull();
    vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "usd");
    expect(rosterLifetimeCheckoutMinor(500)).toBeNull();
  });

  it("never looks up a requested target or reveals contribution totals beyond the threshold", async () => {
    mocks.actor.mockResolvedValueOnce(null);
    expect((await read()).status).toBe(401);
    expect(mocks.quota).not.toHaveBeenCalled();
    mocks.quota.mockResolvedValueOnce({ ...blocked, personalLifetimeMinor: 5400, unlimitedReason: "personal_lifetime_supporter" });
    const response = await read();
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ personalLifetimeMinor: 1000, lifetimeCheckoutMinor: null });
    expect(body).not.toHaveProperty("allianceCurrentMonthMinor");
    expect(mocks.quota).toHaveBeenCalledWith(expect.objectContaining({ playerId: "uploader" }), 0, expect.anything());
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
      reason: "free_limit_exceeded", personalLifetimeMinor: 750, lifetimeCheckoutMinor: 500, requested: 1,
    });
    expect(mocks.capture).toHaveBeenCalledWith("roster_screenshot_quota_rejected", {
      source: "roster_screenshots", upload_mode: "stats-view", requested: 1, on_behalf: true, remaining: 0,
    }, { distinctId: "session-user" });
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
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

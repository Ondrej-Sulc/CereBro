import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { allianceFundingCohort } from "@/lib/alliance-funding-metrics";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), actor: vi.fn(), create: vi.fn(), capture: vi.fn(),
  db: {
    player: { findFirst: vi.fn(), findUnique: vi.fn() },
    supportDonation: { findFirst: vi.fn(), findMany: vi.fn() },
    rosterUploadEvent: { aggregate: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock("stripe", () => ({ default: class { checkout = { sessions: { create: mocks.create } }; } }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: mocks.capture }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn(), warn: vi.fn() } }));

const base = "https://cerebro.example";
const source = "roster_screenshots";
const payment = { source, requested: 2, mode: "payment", amount: 10 };
const subscription = { source, requested: 2, mode: "subscription", tierAmount: 5 };
function submit(body: object, origin = base) {
  return POST(new NextRequest(`${base}/api/support/checkout-session`, {
    method: "POST", headers: { origin }, body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("STRIPE_SECRET_KEY", "unit-test-key");
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", base);
  vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "eur");
  vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "5");
  vi.stubEnv("STRIPE_SUPPORT_MAX_AMOUNT", "1000");
  mocks.auth.mockResolvedValue({ user: { id: "web-user", discordId: "discord" } });
  mocks.actor.mockResolvedValue({
    id: "actor", discordId: "discord", botUserId: "bot-user", allianceId: "alliance", ingameName: "Actor", isOfficer: true,
  });
  mocks.db.rosterUploadEvent.aggregate.mockResolvedValue({ _sum: { fileCount: 4 } });
  mocks.db.supportDonation.findMany.mockResolvedValue([]);
  mocks.create.mockResolvedValue({ url: "https://checkout.example/" });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("alliance checkout", () => {
  const source = "alliance_support";
  const payment = { source, allianceId: "alliance", mode: "payment", amount: 25 };
  const subscription = { source, allianceId: "alliance", mode: "subscription", tierAmount: 25 };
  const support = (amountMinor: number) => mocks.db.supportDonation.findMany.mockResolvedValue([
    { amountMinor, stripeSubscriptionId: null, createdAt: new Date(Date.now() - 60_000) },
  ]);
  it("binds both dedicated payment modes to the verified alliance and preserves identical retry keys", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const spoof = { allianceCohort: "caller-supplied" };
    for (const body of [payment, subscription, subscription]) {
      expect((await submit({ ...body, ...spoof })).status).toBe(200);
    }
    const [[once], [monthly, first], [, retry]] = mocks.create.mock.calls;
    const key = allianceFundingCohort("alliance");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).not.toEqual(allianceFundingCohort("other"));
    expect(once.metadata.allianceCohort).toBe(key);
    expect(monthly.metadata.allianceCohort).toBe(key);
    expect(monthly.subscription_data.metadata.allianceCohort).toBe(key);
    expect(first.idempotencyKey).toBe(retry.idempotencyKey);
  });
  it.each([[0, 25], [1525, 9.75], [2350, 5]])("charges the verified shortfall after %i cents, subject to the minimum", async (funded, amount) => {
    support(funded);
    mocks.actor.mockResolvedValue({ id: "actor", discordId: "discord", allianceId: "alliance", isOfficer: false });
    expect((await submit({ ...payment, amount, returnTo: "https://other.invalid" })).status).toBe(200);
    const [params, options] = mocks.create.mock.calls[0];
    expect(params).toMatchObject({
      client_reference_id: "actor", mode: "payment",
      metadata: { source, playerId: "actor", userId: "web-user" },
      success_url: base + "/support/success?session_id={CHECKOUT_SESSION_ID}&source=alliance_support",
      cancel_url: base + "/support/cancel?source=alliance_support",
    });
    expect(params.line_items[0].price_data.unit_amount).toBe(amount * 100);
    expect(options.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      "support_checkout_started", { source, mode: "payment" }, { distinctId: "web-user" },
    );
  });
  it("rejects stale amounts, met goals and misconfigured prices", async () => {
    support(1200);
    expect((await submit(payment)).status).toBe(409);
    support(2500);
    expect((await submit(subscription)).status).toBe(409);
    expect((await submit(payment)).status).toBe(409);
    support(0);
    vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "usd");
    expect((await submit(subscription)).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("requires the signed-in member's active profile and a valid request", async () => {
    expect((await submit(payment, "https://elsewhere.invalid")).status).toBe(403);
    expect((await submit({ ...payment, allianceId: "other" })).status).toBe(403);
    expect((await submit({ ...payment, allianceId: null })).status).toBe(400);
    expect((await submit({ ...payment, source: undefined })).status).toBe(400);
    expect((await submit({ ...subscription, tierAmount: 5 })).status).toBe(400);
    mocks.auth.mockResolvedValueOnce(null);
    expect((await submit(subscription)).status).toBe(401);
    mocks.actor.mockResolvedValueOnce({ discordId: "another", allianceId: "alliance" });
    expect((await submit(payment)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("fails closed on database errors, recent pending support and existing plans", async () => {
    mocks.db.supportDonation.findMany.mockRejectedValueOnce(new Error("offline"));
    expect((await submit(payment)).status).toBe(503);
    mocks.db.supportDonation.findFirst.mockResolvedValueOnce({ status: "pending" }).mockResolvedValueOnce({ status: "succeeded" });
    expect((await submit(payment)).status).toBe(409);
    expect((await submit(subscription)).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("permits only test keys on beta and uses the existing monthly plan with profile metadata", async () => {
    vi.stubEnv("APP_ENV", "beta");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_fixture");
    expect((await submit(subscription)).status).toBe(403);
    expect((await submit(payment)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
    expect((await submit(subscription)).status).toBe(200);
    const [params] = mocks.create.mock.calls[0];
    expect(params.line_items[0].price_data).toMatchObject({ unit_amount: 2500, recurring: { interval: "month" } });
    expect(params.subscription_data.metadata).toMatchObject({ source, playerId: "actor", discordId: "discord" });
    expect(params.subscription_data.metadata).not.toHaveProperty("userId");
  });
});

describe("roster screenshot checkout", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("only lets beta create test-mode roster sessions, even with a production build", async () => {
    vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "beta");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_fixture");
    expect((await submit(payment)).status).toBe(403);
    expect((await submit(subscription)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
    expect((await submit(subscription)).status).toBe(200);
  });
  it("uses the active uploader and fixed return destinations, even for an officer acting on another profile", async () => {
    mocks.db.player.findUnique.mockResolvedValue({ id: "target", allianceId: "alliance" });
    const response = await submit({ ...subscription, targetPlayerId: "target", returnTo: "https://other.invalid" });
    expect(await response.json()).toEqual({ url: "https://checkout.example/" });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      success_url: `${base}/support/success?session_id={CHECKOUT_SESSION_ID}&source=roster_screenshots`,
      cancel_url: `${base}/support/cancel?source=roster_screenshots`,
      client_reference_id: "actor",
      metadata: { source, playerId: "actor", userId: "web-user", discordId: "discord", supporterName: "Actor", botUserId: "bot-user" },
    }));
    expect(mocks.create.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(500);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      "support_checkout_started", { source, mode: "subscription" }, { distinctId: "web-user" },
    );
    expect(mocks.db.player.findFirst).not.toHaveBeenCalled();
  });

  it.each([5, 7.5, 10])("rejects obsolete one-time roster checkout for €%s", async amount => {
    expect((await submit({ ...payment, amount })).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("does not offer payment for a roster the uploader cannot edit", async () => {
    mocks.db.player.findUnique.mockResolvedValueOnce({ id: "target", allianceId: "different" });
    expect((await submit({ ...subscription, targetPlayerId: "target" })).status).toBe(403);
    expect((await submit({ ...subscription, targetPlayerId: "missing" })).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("limits the contextual subscription to the advertised monthly amount", async () => {
    expect((await submit({ ...subscription, tierAmount: 25 })).status).toBe(400);
    expect((await submit(subscription)).status).toBe(200);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const checkout = mocks.create.mock.calls[0][0];
    expect(checkout.line_items[0].price_data).toMatchObject({ unit_amount: 500, recurring: { interval: "month" } });
    expect(checkout.subscription_data.metadata).toMatchObject({ source, playerId: "actor" });
    expect(checkout.subscription_data.metadata).not.toHaveProperty("userId");
  });

  it("rechecks the current batch, alliance support, active subscriptions and donor grace", async () => {
    expect((await submit({ ...subscription, requested: 1 })).status).toBe(409);
    // The rolling window excludes its end. A same-millisecond fixture falls outside it.
    mocks.db.supportDonation.findMany.mockResolvedValueOnce([{ amountMinor: 2500, createdAt: new Date(Date.now() - 60_000) }]);
    expect((await submit(subscription)).status).toBe(409);
    mocks.db.supportDonation.findFirst.mockResolvedValueOnce({ id: "existing" });
    expect((await submit(subscription)).status).toBe(409);
    mocks.db.supportDonation.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "prior-donor" });
    const grace = await submit(subscription);
    expect(grace.status).toBe(409);
    expect((await grace.json()).error).toContain("current allowance");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it.each([["pending", "still processing"], ["succeeded", "already have a monthly plan"]])(
    "guards against duplicate checkout for %s support even without personal access",
    async (status, message) => {
      vi.setSystemTime(new Date("2027-04-15T12:00:00Z"));
      mocks.db.supportDonation.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ status });
      const response = await submit(subscription);
      expect(response.status).toBe(409);
      expect((await response.json()).error).toContain(message);
      expect(mocks.db.supportDonation.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
        where: {
          OR: [{ discordId: "discord" }, { playerId: "actor" }, { botUserId: "bot-user" }],
          AND: [{ OR: [
            { status: "pending" },
            { stripeSubscriptionId: { not: null }, stripeSubscriptionStatus: { in: ["active", "trialing", "past_due"] } },
          ] }],
        },
      }));
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it("rejects cross-origin, malformed, signed-out and mismatched profile attempts", async () => {
    expect((await submit(subscription, "https://other.invalid")).status).toBe(403);
    expect((await submit({ ...subscription, requested: -1 })).status).toBe(400);
    expect((await submit({ ...subscription, mode: "unknown" })).status).toBe(400);
    mocks.auth.mockResolvedValueOnce(null);
    expect((await submit(subscription)).status).toBe(401);
    mocks.actor.mockResolvedValueOnce({ id: "other", discordId: "different" });
    expect((await submit(subscription)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("fails closed if quota cannot be verified or the advertised price is unavailable", async () => {
    mocks.db.rosterUploadEvent.aggregate.mockRejectedValueOnce(new Error("offline"));
    expect((await submit(subscription)).status).toBe(503);
    vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "10");
    expect((await submit(subscription)).status).toBe(409);
    vi.stubEnv("STRIPE_SUPPORT_MIN_AMOUNT", "5");
    vi.stubEnv("STRIPE_SUPPORT_CURRENCY", "usd");
    expect((await submit(subscription)).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps ordinary guest support unchanged", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await submit({ mode: "payment", amount: 25 })).status).toBe(200);
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      metadata: { source: "cerebro_support_page" },
      success_url: `${base}/support/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/support/cancel`,
    });
    expect(mocks.actor).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });
});

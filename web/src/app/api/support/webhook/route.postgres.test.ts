import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import Stripe from "stripe";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { allianceFundingCohort } from "@/lib/alliance-funding-metrics";
import { getAllianceScreenshotUnlockStatus } from "@/lib/support-status";
import { GET as readQuota } from "../../profile/roster/quota/route";
import { POST as webhook } from "./route";

// Use a disposable loopback database with the current Prisma schema.
// DATABASE_URL=$SUPPORT_TEST_DATABASE_URL pnpm exec prisma db push --skip-generate
const { capture, profile } = vi.hoisted(() => ({ capture: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const datasourceUrl = process.env.SUPPORT_TEST_DATABASE_URL ?? "postgresql://unused@127.0.0.1:1/cerebro_test_support";
  const url = new URL(datasourceUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/cerebro_test_support" || url.search) {
    throw new Error("Support tests require a disposable loopback cerebro_test_support database.");
  }
  return { prisma: new PrismaClient({ datasourceUrl }) };
});
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: profile }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: capture }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

describe.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL)("signed roster payments on PostgreSQL", () => {
  const id = randomUUID();
  const actor = { id, discordId: `discord-${id}`, botUserId: null, allianceId: null };
  const session = {
    id: `cs_test_${id}`, mode: "payment", currency: "eur", amount_total: 1000,
    metadata: { source: "roster_screenshots", userId: `user-${id}`, playerId: id, discordId: actor.discordId },
  };
  const secret = `whsec_${id}`;
  const stripe = new Stripe("sk_test_synthetic");
  const where = { stripeCheckoutSessionId: session.id };
  const renewalId = `in_test_${id}`;

  beforeAll(async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_synthetic");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
    profile.mockResolvedValue(actor);
    await prisma.player.create({ data: { ...actor, ingameName: "Synthetic uploader" } });
  });
  afterEach(async () => {
    capture.mockClear();
    const fixtures = { stripeCheckoutSessionId: { in: [session.id, renewalId] } };
    for (const donation of await prisma.supportDonation.findMany({ where: fixtures, select: { id: true } })) {
      await prisma.botJob.deleteMany({ where: { type: "ASSIGN_SUPPORTER_ROLE", referenceId: donation.id } });
      await prisma.supportDonation.delete({ where: { id: donation.id } });
    }
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    try {
      await prisma.player.deleteMany({ where: { id } });
    } finally {
      await prisma.$disconnect();
    }
  });

  function deliver(type: string, object: object, signingSecret = secret) {
    const payload = JSON.stringify({
      id: `evt_${type}_${id}`, type, livemode: false, data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });
    return webhook(new NextRequest("https://cerebro.example/api/support/webhook", {
      method: "POST", headers: { "stripe-signature": signature }, body: payload,
    }));
  }
  async function quota(now = "2027-01-15T12:00:00Z") {
    // Keep signed deliveries on the real clock while testing the fixed donor grace period.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    try {
      const response = await readQuota(new NextRequest("https://cerebro.example/api/profile/roster/quota"));
      expect(response.status).toBe(200);
      return await response.json();
    } finally {
      vi.useRealTimers();
    }
  }

  it("settles a legacy one-time checkout once without granting personal uploads", async () => {
    const pending = () => deliver("checkout.session.completed", { ...session, payment_status: "unpaid" });
    const confirmed = (signature?: string) =>
      deliver("checkout.session.async_payment_succeeded", { ...session, payment_status: "paid" }, signature);
    expect((await confirmed("wrong-signature")).status).toBe(400);
    expect(await prisma.supportDonation.count({ where })).toBe(0);

    expect((await pending()).status).toBe(200);
    const donation = await prisma.supportDonation.update({ where, data: { createdAt: new Date("2027-01-10T12:00:00Z") } });
    const jobs = () => prisma.botJob.count({ where: { type: "ASSIGN_SUPPORTER_ROLE", referenceId: donation.id } });
    expect(donation.status).toBe("pending");
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(await jobs()).toBe(0);
    expect(capture).not.toHaveBeenCalled();

    expect((await confirmed()).status).toBe(200);
    expect((await confirmed()).status).toBe(200);
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(await jobs()).toBe(1);
    expect((await pending()).status).toBe(200);
    expect(await prisma.supportDonation.findUnique({ where })).toMatchObject({ id: donation.id, status: "succeeded" });
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(await jobs()).toBe(1);
    expect(capture).toHaveBeenCalledExactlyOnceWith(
      "support_webhook_completed", { source: "roster_screenshots", mode: "payment" }, { distinctId: session.metadata.userId },
    );
  });

  it("limits a previous donor's access to the fixed grace period", async () => {
    expect((await deliver("checkout.session.completed", { ...session, payment_status: "paid" })).status).toBe(200);
    await prisma.supportDonation.update({ where, data: { createdAt: new Date("2026-12-26T14:47:59Z") } });
    expect((await quota()).unlimitedReason).toBe("personal_grace");
    expect((await quota("2027-03-26T23:00:00Z")).unlimitedReason).toBeUndefined();
  });

  it.each(["paid", "unpaid"])("preserves cancellation after an initially %s checkout confirms again", async payment_status => {
    const subscription = `sub_${id}`;
    const checkout = { ...session, payment_status, mode: "subscription", amount_total: 500, subscription };
    expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
    await prisma.supportDonation.update({ where, data: { createdAt: new Date("2027-01-10T12:00:00Z") } });
    expect((await quota()).unlimitedReason).toBe(payment_status === "paid" ? "personal_supporter" : undefined);
    expect((await deliver("customer.subscription.deleted", { id: subscription, status: "canceled" })).status).toBe(200);
    expect((await quota()).unlimitedReason).toBeUndefined();
    const confirmation = payment_status === "paid" ? "checkout.session.completed" : "checkout.session.async_payment_succeeded";
    expect((await deliver(confirmation, { ...checkout, payment_status: "paid" })).status).toBe(200);
    expect(await prisma.supportDonation.findUnique({ where })).toMatchObject({
      stripeSubscriptionStatus: "canceled", status: "succeeded",
    });
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(capture).toHaveBeenCalledOnce();
  });

  it("acknowledges concurrent successful deliveries with one donation, role job and conversion", async () => {
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      deliver("checkout.session.completed", { ...session, payment_status: "paid" })));
    expect(responses.map(response => response.status)).toEqual([200, 200, 200, 200, 200]);
    const donation = await prisma.supportDonation.findUniqueOrThrow({ where });
    expect(donation.status).toBe("succeeded");
    expect(await prisma.botJob.count({ where: { type: "ASSIGN_SUPPORTER_ROLE", referenceId: donation.id } })).toBe(1);
    expect(capture).toHaveBeenCalledOnce();
  });

  it("counts a signed alliance sponsorship once, follows the linked profile and respects cancellation", async () => {
    const subscription = `sub_${id}`;
    const checkout = {
      ...session, payment_status: "paid", mode: "subscription", amount_total: 2500, subscription,
      metadata: { ...session.metadata, source: "alliance_support" },
    };
    const group = await prisma.alliance.create({ data: { name: `Synthetic ${id}` } });
    const status = () => getAllianceScreenshotUnlockStatus(group.id, { db: prisma });
    try {
      await prisma.player.update({ where: { id }, data: { allianceId: group.id } });
      expect((await status()).unlocked).toBe(false);
      expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
      expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
      expect(await status()).toMatchObject({ unlocked: true, currentMonthMinor: 2500, projectedLockAt: null });
      expect(capture).toHaveBeenCalledExactlyOnceWith(
        "support_webhook_completed", { source: "alliance_support", mode: "subscription" }, { distinctId: session.metadata.userId },
      );
      await prisma.player.update({ where: { id }, data: { allianceId: null } });
      expect((await status()).unlocked).toBe(false);
      await prisma.player.update({ where: { id }, data: { allianceId: group.id } });
      await prisma.supportDonation.update({ where, data: { createdAt: new Date("2020-01-01T00:00:00Z") } });
      expect((await status()).unlocked).toBe(true);
      expect((await deliver("customer.subscription.deleted", { id: subscription, status: "canceled" })).status).toBe(200);
      expect((await status()).unlocked).toBe(false);
    } finally {
      await prisma.player.update({ where: { id }, data: { allianceId: null } });
      await prisma.alliance.delete({ where: { id: group.id } });
    }
  });

  it("keeps the original sponsorship cohort across a move and records each settled cycle once", async () => {
    const original = await prisma.alliance.create({ data: { name: "Original fixture" } });
    const current = await prisma.alliance.create({ data: { name: "New fixture" } });
    const subscription = `sub_${id}`;
    const cohort = allianceFundingCohort(original.id);
    const metadata = { source: "alliance_support", playerId: id, discordId: actor.discordId, allianceCohort: cohort };
    const checkout = {
      ...session, payment_status: "paid", mode: "subscription", amount_total: 2500, subscription,
      metadata: { ...metadata, userId: session.metadata.userId },
    };
    const renewal = {
      id: renewalId, status: "paid", billing_reason: "subscription_cycle", currency: "eur", amount_paid: 2500,
      parent: { subscription_details: { subscription, metadata } },
    };
    try {
      await prisma.player.update({ where: { id }, data: { allianceId: original.id } });
      expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
      await prisma.player.update({ where: { id }, data: { allianceId: current.id } });
      expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
      const retries = await Promise.all([deliver("invoice.payment_succeeded", renewal), deliver("invoice.payment_succeeded", renewal)]);
      expect(retries.map(response => response.status)).toEqual([200, 200]);
      expect((await getAllianceScreenshotUnlockStatus(original.id)).unlocked).toBe(false);
      expect(await getAllianceScreenshotUnlockStatus(current.id)).toMatchObject({ unlocked: true, currentMonthMinor: 2500 });
      const payments = capture.mock.calls.filter(([event]) => event === "alliance_funding_confirmed");
      expect(payments).toEqual(["sponsorship", "renewal"].map(funding_kind => [
        "alliance_funding_confirmed",
        { source: "alliance_support", alliance_cohort: cohort, funding_kind, $process_person_profile: false },
        { distinctId: `alliance-funding:${cohort}` },
      ]));
      expect(capture.mock.calls.filter(([event]) => event === "support_webhook_completed")).toHaveLength(1);
    } finally {
      await prisma.player.update({ where: { id }, data: { allianceId: null } });
      await prisma.alliance.deleteMany({ where: { id: { in: [original.id, current.id] } } });
    }
  });
});

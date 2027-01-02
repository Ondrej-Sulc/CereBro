import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import Stripe from "stripe";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { allianceFundingCohort } from "@/lib/alliance-funding-metrics";
import { getAllianceScreenshotUnlockStatus } from "@/lib/support-status";
import { getAllianceSupportWindowMinor, getPersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { GET as readQuota } from "../../profile/roster/quota/route";
import { POST as webhook } from "./route";

// Use a disposable loopback database with the current Prisma schema.
// DATABASE_URL=$SUPPORT_TEST_DATABASE_URL node scripts/bootstrap-database.cjs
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

// Recreate inconsistent pre-upgrade data in the fully migrated fixture.
async function seedLegacyReceipt(data: Prisma.SupportDonationUncheckedCreateInput) {
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SET LOCAL cerebro.ordered_subscription_writer = 'on'`;
    await tx.supportDonation.create({ data });
  });
}

describe.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL)("signed roster payments on PostgreSQL", () => {
  const id = randomUUID();
  const actor = { id, discordId: `discord-${id}`, botUserId: null, allianceId: null };
  const session = {
    id: `cs_test_${id}`, mode: "payment", currency: "eur", amount_total: 1000,
    metadata: { source: "roster_screenshots", userId: `user-${id}`, playerId: id, discordId: actor.discordId },
  };
  const secret = `whsec_${id}`;
  const stripe = new Stripe("sk_test_synthetic");
  const retrieve = vi.spyOn(Object.getPrototypeOf(stripe.subscriptions), "retrieve")
    .mockRejectedValue(new Error("Unexpected subscription lookup"));
  const where = { stripeCheckoutSessionId: session.id };
  const renewalId = `in_test_${id}`;
  const secondRenewalId = `in_second_${id}`;
  const replacementId = `cs_replacement_${id}`;
  const replacementSubscription = `sub_replacement_${id}`;

  beforeAll(async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_synthetic");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
    profile.mockResolvedValue(actor);
    await prisma.player.create({ data: { ...actor, ingameName: "Synthetic uploader" } });
  });
  afterEach(async () => {
    capture.mockClear();
    retrieve.mockClear();
    const fixtures = { stripeCheckoutSessionId: { in: [session.id, renewalId, secondRenewalId, replacementId] } };
    for (const donation of await prisma.supportDonation.findMany({ where: fixtures, select: { id: true } })) {
      await prisma.botJob.deleteMany({ where: { type: "ASSIGN_SUPPORTER_ROLE", referenceId: donation.id } });
      await prisma.supportDonation.delete({ where: { id: donation.id } });
    }
    await prisma.supportSubscriptionState.deleteMany({ where: { stripeSubscriptionId: { in: [`sub_${id}`, replacementSubscription] } } });
  });
  afterAll(async () => {
    retrieve.mockRestore();
    vi.unstubAllEnvs();
    try {
      await prisma.player.deleteMany({ where: { id } });
    } finally {
      await prisma.$disconnect();
    }
  });

  function deliver(type: string, object: object, signingSecret = secret, created = Math.floor(Date.now() / 1000)) {
    const payload = JSON.stringify({
      id: `evt_${randomUUID()}`, type, created, livemode: false, data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });
    return webhook(new NextRequest("https://cerebro.example/api/support/webhook", {
      method: "POST", headers: { "stripe-signature": signature }, body: payload,
    }));
  }
  // Roster uploads also honor calendar-month and lifetime donations in production.
  // Check subscription-only access separately, after the fixed donor grace period.
  async function subscriptionAccess() {
    return (await getPersonalScreenshotAccess(prisma, { playerId: id }, new Date("2027-04-01T00:00:00Z"))).kind;
  }

  async function quota() {
    const response = await readQuota(new NextRequest("https://cerebro.example/api/profile/roster/quota"));
    expect(response.status).toBe(200);
    return response.json();
  }

  it("only grants access on settlement and preserves it across duplicate and out-of-order webhooks", async () => {
    const pending = () => deliver("checkout.session.completed", { ...session, payment_status: "unpaid" });
    const confirmed = (signature?: string) =>
      deliver("checkout.session.async_payment_succeeded", { ...session, payment_status: "paid" }, signature);
    expect((await confirmed("wrong-signature")).status).toBe(400);
    expect(await prisma.supportDonation.count({ where })).toBe(0);

    expect((await pending()).status).toBe(200);
    const donation = await prisma.supportDonation.findUniqueOrThrow({ where });
    const jobs = () => prisma.botJob.count({ where: { type: "ASSIGN_SUPPORTER_ROLE", referenceId: donation.id } });
    expect(donation.status).toBe("pending");
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(await jobs()).toBe(0);
    expect(capture).not.toHaveBeenCalled();

    expect((await confirmed()).status).toBe(200);
    expect((await confirmed()).status).toBe(200);
    expect(await quota()).toMatchObject({ personalLifetimeMinor: 1000, unlimitedReason: "personal_supporter" });
    expect(await jobs()).toBe(1);
    expect((await pending()).status).toBe(200);
    expect(await prisma.supportDonation.findUnique({ where })).toMatchObject({ id: donation.id, status: "succeeded" });
    expect((await quota()).unlimitedReason).toBe("personal_supporter");
    expect(await jobs()).toBe(1);
    expect(capture).toHaveBeenCalledExactlyOnceWith(
      "support_webhook_completed", { source: "roster_screenshots", mode: "payment" }, { distinctId: session.metadata.userId },
    );
  });

  it.each(["paid", "unpaid"])("preserves cancellation after an initially %s checkout confirms again", async payment_status => {
    const subscription = `sub_${id}`;
    const checkout = { ...session, payment_status, mode: "subscription", amount_total: 500, subscription };
    // Send both signed events outside the current month. An asynchronous
    // settlement records its own event date and can independently grant that month.
    const paidAt = Date.parse("2020-01-01T00:00:00Z") / 1000;
    expect((await deliver("checkout.session.completed", checkout, secret, paidAt)).status).toBe(200);
    expect((await quota()).unlimitedReason).toBe(payment_status === "paid" ? "personal_supporter" : undefined);
    expect((await deliver("customer.subscription.deleted", { id: subscription, status: "canceled" })).status).toBe(200);
    expect((await quota()).unlimitedReason).toBeUndefined();
    const confirmation = payment_status === "paid" ? "checkout.session.completed" : "checkout.session.async_payment_succeeded";
    expect((await deliver(confirmation, { ...checkout, payment_status: "paid" }, secret, paidAt + 1)).status).toBe(200);
    expect(await prisma.supportDonation.findUnique({ where })).toMatchObject({
      stripeSubscriptionStatus: "canceled", status: "succeeded",
      createdAt: new Date((payment_status === "paid" ? paidAt : paidAt + 1) * 1000),
    });
    expect((await quota()).unlimitedReason).toBeUndefined();
    expect(capture).toHaveBeenCalledOnce();
  });

  it.each([
    ["active", "unpaid", "unpaid"],
    ["active", "past_due", "active"],
    ["past_due", "active", "past_due"],
    ["past_due", "active", "active"],
  ])("checks delayed changes across migration (stored %s, delivery %s, current %s)", async (stored, delivered, current) => {
    const stripeSubscriptionId = `sub_${id}`;
    const snapshotAt = new Date("2027-01-02T12:00:00Z");
    await prisma.supportSubscriptionState.create({ data: { stripeSubscriptionId, status: stored, snapshotAt } });
    await seedLegacyReceipt({
      ...where, stripeSubscriptionId, status: "succeeded", amountMinor: 2500, currency: "eur", playerId: id,
      stripeSubscriptionStatus: stored,
    });
    const event = { id: stripeSubscriptionId, status: delivered };
    const resend = () => deliver("customer.subscription.updated", event, secret, snapshotAt.getTime() / 1000 - 1);
    retrieve.mockRejectedValueOnce(new Error("Service unavailable"));
    expect((await resend()).status).toBe(503);
    expect(await prisma.supportDonation.findUniqueOrThrow({ where })).toMatchObject({ stripeSubscriptionStatus: stored });

    retrieve.mockResolvedValueOnce({ id: stripeSubscriptionId, status: current });
    expect((await resend()).status).toBe(200);
    expect((await resend()).status).toBe(200);
    expect(retrieve).toHaveBeenCalledTimes(2);
    expect(await prisma.supportDonation.findUniqueOrThrow({ where })).toMatchObject({ stripeSubscriptionStatus: current });
    expect(await subscriptionAccess()).toBe(current === "active" ? "subscription" : "locked");
  });

  it("keeps a newer cancellation that arrives while a migrated plan is being checked", async () => {
    const stripeSubscriptionId = `sub_${id}`;
    const snapshotAt = new Date("2027-01-02T12:00:00Z");
    await prisma.supportSubscriptionState.create({ data: { stripeSubscriptionId, status: "active", snapshotAt } });
    const created = snapshotAt.getTime() / 1000;
    const event = { id: stripeSubscriptionId, status: "unpaid" };
    retrieve.mockImplementationOnce(async () => {
      // A newer event must be able to acquire the lock while the remote read is pending.
      expect((await deliver("customer.subscription.deleted", event, secret, created + 1)).status).toBe(200);
      return { id: stripeSubscriptionId, status: "active" };
    });
    expect((await deliver("customer.subscription.updated", event, secret, created)).status).toBe(200);
    expect(retrieve).toHaveBeenCalledOnce();
    expect(await prisma.supportSubscriptionState.findUniqueOrThrow({ where: { stripeSubscriptionId } }))
      .toMatchObject({ status: "canceled" });
  });

  it("keeps a deletion received before the first payment across late checkout, renewal and active update", async () => {
    const subscription = `sub_${id}`;
    // This is the exact old worker query. It must not acknowledge zero updates
    // before the signed deletion is delivered to the new worker below.
    await expect(prisma.supportDonation.updateMany({
      where: { stripeSubscriptionId: subscription },
      data: { stripeSubscriptionStatus: "canceled" },
    })).rejects.toMatchObject({ code: "P2034" });
    const checkout = { ...session, payment_status: "paid", mode: "subscription", subscription };
    const renewal = {
      id: renewalId, status: "paid", billing_reason: "subscription_cycle", currency: "eur", amount_paid: 500,
      parent: { subscription_details: { subscription, metadata: session.metadata } },
    };
    expect((await deliver("customer.subscription.deleted", { id: subscription, status: "canceled" }, secret, 300)).status).toBe(200);
    expect((await deliver("checkout.session.completed", checkout, secret, 100)).status).toBe(200);
    expect((await deliver("invoice.payment_succeeded", renewal, secret, 200)).status).toBe(200);
    expect((await deliver("customer.subscription.updated", { id: subscription, status: "active" }, secret, 299)).status).toBe(200);
    const receipts = await prisma.supportDonation.findMany({ where: { stripeSubscriptionId: subscription } });
    expect(receipts).toHaveLength(2);
    for (const receipt of receipts) {
      expect(receipt).toMatchObject({
        status: "succeeded", stripeSubscriptionStatus: "canceled", playerId: id, discordId: actor.discordId,
      });
    }
    expect(await subscriptionAccess()).toBe("locked");
    expect((await quota()).unlimitedReason).toBe("personal_lifetime_supporter");
  });

  it("serializes deletion with checkout and distinct invoices without extending the paid window or blocking a new plan", async () => {
    const subscription = `sub_${id}`;
    const customer = `cus_${id}`;
    const checkout = { ...session, payment_status: "paid", mode: "subscription", subscription, customer, amount_total: 2500 };
    const invoice = {
      id: renewalId, status: "paid", billing_reason: "subscription_cycle", currency: "eur", amount_paid: 2500, customer,
      parent: { subscription_details: { subscription, metadata: session.metadata } },
    };
    const now = new Date();
    const paid = Math.floor(now.getTime() / 1000) - 40 * 86400;
    const group = await prisma.alliance.create({ data: { name: `Synthetic ${id}` } });
    try {
      await prisma.player.update({ where: { id }, data: { allianceId: group.id } });
      const responses = await Promise.all([
        deliver("checkout.session.completed", checkout, secret, paid - 2),
        deliver("customer.subscription.deleted", { id: subscription, status: "canceled" }, secret, paid + 1),
        deliver("invoice.payment_succeeded", invoice, secret, paid),
        deliver("customer.subscription.updated", { id: subscription, status: "active" }, secret, paid + 1),
      ]);
      expect(responses.map(response => response.status)).toEqual([200, 200, 200, 200]);
      const late = { ...invoice, id: secondRenewalId };
      expect((await deliver("invoice.payment_succeeded", late, secret, paid - 1)).status).toBe(200);
      expect((await deliver("customer.subscription.updated", { id: subscription, status: "active" }, secret, paid + 2)).status).toBe(200);
      expect(await prisma.supportDonation.count({ where: {
        stripeSubscriptionId: subscription, stripeSubscriptionStatus: "canceled", playerId: id, status: "succeeded",
      } })).toBe(3);
      expect(await subscriptionAccess()).toBe("locked");
      expect(await getAllianceScreenshotUnlockStatus(group.id, { now: new Date(now.getTime() + 60000) }))
        .toMatchObject({ unlocked: false, currentMonthMinor: 0 });
      const replacement = { ...checkout, id: replacementId, subscription: replacementSubscription };
      expect((await deliver("checkout.session.completed", replacement)).status).toBe(200);
      expect(await subscriptionAccess()).toBe("subscription");
      expect((await quota()).unlimitedReason).toBe("personal_supporter");
      expect(await getAllianceScreenshotUnlockStatus(group.id)).toMatchObject({ unlocked: true, currentMonthMinor: 2500 });
    } finally {
      await prisma.player.update({ where: { id }, data: { allianceId: null } });
      await prisma.alliance.delete({ where: { id: group.id } });
    }
  });

  it.each([
    [null, "canceled"],
    ["active", "canceled"],
    ["canceled", "active"],
  ] as const)("preserves legacy cancellation and attribution with state %s and receipt %s", async (seeded, receipt) => {
    const subscription = `sub_${id}`;
    const customer = `cus_${id}`;
    if (seeded) {
      // Some old receipts predate the recorded subscription state.
      await prisma.supportSubscriptionState.create({ data: { stripeSubscriptionId: subscription, status: seeded } });
    }
    await seedLegacyReceipt({
      ...where, status: "succeeded", amountMinor: 500, currency: "eur", playerId: id, discordId: actor.discordId,
      stripeCustomerId: customer, stripeSubscriptionId: subscription, stripeSubscriptionStatus: receipt,
    });
    const renewal = {
      id: renewalId, status: "paid", billing_reason: "subscription_cycle", currency: "eur", amount_paid: 500,
      customer, subscription,
    };
    expect((await deliver("invoice.payment_succeeded", renewal)).status).toBe(200);
    expect((await deliver("customer.subscription.updated", { id: subscription, status: "active" })).status).toBe(200);
    expect(await prisma.supportDonation.count({ where: {
      stripeSubscriptionId: subscription, stripeSubscriptionStatus: "canceled",
      status: "succeeded", playerId: id, discordId: actor.discordId,
    } })).toBe(2);
  });

  it("uses a late linked checkout for future metadata-free renewals without relinking the earlier invoice", async () => {
    const subscription = `sub_${id}`;
    const customer = `cus_${id}`;
    const invoice = { subscription, customer, billing_reason: "subscription_cycle", status: "paid", amount_paid: 500, currency: "eur" };
    const checkout = { ...session, customer, subscription, mode: "subscription", payment_status: "paid" };
    expect((await deliver("invoice.payment_succeeded", { ...invoice, id: renewalId }, secret, 200)).status).toBe(200);
    expect((await deliver("checkout.session.completed", checkout, secret, 100)).status).toBe(200);
    expect((await deliver("invoice.payment_succeeded", { ...invoice, id: secondRenewalId }, secret, 300)).status).toBe(200);
    expect((await deliver("invoice.payment_succeeded", { ...invoice, id: renewalId }, secret, 200)).status).toBe(200);
    const read = (stripeCheckoutSessionId: string) => prisma.supportDonation.findUniqueOrThrow({ where: { stripeCheckoutSessionId } });
    expect(await read(renewalId)).toMatchObject({ playerId: null, discordId: null });
    expect(await read(secondRenewalId)).toMatchObject({ playerId: id, discordId: actor.discordId });
  });

  it.each(["customer", "subscription"])("never borrows a renewal identity across a different %s", async different => {
    const subscription = `sub_${id}`;
    const customer = `cus_${id}`;
    const checkout = { ...session, customer, subscription, mode: "subscription", payment_status: "paid" };
    expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
    const invoice = {
      id: renewalId, billing_reason: "subscription_cycle", status: "paid", amount_paid: 500, currency: "eur",
      customer: different === "customer" ? `cus_other_${id}` : customer,
      subscription: different === "subscription" ? replacementSubscription : subscription,
    };
    expect((await deliver("invoice.payment_succeeded", invoice)).status).toBe(200);
    const receipt = await prisma.supportDonation.findUniqueOrThrow({ where: { stripeCheckoutSessionId: renewalId } });
    expect(receipt).toMatchObject({ status: "succeeded", playerId: null, discordId: null });
  });

  it.each([
    ["anonymization", { anonymizedAt: new Date() }],
    ["deletion", { deletedAt: new Date() }],
    ["consent revocation", { consentRevoked: true }],
    ["manual unlink", { playerId: null, discordId: null, botUserId: null }],
  ] as const)("does not recover a prior identity across %s", async (_, data) => {
    const subscription = `sub_${id}`;
    const customer = `cus_${id}`;
    const checkout = { ...session, customer, subscription, mode: "subscription", payment_status: "paid" };
    const invoice = { subscription, customer, billing_reason: "subscription_cycle", status: "paid", amount_paid: 500, currency: "eur" };
    expect((await deliver("checkout.session.completed", checkout, secret, 100)).status).toBe(200);
    expect((await deliver("invoice.payment_succeeded", { ...invoice, id: renewalId }, secret, 200)).status).toBe(200);
    const prior = await prisma.supportDonation.update({ where: { stripeCheckoutSessionId: renewalId }, data });
    expect((await deliver("invoice.payment_succeeded", { ...invoice, id: secondRenewalId }, secret, 300)).status).toBe(200);
    const receipt = await prisma.supportDonation.findUniqueOrThrow({ where: { stripeCheckoutSessionId: secondRenewalId } });
    expect(receipt).toMatchObject({ status: "succeeded", playerId: null, discordId: null, supporterName: null });
    expect(await prisma.botJob.count({ where: { referenceId: receipt.id } })).toBe(0);
    expect(await prisma.supportDonation.findUnique({ where: { id: prior.id } })).toMatchObject(data);
  });

  it.each([
    ["past_due", null],
    ["active", null],
    ["active", new Date("2026-01-01T00:00:00Z")],
  ] as const)("requires a later event to recover legacy past_due with state %s at %s", async (status, lastEventAt) => {
    const subscription = `sub_${id}`;
    const key = { stripeSubscriptionId: subscription };
    await prisma.supportSubscriptionState.create({ data: { ...key, status, lastEventAt } });
    await seedLegacyReceipt({
      ...where, ...key, status: "succeeded", amountMinor: 500, currency: "eur", playerId: id,
      stripeSubscriptionStatus: "past_due",
    });
    const activate = async (created: number) => {
      const event = { id: subscription, status: "active" };
      expect((await deliver("customer.subscription.updated", event, secret, created)).status).toBe(200);
    };
    const old = Math.floor(Date.now() / 1000) - 3600;
    await activate(old);
    const restricted = await prisma.supportSubscriptionState.findUniqueOrThrow({ where: key });
    expect(restricted.status).toBe("past_due");
    const cutoff = restricted.lastEventAt!.getTime() / 1000;
    expect(cutoff).toBeGreaterThan(old);
    await activate(Math.floor(cutoff));
    expect(await subscriptionAccess()).toBe("locked");
    await activate(Math.floor(cutoff) + 1);
    expect(await subscriptionAccess()).toBe("subscription");
    expect((await quota()).unlimitedReason).toBe("personal_supporter");
  });

  it.each([
    ["active", "past_due"],
    ["past_due", "active"],
  ])("breaks same-second ties conservatively for %s then %s and accepts a later recovery", async (first, second) => {
    const subscription = `sub_${id}`;
    const update = async (status: string, created: number) => {
      const response = await deliver("customer.subscription.updated", { id: subscription, status }, secret, created);
      expect(response.status).toBe(200);
    };
    await update(first, 200);
    await update(second, 200);
    await update("active", 199);
    const checkout = { ...session, payment_status: "paid", mode: "subscription", subscription };
    expect((await deliver("checkout.session.completed", checkout)).status).toBe(200);
    expect(await prisma.supportDonation.findUnique({ where })).toMatchObject({ stripeSubscriptionStatus: "past_due" });
    expect(await subscriptionAccess()).toBe("locked");
    await update("active", 201);
    await update("unpaid", 200);
    expect(await subscriptionAccess()).toBe("subscription");
    expect((await quota()).unlimitedReason).toBe("personal_supporter");
    await update("paused", 202);
    expect(await subscriptionAccess()).toBe("locked");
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

  it.each([true, false])("counts the lower amount on an exact tie in both quota and support (larger first: %s)", async largerFirst => {
    const subscription = `sub_${id}`;
    const paid = Date.parse("2027-01-03T00:00:00Z") / 1000;
    const invoice = (invoiceId: string, amount: number) => deliver("invoice.payment_succeeded", {
      id: invoiceId, status: "paid", billing_reason: "subscription_cycle", currency: "eur", amount_paid: amount,
      parent: { subscription_details: { subscription, metadata: session.metadata } },
    }, secret, paid);
    const group = await prisma.alliance.create({ data: { name: `Synthetic ${id}` } });
    try {
      await prisma.player.update({ where: { id }, data: { allianceId: group.id } });
      const large = () => invoice(renewalId, 2500);
      const small = () => invoice(secondRenewalId, 500);
      for (const send of largerFirst ? [large, small] : [small, large]) {
        expect((await send()).status).toBe(200);
      }
      const now = new Date("2027-01-10T12:00:00Z");
      const windowStart = new Date("2026-12-11T12:00:00Z");
      const quotaAmount = await getAllianceSupportWindowMinor(prisma, group.id, windowStart, now);
      const status = await getAllianceScreenshotUnlockStatus(group.id, { now });
      expect([quotaAmount, status.currentMonthMinor, status.unlocked]).toEqual([500, 500, false]);
    } finally {
      await prisma.player.update({ where: { id }, data: { allianceId: null } });
      await prisma.alliance.delete({ where: { id: group.id } });
    }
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

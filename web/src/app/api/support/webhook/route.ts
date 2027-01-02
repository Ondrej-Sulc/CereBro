import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { trackAllianceFunding } from "@/lib/alliance-funding-metrics";
import logger from "@/lib/logger";
import { updateStoredSubscriptionStatus, upsertSupportDonation } from "@/lib/support-donations";
import { ALLIANCE_CHECKOUT_SOURCE, ROSTER_CHECKOUT_SOURCE, trackSupportCheckout } from "@/lib/support-checkout";
import {
  getInvoiceSubscriptionId,
  getInvoiceSubscriptionMetadata,
} from "@/lib/stripe-support-invoice";
import { withRouteContext } from "@/lib/with-request-context";

function getPaymentIntentId(paymentIntent: string | Stripe.PaymentIntent | null): string | null {
  if (!paymentIntent) return null;
  return typeof paymentIntent === "string" ? paymentIntent : paymentIntent.id;
}

function getCustomerId(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null): string | null {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
}

function getSubscriptionId(subscription: string | Stripe.Subscription | null | undefined): string | null {
  if (!subscription) return null;
  return typeof subscription === "string" ? subscription : subscription.id;
}

function mapDonationStatus(event: Stripe.Event, session: Stripe.Checkout.Session): string {
  if (event.type === "checkout.session.async_payment_failed") {
    return "failed";
  }

  if (session.payment_status === "paid" || event.type === "checkout.session.async_payment_succeeded") {
    return "succeeded";
  }

  return "pending";
}

const CHECKOUT_SESSION_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
]);

function firstActivePayment(donation: Awaited<ReturnType<typeof upsertSupportDonation>>) {
  return donation.firstSupporterPaymentEvent && donation.retentionState === "ACTIVE"
    && !donation.anonymizedAt && !donation.deletedAt && !donation.consentRevoked;
}

export const POST = withRouteContext(async (request: NextRequest): Promise<NextResponse> => {
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripeSecretKey || !webhookSecret) {
    return NextResponse.json(
      { error: "Stripe webhook is not configured." },
      { status: 500 },
    );
  }

  const stripe = new Stripe(stripeSecretKey);
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  // Handle invoice payments for recurring subscriptions
  if (event.type === "invoice.payment_succeeded") {
    return handleInvoicePaymentSucceeded(event.data.object, event.created);
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object;
    const status = event.type === "customer.subscription.deleted" ? "canceled" : subscription.status;
    const recorded = await updateStoredSubscriptionStatus(subscription.id, status, event.created, async () => {
      const current = await stripe.subscriptions.retrieve(subscription.id, { timeout: 4000, maxNetworkRetries: 0 });
      return current.status;
    });
    if (!recorded) {
      logger.warn("Unable to confirm subscription during upgrade. Awaiting redelivery.");
      return NextResponse.json({ error: "Subscription check unavailable." }, { status: 503 });
    }
    return NextResponse.json({ received: true });
  }

  if (!CHECKOUT_SESSION_EVENTS.has(event.type)) {
    return NextResponse.json({ received: true });
  }

  // Handle checkout session events (one-time and initial subscription payment)
  const session = event.data.object as Stripe.Checkout.Session;
  const donationStatus = mapDonationStatus(event, session);
  const amountMinor = session.amount_total;
  const sessionCurrency = session.currency;
  const checkoutSessionId = session.id;

  if (typeof amountMinor !== "number" || amountMinor <= 0) {
    logger.error(
      { checkoutSessionId, eventType: event.type, amountMinor },
      "Skipping support donation webhook with invalid amount_total",
    );
    return NextResponse.json({ received: true });
  }

  if (typeof sessionCurrency !== "string" || sessionCurrency.trim().length === 0) {
    logger.error(
      { checkoutSessionId, eventType: event.type, currency: sessionCurrency },
      "Skipping support donation webhook with invalid currency",
    );
    return NextResponse.json({ received: true });
  }

  const currency = sessionCurrency.toLowerCase();
  const paymentIntentId = getPaymentIntentId(session.payment_intent);
  const stripeCustomerId = getCustomerId(session.customer);
  const stripeSubscriptionId = getSubscriptionId(session.subscription);
  const supporterEmail = session.customer_details?.email || session.customer_email || null;
  const supporterName = session.customer_details?.name || session.metadata?.supporterName || null;
  const metadataPlayerId = session.metadata?.playerId || null;
  const discordId = session.metadata?.discordId || null;
  const botUserId = session.metadata?.botUserId || null;
  const playerId = metadataPlayerId || session.client_reference_id || null;

  try {
    const donation = await upsertSupportDonation({
      amountMinor,
      currency,
      status: donationStatus,
      stripeCheckoutSessionId: checkoutSessionId,
      stripePaymentIntentId: paymentIntentId,
      stripeCustomerId,
      stripeSubscriptionId,
      createdAt: stripeSubscriptionId ? new Date(event.created * 1000) : undefined,
      supporterName,
      supporterEmail,
      playerId,
      discordId,
      botUserId,
    });

    if (
      firstActivePayment(donation) &&
      donationStatus === "succeeded" &&
      (session.metadata?.source === ROSTER_CHECKOUT_SOURCE || session.metadata?.source === ALLIANCE_CHECKOUT_SOURCE) &&
      session.metadata.userId &&
      (session.mode === "payment" || session.mode === "subscription")
    ) {
      trackSupportCheckout(session.metadata.source, "confirmed", session.mode, session.metadata.userId);
      if (session.mode === "payment") trackAllianceFunding(session.metadata, "one_time");
      else if (stripeSubscriptionId) trackAllianceFunding(session.metadata, "sponsorship");
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logger.error({ error, checkoutSessionId, eventType: event.type }, "Failed to persist support donation webhook");
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
});

async function handleInvoicePaymentSucceeded(invoice: Stripe.Invoice, created: number): Promise<NextResponse> {
  // Skip the initial invoice — it is already captured by checkout.session.completed
  if (invoice.billing_reason === "subscription_create") {
    return NextResponse.json({ received: true });
  }

  const stripeSubscriptionId = getInvoiceSubscriptionId(invoice);
  if (!stripeSubscriptionId) {
    // Not a subscription invoice — skip
    return NextResponse.json({ received: true });
  }

  if (invoice.status !== "paid") {
    return NextResponse.json({ received: true });
  }

  const amountMinor = invoice.amount_paid;
  if (typeof amountMinor !== "number" || amountMinor <= 0) {
    logger.error(
      { invoiceId: invoice.id, amountMinor },
      "Skipping invoice webhook with invalid amount_paid",
    );
    return NextResponse.json({ received: true });
  }

  const sessionCurrency = invoice.currency;
  if (typeof sessionCurrency !== "string" || sessionCurrency.trim().length === 0) {
    logger.error(
      { invoiceId: invoice.id, currency: sessionCurrency },
      "Skipping invoice webhook with invalid currency",
    );
    return NextResponse.json({ received: true });
  }

  const currency = sessionCurrency.toLowerCase();
  const stripeCustomerId = getCustomerId(invoice.customer);
  // payment_intent is not available on Invoice in Stripe SDK v20+
  const paymentIntentId: string | null = null;

  // Pull metadata from subscription_details (populated from subscription_data.metadata at checkout)
  const meta = getInvoiceSubscriptionMetadata(invoice);

  try {
    // Use invoice.id as the unique checkout session ID for recurring payments
    const donation = await upsertSupportDonation({
      amountMinor,
      currency,
      status: "succeeded",
      stripeCheckoutSessionId: invoice.id,
      stripePaymentIntentId: paymentIntentId,
      stripeCustomerId,
      stripeSubscriptionId,
      createdAt: new Date(created * 1000),
      source: "invoice",
      supporterName: meta.supporterName || null,
      supporterEmail: invoice.customer_email || null,
      playerId: meta.playerId || null,
      discordId: meta.discordId || null,
      botUserId: meta.botUserId || null,
    });

    if (invoice.billing_reason === "subscription_cycle" && firstActivePayment(donation)) {
      trackAllianceFunding(meta, "renewal");
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logger.error(
      { error, invoiceId: invoice.id, stripeSubscriptionId },
      "Failed to persist recurring invoice payment",
    );
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}

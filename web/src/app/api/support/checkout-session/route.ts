import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { auth } from "@/auth";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { isSameRequestOrigin } from "@/lib/bounded-request";
import logger from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { ROSTER_CHECKOUT_SOURCE, trackRosterCheckout } from "@/lib/roster-checkout";
import { rosterCheckoutPreviewOnly, rosterLifetimeCheckoutMinor } from "@/lib/roster-quota-summary";
import { canUploadRosterFor } from "@/lib/roster-upload-access";
import { withRouteContext } from "@/lib/with-request-context";
import { getRosterScreenshotQuota } from "@cerebro/core/services/rosterScreenshotQuotaService";

const DEFAULT_CURRENCY = "eur";
const DEFAULT_MIN_AMOUNT = 5;
const DEFAULT_MAX_AMOUNT = 1000;
const SUBSCRIPTION_TIERS = [5, 10, 25, 50] as const;

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const normalized = Number(value.replace(",", "."));
    if (Number.isFinite(normalized)) {
      return normalized;
    }
  }

  return null;
}

function parseBound(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function toMinorUnits(amount: number, currency: string): number {
  const zeroDecimalCurrencies = [
    "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"
  ];
  const threeDecimalCurrencies = ["bhd", "jod", "kwd", "omr", "tnd"];

  const lowerCurrency = currency.toLowerCase();
  if (zeroDecimalCurrencies.includes(lowerCurrency)) {
    return Math.round(amount);
  }
  if (threeDecimalCurrencies.includes(lowerCurrency)) {
    return Math.round(amount * 1000);
  }
  return Math.round(amount * 100);
}

function getBaseUrl(): string {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || process.env.BOT_BASE_URL;
  if (!baseUrl) {
    throw new Error("Missing BOT_BASE_URL or NEXT_PUBLIC_BASE_URL environment variable.");
  }
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

export const POST = withRouteContext(async (request: NextRequest): Promise<NextResponse> => {
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeSecretKey) {
    return NextResponse.json(
      { error: "Server payment configuration is missing." },
      { status: 500 },
    );
  }

  const currency = (process.env.STRIPE_SUPPORT_CURRENCY || DEFAULT_CURRENCY).toLowerCase();
  const minAmount = parseBound(process.env.STRIPE_SUPPORT_MIN_AMOUNT, DEFAULT_MIN_AMOUNT);
  const maxAmount = parseBound(process.env.STRIPE_SUPPORT_MAX_AMOUNT, DEFAULT_MAX_AMOUNT);

  if (minAmount > maxAmount) {
    return NextResponse.json(
      { error: "Server payment limits are invalid." },
      { status: 500 },
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (parsedBody === null || typeof parsedBody !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const body = parsedBody as {
    mode?: unknown; amount?: unknown; tierAmount?: unknown; source?: unknown; requested?: unknown; targetPlayerId?: unknown;
  };
  const roster = body.source === ROSTER_CHECKOUT_SOURCE;
  if (body.source !== undefined && !roster) {
    return NextResponse.json({ error: "Unknown checkout source." }, { status: 400 });
  }
  if (roster && !isSameRequestOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (roster && rosterCheckoutPreviewOnly()) {
    return NextResponse.json({ error: "Live screenshot checkout is disabled on beta." }, { status: 403 });
  }
  const mode = body.mode === "payment" ? "payment" : "subscription";

  const stripe = new Stripe(stripeSecretKey);
  let baseUrl: string;
  try {
    baseUrl = getBaseUrl();
  } catch (error) {
    logger.error({ error }, "Configuration error in checkout-session route");
    return NextResponse.json(
      { error: "Internal server configuration error." },
      { status: 500 },
    );
  }

  const session = await auth();
  const rosterUserId = roster ? session?.user?.id : null;
  let playerId: string | null = null;
  let botUserId: string | null = null;
  const discordId: string | null = session?.user?.discordId || null;
  let supporterName: string | null = session?.user?.name || null;
  const supporterEmail: string | null = session?.user?.email || null;

  if (roster) {
    if (!rosterUserId || !discordId) {
      return NextResponse.json({ error: "Sign in to unlock your uploads." }, { status: 401 });
    }
    if (
      typeof body.requested !== "number" || !Number.isSafeInteger(body.requested) || body.requested < 1 ||
      (body.mode !== "payment" && body.mode !== "subscription") ||
      (body.mode === "subscription" && body.tierAmount !== 5)
    ) {
      return NextResponse.json({ error: "Invalid screenshot checkout request." }, { status: 400 });
    }
    try {
      const player = await getUserPlayerWithAlliance();
      if (!player || player.discordId !== discordId) {
        return NextResponse.json({ error: "Select your active game profile before checkout." }, { status: 403 });
      }
      if (body.targetPlayerId !== undefined && body.targetPlayerId !== player.id) {
        if (typeof body.targetPlayerId !== "string" || !body.targetPlayerId) {
          return NextResponse.json({ error: "Invalid roster target." }, { status: 400 });
        }
        const target = await prisma.player.findUnique({
          where: { id: body.targetPlayerId },
          select: { id: true, allianceId: true },
        });
        if (!target || !canUploadRosterFor(player, target)) {
          return NextResponse.json({
            error: "You cannot update this roster. If it is your own profile, switch to it before uploading.",
          }, { status: 403 });
        }
      }
      playerId = player.id;
      botUserId = player.botUserId;
      supporterName = player.ingameName || supporterName;
      const quota = await getRosterScreenshotQuota(
        { playerId, botUserId, discordId, allianceId: player.allianceId },
        body.requested,
        { prisma },
      );
      // Recheck all unlocks, including current monthly plans, before creating a new session.
      if (quota.allowed) {
        return NextResponse.json({ error: "Your current allowance covers these screenshots. Try uploading again." }, { status: 409 });
      }
      // Pending asynchronous payments do not yet count toward the allowance.
      const pending = await prisma.supportDonation.findFirst({
        where: { discordId, status: "pending" },
        select: { id: true },
      });
      if (pending) {
        return NextResponse.json({ error: "A support payment is still processing. Check your allowance again later." }, { status: 409 });
      }
      const lifetimeMinor = rosterLifetimeCheckoutMinor(quota.personalLifetimeMinor);
      if (lifetimeMinor === null || (mode === "payment" && body.amount !== lifetimeMinor / 100)) {
        return NextResponse.json({ error: "Your support options changed. Refresh your allowance and try again." }, { status: 409 });
      }
    } catch {
      logger.error("Could not verify the screenshot allowance for support checkout");
      return NextResponse.json({ error: "Unable to verify your allowance. Please try again." }, { status: 503 });
    }
  } else if (discordId) {
    try {
      const player = await prisma.player.findFirst({
        where: { discordId, isActive: true },
        select: { id: true, ingameName: true, botUserId: true },
      });

      if (player) {
        playerId = player.id;
        supporterName = player.ingameName || supporterName;
        botUserId = player.botUserId;
      }
    } catch (error) {
      const safeDiscordId = discordId.length > 8
        ? `${discordId.slice(0, 4)}...${discordId.slice(-4)}`
        : "present";

      logger.error(
        { error, discordId: safeDiscordId },
        "Failed to resolve player during support checkout session creation",
      );
    }
  }

  const sharedMetadata = {
    source: roster ? ROSTER_CHECKOUT_SOURCE : "cerebro_support_page",
    playerId: playerId ?? "",
    botUserId: botUserId ?? "",
    discordId: discordId ?? "",
    supporterName: supporterName ?? "",
  };

  const successUrl = `${baseUrl}/support/success?session_id={CHECKOUT_SESSION_ID}${roster ? `&source=${ROSTER_CHECKOUT_SOURCE}` : ""}`;
  const cancelUrl = `${baseUrl}/support/cancel${roster ? `?source=${ROSTER_CHECKOUT_SOURCE}` : ""}`;
  const metadata = rosterUserId ? { ...sharedMetadata, userId: rosterUserId } : sharedMetadata;

  function checkoutResponse(url: string | null) {
    if (!url) {
      return NextResponse.json({ error: "Failed to create checkout session." }, { status: 500 });
    }
    if (rosterUserId) trackRosterCheckout("started", mode, rosterUserId);
    return NextResponse.json({ url });
  }

  try {
    if (mode === "subscription") {
      const tierAmount = parseNumber(body.tierAmount);
      if (tierAmount === null || !(SUBSCRIPTION_TIERS as readonly number[]).includes(tierAmount)) {
        return NextResponse.json(
          { error: `Please select a valid subscription tier: ${SUBSCRIPTION_TIERS.join(", ")} ${currency.toUpperCase()}/month.` },
          { status: 400 },
        );
      }

      const amountMinor = toMinorUnits(tierAmount, currency);

      const checkoutSession = await stripe.checkout.sessions.create({
        mode: "subscription",
        success_url: successUrl,
        cancel_url: cancelUrl,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency,
              unit_amount: amountMinor,
              recurring: { interval: "month" },
              product_data: {
                name: "CereBro Monthly Supporter",
                description: "Monthly support for hosting and active development.",
              },
            },
          },
        ],
        customer_email: supporterEmail ?? undefined,
        client_reference_id: playerId ?? undefined,
        metadata,
        subscription_data: {
          metadata: sharedMetadata,
        },
      });

      return checkoutResponse(checkoutSession.url);
    }

    // One-time payment
    const amount = parseNumber(body.amount);
    if (amount === null || amount <= 0) {
      return NextResponse.json(
        { error: "Please enter a valid donation amount." },
        { status: 400 },
      );
    }

    if (amount < minAmount || amount > maxAmount) {
      return NextResponse.json(
        {
          error: `Donation amount must be between ${minAmount} and ${maxAmount} ${currency.toUpperCase()}.`,
        },
        { status: 400 },
      );
    }

    const amountMinor = toMinorUnits(amount, currency);

    const checkoutSession = await stripe.checkout.sessions.create({
      mode: "payment",
      submit_type: "donate",
      success_url: successUrl,
      cancel_url: cancelUrl,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: amountMinor,
            product_data: {
              name: "Support CereBro",
              description: "Community donation for hosting and active development.",
            },
          },
        },
      ],
      customer_email: supporterEmail ?? undefined,
      client_reference_id: playerId ?? undefined,
      metadata,
    });

    return checkoutResponse(checkoutSession.url);
  } catch (error) {
    logger.error(
      {
        error,
        mode,
        currency,
        baseUrl,
        hasSupporterEmail: !!supporterEmail,
        hasPlayerId: !!playerId,
      },
      "Failed to create Stripe Checkout Session",
    );

    const message =
      error instanceof Error ? error.message : "Unable to start checkout right now. Please try again.";

    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === "development"
            ? message
            : "Unable to start checkout right now. Please try again.",
      },
      { status: 500 },
    );
  }
});

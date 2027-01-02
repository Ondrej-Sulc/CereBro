import type { PrismaClient, Prisma } from "@prisma/client";

export const FREE_SCREENSHOT_MONTHLY_LIMIT = 5;
export const ALLIANCE_UNLOCK_THRESHOLD_MINOR = 2500;
export const ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS = 30;
export const PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR = 1000;
export const ROSTER_SCREENSHOT_SUPPORT_URL = "/support";
export const ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;

export const FREE_LIMIT_EXCEEDED_REASON = "free_limit_exceeded" as const;

export interface RosterScreenshotQuotaActor {
  playerId?: string | null;
  botUserId?: string | null;
  discordId?: string | null;
  allianceId?: string | null;
}

export interface RosterScreenshotQuotaResult {
  allowed: boolean;
  limit: number;
  used: number;
  remaining: number;
  requested: number;
  resetAt: string;
  supportUrl: string;
  reason?: typeof FREE_LIMIT_EXCEEDED_REASON;
  unlimitedReason?: "personal_supporter" | "personal_grace" | "alliance_unlocked";
  graceExpiresAt?: string;
  allianceCurrentMonthMinor: number;
}

export function getCurrentServerLocalMonthBounds(now = new Date()): { start: Date; end: Date } {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start, end };
}

export function getAllianceSupportUnlockWindowStart(now = new Date()): Date {
  return new Date(now.getTime() - ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

function actorWhere(actor: RosterScreenshotQuotaActor) {
  const ors = [
    actor.playerId ? { actorPlayerId: actor.playerId } : null,
    actor.botUserId ? { actorBotUserId: actor.botUserId } : null,
    actor.discordId ? { discordUserId: actor.discordId } : null,
  ].filter((clause): clause is NonNullable<typeof clause> => clause !== null);

  return ors.length > 0 ? { OR: ors } : null;
}

function supportActorWhere(actor: RosterScreenshotQuotaActor) {
  const ors = [
    actor.playerId ? { playerId: actor.playerId } : null,
    actor.botUserId ? { botUserId: actor.botUserId } : null,
    actor.discordId ? { discordId: actor.discordId } : null,
  ].filter((clause): clause is NonNullable<typeof clause> => clause !== null);

  return ors.length > 0 ? { OR: ors } : null;
}

type FundingReceipt = { amountMinor: number; createdAt: Date };

// Match the business report: newest payment first, then the lower amount.
// Generated receipt ids encode delivery order, which cannot break a Stripe tie.
export function preferFundingReceipt(candidate: FundingReceipt, current: FundingReceipt | undefined) {
  return !current || candidate.createdAt > current.createdAt ||
    (candidate.createdAt.getTime() === current.createdAt.getTime() && candidate.amountMinor < current.amountMinor);
}

export async function getAllianceSupportWindowMinor(
  prisma: PrismaClient | Prisma.TransactionClient,
  allianceId: string,
  windowStart: Date,
  windowEnd: Date,
): Promise<number> {
  const donations = await prisma.supportDonation.findMany({
    where: {
      status: "succeeded",
      player: { allianceId },
      OR: [
        { createdAt: { gte: windowStart, lt: windowEnd } },
        {
          stripeSubscriptionId: { not: null },
          stripeSubscriptionStatus: { in: [...ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES] },
        },
      ],
    },
    select: {
      amountMinor: true,
      stripeSubscriptionId: true,
      createdAt: true,
    },
  });

  let supportWindowMinor = 0;
  const latestSubscriptions = new Map<string, FundingReceipt>();

  for (const donation of donations) {
    if (!donation.stripeSubscriptionId) {
      if (donation.createdAt >= windowStart && donation.createdAt < windowEnd) {
        supportWindowMinor += donation.amountMinor;
      }
      continue;
    }

    const existing = latestSubscriptions.get(donation.stripeSubscriptionId);
    if (preferFundingReceipt(donation, existing)) {
      latestSubscriptions.set(donation.stripeSubscriptionId, donation);
    }
  }

  for (const donation of latestSubscriptions.values()) {
    supportWindowMinor += donation.amountMinor;
  }

  return supportWindowMinor;
}

// Coverage ideas still accept current-month and lifetime donations.
export async function getPersonalSupport(
  prisma: PrismaClient | Prisma.TransactionClient,
  actor: Pick<RosterScreenshotQuotaActor, "playerId" | "botUserId" | "discordId">,
  now = new Date(),
) {
  const { start, end } = getCurrentServerLocalMonthBounds(now);
  const supportActorFilter = supportActorWhere(actor);
  const [personalSupportDonation, lifetimePersonalDonations] = await Promise.all([
    supportActorFilter
      ? prisma.supportDonation.findFirst({
          where: {
            status: "succeeded",
            ...supportActorFilter,
            AND: [{
              OR: [
                { createdAt: { gte: start, lt: end } },
                {
                  stripeSubscriptionId: { not: null },
                  stripeSubscriptionStatus: { in: [...ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES] },
                },
              ],
            }],
          },
          select: { id: true },
        })
      : Promise.resolve(null),
    supportActorFilter
      ? prisma.supportDonation.aggregate({
          where: {
            status: "succeeded",
            ...supportActorFilter,
          },
          _sum: { amountMinor: true },
        })
      : Promise.resolve({ _sum: { amountMinor: 0 } }),
  ]);
  const personalLifetimeMinor = lifetimePersonalDonations._sum.amountMinor ?? 0;
  const reason = personalSupportDonation
    ? "personal_supporter" as const
    : personalLifetimeMinor >= PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR
      ? "personal_lifetime_supporter" as const
      : undefined;
  return { reason, personalLifetimeMinor };
}

// A fixed cohort and deadline keep later one-time donations from renewing access.
export const SCREENSHOT_SUPPORT_CUTOFF = new Date("2026-12-26T15:48:00+01:00");
export const SCREENSHOT_GRACE_END = new Date("2027-03-27T00:00:00+01:00");

export type PersonalScreenshotAccess =
  | { kind: "subscription" }
  | { kind: "grace"; expiresAt: string }
  | { kind: "locked" };

export async function getPersonalScreenshotAccess(
  prisma: PrismaClient | Prisma.TransactionClient,
  actor: Pick<RosterScreenshotQuotaActor, "playerId" | "botUserId" | "discordId">,
  now = new Date(),
): Promise<PersonalScreenshotAccess> {
  const identity = supportActorWhere(actor);
  if (!identity) return { kind: "locked" };
  const personal = { ...identity, status: "succeeded" };
  const subscription = await prisma.supportDonation.findFirst({
    where: {
      ...personal,
      stripeSubscriptionId: { not: null },
      stripeSubscriptionStatus: { in: ["active"] },
    },
    select: { id: true },
  });
  if (subscription) return { kind: "subscription" };
  if (now < SCREENSHOT_GRACE_END) {
    const supporter = await prisma.supportDonation.findFirst({
      where: { ...personal, createdAt: { lt: SCREENSHOT_SUPPORT_CUTOFF } },
      select: { id: true },
    });
    if (supporter) return { kind: "grace", expiresAt: SCREENSHOT_GRACE_END.toISOString() };
  }
  return { kind: "locked" };
}

export async function getRosterScreenshotQuota(
  actor: RosterScreenshotQuotaActor,
  requested: number,
  options: { now?: Date; prisma?: PrismaClient | Prisma.TransactionClient; webRoster?: boolean } = {}
): Promise<RosterScreenshotQuotaResult> {
  const prisma = options.prisma ?? (await import("./prismaService.js")).prisma;
  const now = options.now ?? new Date();
  const { start, end } = getCurrentServerLocalMonthBounds(now);
  const allianceSupportWindowStart = getAllianceSupportUnlockWindowStart(now);
  const actorFilter = actorWhere(actor);

  const [usage, retry, personal, allianceCurrentMonthMinor] = await Promise.all([
    actorFilter
      ? prisma.rosterUploadEvent.aggregate({
          where: {
            createdAt: { gte: start, lt: end },
            ...actorFilter,
          },
          _sum: { fileCount: true },
        })
      : Promise.resolve({ _sum: { fileCount: 0 } }),
    // At most one screenshot is credited per uploader per calendar month.
    // Keep gross usage intact for reporting and never grant credits for old
    // events, in-flight reservations, relic scans or a partial import.
    // Relic and Discord scans must still satisfy the original gross limit.
    actorFilter && options.webRoster
      ? prisma.rosterUploadEvent.findFirst({
          where: {
            ...actorFilter,
            createdAt: { gte: start, lt: end },
            source: "web",
            mode: { in: ["stats-view", "grid-view"] },
            status: "failed",
            processedChampionCount: 0,
            fileCount: { gt: 0 },
            metadata: { path: ["retryEligible"], equals: true },
          },
          select: { id: true },
        })
      : Promise.resolve(null),
    getPersonalScreenshotAccess(prisma, actor, now),
    actor.allianceId
      ? getAllianceSupportWindowMinor(prisma, actor.allianceId, allianceSupportWindowStart, now)
      : Promise.resolve(0),
  ]);

  const used = Math.max(0, (usage._sum.fileCount ?? 0) - (retry ? 1 : 0));
  // Don't show an expiry notice when the alliance already covers the uploader.
  const unlimitedReason = personal.kind === "subscription" ? "personal_supporter"
    : allianceCurrentMonthMinor >= ALLIANCE_UNLOCK_THRESHOLD_MINOR ? "alliance_unlocked"
    : personal.kind === "grace" ? "personal_grace" : undefined;
  const remaining = Math.max(FREE_SCREENSHOT_MONTHLY_LIMIT - used, 0);
  const allowed = !!unlimitedReason || used + requested <= FREE_SCREENSHOT_MONTHLY_LIMIT;

  return {
    allowed,
    limit: FREE_SCREENSHOT_MONTHLY_LIMIT,
    used,
    remaining,
    requested,
    resetAt: end.toISOString(),
    supportUrl: ROSTER_SCREENSHOT_SUPPORT_URL,
    reason: allowed ? undefined : FREE_LIMIT_EXCEEDED_REASON,
    unlimitedReason,
    graceExpiresAt: unlimitedReason === "personal_grace" && personal.kind === "grace" ? personal.expiresAt : undefined,
    allianceCurrentMonthMinor,
  };
}

export function formatDiscordQuotaExceededMessage(quota: RosterScreenshotQuotaResult): string {
  return `You have used ${quota.used}/${quota.limit} free screenshots this month. This batch has ${quota.requested} screenshots. Any active monthly subscription unlocks unlimited roster scans for you. Your entire alliance gets unlimited scans when it reaches €${ALLIANCE_UNLOCK_THRESHOLD_MINOR / 100} in eligible support over 30 days.`;
}

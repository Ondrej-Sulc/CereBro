import { describe, expect, it } from "vitest";
import {
  ALLIANCE_UNLOCK_THRESHOLD_MINOR,
  FREE_SCREENSHOT_MONTHLY_LIMIT,
  PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR,
  getRosterScreenshotQuota,
} from "./rosterScreenshotQuotaService.js";

type UploadEvent = {
  fileCount: number;
  createdAt: Date;
  mode?: string;
  source?: string;
  status?: string;
  retryEligible?: boolean;
  processedChampionCount?: number;
  actorPlayerId?: string | null;
  actorBotUserId?: string | null;
  discordUserId?: string | null;
};

type Donation = {
  id: string;
  amountMinor: number;
  status: string;
  createdAt: Date;
  playerId?: string | null;
  botUserId?: string | null;
  discordId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
};

function inRange(date: Date, range: { gte?: Date; lt?: Date }) {
  return (!range.gte || date >= range.gte) && (!range.lt || date < range.lt);
}

type DonationWindow = {
  createdAt?: { gte?: Date; lt?: Date };
  stripeSubscriptionId?: { not: null };
  stripeSubscriptionStatus?: { in: string[] };
};

function matchesDonationWindow(donation: Donation, where: DonationWindow) {
  return (!where.createdAt || inRange(donation.createdAt, where.createdAt)) &&
    (!where.stripeSubscriptionId || donation.stripeSubscriptionId != null) &&
    (!where.stripeSubscriptionStatus || where.stripeSubscriptionStatus.in.includes(donation.stripeSubscriptionStatus ?? ""));
}

function matchesOr<T extends Record<string, unknown>>(row: T, ors: Array<Record<string, unknown>> | undefined) {
  if (!ors || ors.length === 0) return true;
  return ors.some((clause) =>
    Object.entries(clause).every(([key, value]) => row[key] === value)
  );
}

function createPrismaFake({
  uploadEvents = [],
  donations = [],
  playerAlliance = {},
}: {
  uploadEvents?: UploadEvent[];
  donations?: Donation[];
  playerAlliance?: Record<string, string | null>;
}) {
  return {
    rosterUploadEvent: {
      findFirst: async ({ where }: { where: {
        createdAt: { gte: Date; lt: Date }; OR: Array<Record<string, unknown>>;
        source: string; mode: { in: string[] }; status: string; processedChampionCount: number;
        fileCount: { gt: number }; metadata: { path: string[]; equals: boolean };
      } }) => uploadEvents.find(event =>
        inRange(event.createdAt, where.createdAt) && matchesOr(event, where.OR) &&
        event.source === where.source && where.mode.in.includes(event.mode ?? "") &&
        event.status === where.status && event.processedChampionCount === where.processedChampionCount &&
        event.fileCount > where.fileCount.gt && where.metadata.path[0] === "retryEligible" &&
        event.retryEligible === where.metadata.equals
      ) ?? null,
      aggregate: async ({ where }: { where: { createdAt: { gte?: Date; lt?: Date }; OR?: Array<Record<string, unknown>> } }) => ({
        _sum: {
          fileCount: uploadEvents
            .filter((event) => inRange(event.createdAt, where.createdAt))
            .filter((event) => matchesOr(event, where.OR))
            .reduce((sum, event) => sum + event.fileCount, 0),
        },
      }),
    },
    supportDonation: {
      findFirst: async ({ where }: { where: DonationWindow & { status: string; OR?: Array<Record<string, unknown>>; AND?: { OR: DonationWindow[] }[] } }) =>
        donations.find((donation) =>
          donation.status === where.status &&
          matchesDonationWindow(donation, where) &&
          (!where.AND || where.AND.every(condition => condition.OR.some(clause => matchesDonationWindow(donation, clause)))) &&
          matchesOr(donation, where.OR)
        ) ?? null,
      findMany: async ({ where }: { where: { status: string; OR?: Array<Record<string, unknown>>; player?: { allianceId?: string | null } } }) =>
        donations
          .filter((donation) => donation.status === where.status)
          .filter((donation) => !where.player?.allianceId || !!donation.playerId && playerAlliance[donation.playerId] === where.player.allianceId)
          .filter((donation) => {
            if (!where.OR || where.OR.length === 0) return true;
            return where.OR.some((clause) => {
              if ("createdAt" in clause) {
                return inRange(donation.createdAt, clause.createdAt as { gte?: Date; lt?: Date });
              }
              if ("stripeSubscriptionId" in clause || "stripeSubscriptionStatus" in clause) {
                const subscriptionClause = clause as {
                  stripeSubscriptionId?: { not?: null };
                  stripeSubscriptionStatus?: { in?: string[] };
                };
                return (
                  (!!subscriptionClause.stripeSubscriptionId?.not === false || !!donation.stripeSubscriptionId) &&
                  (!subscriptionClause.stripeSubscriptionStatus?.in ||
                    !!donation.stripeSubscriptionStatus &&
                    subscriptionClause.stripeSubscriptionStatus.in.includes(donation.stripeSubscriptionStatus))
                );
              }
              return false;
            });
          })
          .map((donation) => ({
            amountMinor: donation.amountMinor,
            stripeSubscriptionId: donation.stripeSubscriptionId ?? null,
            createdAt: donation.createdAt,
          })),
      aggregate: async ({ where }: { where: { status: string; createdAt?: { gte?: Date; lt?: Date }; OR?: Array<Record<string, unknown>>; player?: { allianceId?: string | null } } }) => ({
        _sum: {
          amountMinor: donations
            .filter((donation) => donation.status === where.status)
            .filter((donation) => !where.createdAt || inRange(donation.createdAt, where.createdAt))
            .filter((donation) => matchesOr(donation, where.OR))
            .filter((donation) => !where.player?.allianceId || !!donation.playerId && playerAlliance[donation.playerId] === where.player.allianceId)
            .reduce((sum, donation) => sum + donation.amountMinor, 0),
        },
      }),
    },
  } as never;
}

const now = new Date(2026, 4, 13, 12);
const currentMonth = new Date(2026, 4, 5, 12);
const previousMonth = new Date(2026, 3, 25, 12);
const actor = { playerId: "player-1", botUserId: "bot-1", discordId: "discord-1", allianceId: "alliance-1" };

describe("roster screenshot quota", () => {
  const failure = {
    actorPlayerId: actor.playerId, discordUserId: actor.discordId, fileCount: 5, createdAt: currentMonth,
    source: "web", mode: "stats-view", status: "failed", processedChampionCount: 0, retryEligible: true,
  };
  it("credits only one free retry per uploader, even when changing profile or failing again", async () => {
    const switched = { ...actor, playerId: "other-profile" };
    const prisma = createPrismaFake({ uploadEvents: [failure] });
    const first = await getRosterScreenshotQuota(switched, 1, { now, prisma, webRoster: true });
    expect(first).toMatchObject({ allowed: true, remaining: 1, used: 4 });
    expect(await getRosterScreenshotQuota(switched, 1, { now, prisma })).toMatchObject({ allowed: false, remaining: 0, used: 5 });
    const second = await getRosterScreenshotQuota(switched, 1, {
      now, webRoster: true, prisma: createPrismaFake({ uploadEvents: [failure, { ...failure, mode: "grid-view", fileCount: 1 }] }),
    });
    expect(second).toMatchObject({ allowed: false, remaining: 0, used: 5 });
  });

  it("does not grant credits from old, unrelated, partial or outstanding events", async () => {
    for (const change of [
      { createdAt: previousMonth }, { actorPlayerId: "other", discordUserId: "other" },
      { mode: "relics" }, { status: "processing" }, { status: "partial" }, { processedChampionCount: 2 },
      { source: "discord" }, { retryEligible: undefined }, { retryEligible: false },
    ]) {
      const current = await getRosterScreenshotQuota(actor, 1, {
        now, webRoster: true, prisma: createPrismaFake({ uploadEvents: [{ ...failure, fileCount: 1, ...change }, { ...failure, retryEligible: false }] }),
      });
      expect(current.used, JSON.stringify(change)).toBe("createdAt" in change || "actorPlayerId" in change ? 5 : 6);
    }
  });
  it("allows a free actor under the monthly limit", async () => {
    const quota = await getRosterScreenshotQuota(actor, 2, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 2, createdAt: currentMonth, actorPlayerId: actor.playerId }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.used).toBe(2);
    expect(quota.remaining).toBe(3);
  });

  it("blocks the whole batch when a free actor would exceed the monthly limit", async () => {
    const quota = await getRosterScreenshotQuota(actor, 2, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 4, createdAt: currentMonth, actorPlayerId: actor.playerId }],
      }),
    });

    expect(quota.allowed).toBe(false);
    expect(quota.reason).toBe("free_limit_exceeded");
    expect(quota.remaining).toBe(1);
  });

  it("allows the exact free monthly limit boundary", async () => {
    const quota = await getRosterScreenshotQuota(actor, 2, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: FREE_SCREENSHOT_MONTHLY_LIMIT - 2, createdAt: currentMonth, actorPlayerId: actor.playerId }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.used + quota.requested).toBe(FREE_SCREENSHOT_MONTHLY_LIMIT);
  });

  it("bypasses the limit for a current-month personal supporter", async () => {
    const quota = await getRosterScreenshotQuota(actor, 5, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        donations: [{ id: "donation-1", amountMinor: 500, status: "succeeded", createdAt: currentMonth, playerId: actor.playerId }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("personal_supporter");
  });

  it("bypasses the limit for at least 10 EUR lifetime personal donations", async () => {
    const quota = await getRosterScreenshotQuota(actor, 5, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        donations: [
          { id: "donation-1", amountMinor: 400, status: "succeeded", createdAt: previousMonth, playerId: actor.playerId },
          { id: "donation-2", amountMinor: PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR - 400, status: "succeeded", createdAt: previousMonth, discordId: actor.discordId },
        ],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("personal_lifetime_supporter");
    expect(quota.personalLifetimeMinor).toBe(PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR);
  });

  it.each(["active", "trialing", "past_due"])("recognizes a personal %s subscription before this month's renewal", async subscriptionStatus => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({
        donations: [{
          id: "subscription-initial-payment", amountMinor: 500, status: "succeeded",
          createdAt: previousMonth, discordId: actor.discordId,
          stripeSubscriptionId: "sub_personal", stripeSubscriptionStatus: subscriptionStatus,
        }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("personal_supporter");
    expect(quota.personalLifetimeMinor).toBe(500);
  });

  it.each(["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"])("does not unlock an old subscription with status %s below the lifetime threshold", async subscriptionStatus => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({ donations: [{
        id: "old-subscription", amountMinor: 500, status: "succeeded", createdAt: previousMonth,
        discordId: actor.discordId, stripeSubscriptionId: "sub_old", stripeSubscriptionStatus: subscriptionStatus,
      }] }),
    });
    expect(quota.allowed).toBe(false);
  });

  it.each(["pending", "failed"])("does not unlock a subscription whose payment is %s", async status => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({ donations: [{
        id: "unpaid-subscription", amountMinor: 500, status, createdAt: previousMonth,
        discordId: actor.discordId, stripeSubscriptionId: "sub_unpaid", stripeSubscriptionStatus: "active",
      }] }),
    });
    expect(quota.allowed).toBe(false);
  });

  it("requires a subscription ID for an active subscription exemption", async () => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({ donations: [{
        id: "one-time-donation", amountMinor: 500, status: "succeeded", createdAt: previousMonth,
        discordId: actor.discordId, stripeSubscriptionId: null, stripeSubscriptionStatus: "active",
      }] }),
    });
    expect(quota.allowed).toBe(false);
  });

  it("does not apply another account's active subscription", async () => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({ donations: [{
        id: "other-donation", amountMinor: 500, status: "succeeded", createdAt: previousMonth,
        discordId: "other-discord", stripeSubscriptionId: "sub_other", stripeSubscriptionStatus: "active",
      }] }),
    });
    expect(quota.allowed).toBe(false);
  });

  it("recognizes support through the uploader's account after switching profiles", async () => {
    const quota = await getRosterScreenshotQuota(actor, 14, {
      now,
      prisma: createPrismaFake({ donations: [{
        id: "previous-profile-donation", amountMinor: 500, status: "succeeded", createdAt: previousMonth,
        playerId: "other-profile", botUserId: actor.botUserId,
        stripeSubscriptionId: "sub_account", stripeSubscriptionStatus: "active",
      }] }),
    });
    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("personal_supporter");
  });

  it("does not bypass the limit for less than 10 EUR lifetime personal donations without current-month support", async () => {
    const quota = await getRosterScreenshotQuota(actor, 1, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        donations: [
          { id: "donation-1", amountMinor: PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR - 1, status: "succeeded", createdAt: previousMonth, playerId: actor.playerId },
        ],
      }),
    });

    expect(quota.allowed).toBe(false);
    expect(quota.personalLifetimeMinor).toBe(PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR - 1);
  });

  it("bypasses the limit when current alliance donations reach the unlock threshold", async () => {
    const quota = await getRosterScreenshotQuota(actor, 5, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        playerAlliance: { donor1: "alliance-1", donor2: "alliance-1" },
        donations: [
          { id: "donation-1", amountMinor: 1000, status: "succeeded", createdAt: currentMonth, playerId: "donor1" },
          { id: "donation-2", amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR - 1000, status: "succeeded", createdAt: currentMonth, playerId: "donor2" },
        ],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("alliance_unlocked");
  });

  it("counts previous-month alliance donations made within the last 30 days", async () => {
    const quota = await getRosterScreenshotQuota(actor, 1, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        playerAlliance: { donor1: "alliance-1" },
        donations: [{ id: "donation-1", amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR, status: "succeeded", createdAt: previousMonth, playerId: "donor1" }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("alliance_unlocked");
    expect(quota.allianceCurrentMonthMinor).toBe(ALLIANCE_UNLOCK_THRESHOLD_MINOR);
  });

  it("does not count alliance donations older than 30 days", async () => {
    const quota = await getRosterScreenshotQuota(actor, 1, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        playerAlliance: { donor1: "alliance-1" },
        donations: [{ id: "donation-1", amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR, status: "succeeded", createdAt: new Date(2026, 2, 25, 12), playerId: "donor1" }],
      }),
    });

    expect(quota.allowed).toBe(false);
    expect(quota.allianceCurrentMonthMinor).toBe(0);
  });

  it("counts an active subscription from a previous month toward the current alliance unlock", async () => {
    const quota = await getRosterScreenshotQuota(actor, 1, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        playerAlliance: { donor1: "alliance-1" },
        donations: [{
          id: "donation-1",
          amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
          status: "succeeded",
          createdAt: previousMonth,
          playerId: "donor1",
          stripeSubscriptionId: "sub_1",
          stripeSubscriptionStatus: "active",
        }],
      }),
    });

    expect(quota.allowed).toBe(true);
    expect(quota.unlimitedReason).toBe("alliance_unlocked");
    expect(quota.allianceCurrentMonthMinor).toBe(ALLIANCE_UNLOCK_THRESHOLD_MINOR);
  });

  it("does not count donations from members of other alliances", async () => {
    const quota = await getRosterScreenshotQuota(actor, 1, {
      now,
      prisma: createPrismaFake({
        uploadEvents: [{ fileCount: 5, createdAt: currentMonth, actorPlayerId: actor.playerId }],
        playerAlliance: { donor1: "alliance-2" },
        donations: [{ id: "donation-1", amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR, status: "succeeded", createdAt: currentMonth, playerId: "donor1" }],
      }),
    });

    expect(quota.allowed).toBe(false);
    expect(quota.allianceCurrentMonthMinor).toBe(0);
  });
});

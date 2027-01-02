import {
  ALLIANCE_UNLOCK_THRESHOLD_MINOR,
  ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS,
  ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES,
  getAllianceSupportUnlockWindowStart,
  preferFundingReceipt,
} from "@cerebro/core/services/rosterScreenshotQuotaService";
import { prisma } from "@/lib/prisma";
import { checkoutPreviewOnly, supportTopUpMinor } from "@/lib/support-pricing";
import { Prisma } from "@prisma/client";

const visibleSucceededDonationWhere = {
  status: "succeeded",
  anonymizedAt: null,
  deletedAt: null,
  consentRevoked: false,
} as const;

export async function isPlayerSupporter(player: {
  id: string;
  botUserId?: string | null;
  discordId?: string | null;
}) {
  const donation = await prisma.supportDonation.findFirst({
    where: {
      ...visibleSucceededDonationWhere,
      OR: [
        { playerId: player.id },
        player.botUserId ? { botUserId: player.botUserId } : null,
        player.discordId ? { discordId: player.discordId } : null,
      ].filter((clause): clause is NonNullable<typeof clause> => clause !== null),
    },
    select: { id: true },
  });

  return !!donation;
}

export type SupportStatusPlayerIdentity = {
  id: string;
  ingameName?: string | null;
  botUserId?: string | null;
  discordId?: string | null;
};

export async function listSupporterPlayerIds(players: SupportStatusPlayerIdentity[]) {
  if (players.length === 0) return new Set<string>();

  const playerIds = players.map((player) => player.id);
  const botUserToPlayerId = new Map(
    players
      .filter((player) => !!player.botUserId)
      .map((player) => [player.botUserId as string, player.id]),
  );
  const discordToPlayerId = new Map(
    players
      .filter((player) => !!player.discordId)
      .map((player) => [player.discordId as string, player.id]),
  );
  const nameToPlayerId = new Map(
    players
      .map((player) => {
        const normalizedName = player.ingameName?.trim().toLowerCase();
        return normalizedName ? [normalizedName, player.id] as const : null;
      })
      .filter((entry): entry is readonly [string, string] => entry !== null),
  );

  const orConditions: Prisma.SupportDonationWhereInput[] = [
    { playerId: { in: playerIds } },
  ];

  if (botUserToPlayerId.size > 0) {
    orConditions.push({ botUserId: { in: Array.from(botUserToPlayerId.keys()) } });
  }
  if (discordToPlayerId.size > 0) {
    orConditions.push({ discordId: { in: Array.from(discordToPlayerId.keys()) } });
  }
  if (nameToPlayerId.size > 0) {
    orConditions.push({
      supporterName: { in: Array.from(nameToPlayerId.keys()), mode: Prisma.QueryMode.insensitive },
    });
  }

  const donations = await prisma.supportDonation.findMany({
    where: {
      ...visibleSucceededDonationWhere,
      OR: orConditions,
    },
    select: {
      playerId: true,
      botUserId: true,
      discordId: true,
      supporterName: true,
    },
  });

  const supporterPlayerIds = new Set<string>();
  for (const donation of donations) {
    if (donation.playerId) supporterPlayerIds.add(donation.playerId);
    if (donation.botUserId) {
      const playerId = botUserToPlayerId.get(donation.botUserId);
      if (playerId) supporterPlayerIds.add(playerId);
    }
    if (donation.discordId) {
      const playerId = discordToPlayerId.get(donation.discordId);
      if (playerId) supporterPlayerIds.add(playerId);
    }
    if (donation.supporterName) {
      const playerId = nameToPlayerId.get(donation.supporterName.trim().toLowerCase());
      if (playerId) supporterPlayerIds.add(playerId);
    }
  }

  return supporterPlayerIds;
}

export type AllianceScreenshotUnlockStatus = {
  currentMonthMinor: number;
  thresholdMinor: number;
  windowDays: number;
  unlocked: boolean;
  projectedLockAt?: string | null;
  oneTimeMinor?: number | null;
  monthlyMinor?: number | null;
  checkoutPreviewOnly?: boolean;
};

export async function getAllianceScreenshotUnlockStatus(
  allianceId: string,
  { now = new Date(), db = prisma }: { now?: Date; db?: Pick<Prisma.TransactionClient, "supportDonation"> } = {},
): Promise<AllianceScreenshotUnlockStatus> {
  const supportWindowStart = getAllianceSupportUnlockWindowStart(now);

  const donations = await db.supportDonation.findMany({
    where: {
      ...visibleSucceededDonationWhere,
      player: { allianceId },
      OR: [
        { createdAt: { gte: supportWindowStart, lt: now } },
        {
          stripeSubscriptionId: { not: null },
          stripeSubscriptionStatus: { in: [...ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES] },
        },
      ],
    },
    select: {
      amountMinor: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      createdAt: true,
    },
  });

  const expiring: typeof donations = [];
  const latestSubscriptions = new Map<string, typeof donations[number]>();

  for (const donation of donations) {
    if (!donation.stripeSubscriptionId) {
      if (donation.createdAt >= supportWindowStart && donation.createdAt < now) {
        expiring.push(donation);
      }
      continue;
    }

    const existing = latestSubscriptions.get(donation.stripeSubscriptionId);
    if (preferFundingReceipt(donation, existing)) {
      latestSubscriptions.set(donation.stripeSubscriptionId, donation);
    }
  }

  // Only the latest paid amount per plan counts. Active plans have no known end.
  let recurringMinor = 0;
  for (const donation of latestSubscriptions.values()) {
    if (ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES.some(status => status === donation.stripeSubscriptionStatus)) {
      recurringMinor += donation.amountMinor;
    } else {
      expiring.push(donation);
    }
  }
  const supportWindowMinor = expiring.reduce((total, donation) => total + donation.amountMinor, recurringMinor);
  const unlocked = supportWindowMinor >= ALLIANCE_UNLOCK_THRESHOLD_MINOR;
  let projectedLockAt = null;
  if (unlocked && recurringMinor < ALLIANCE_UNLOCK_THRESHOLD_MINOR) {
    // Older contributions can expire without locking the alliance if there is a surplus.
    let remaining = supportWindowMinor;
    for (const donation of expiring.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      remaining -= donation.amountMinor;
      if (remaining < ALLIANCE_UNLOCK_THRESHOLD_MINOR) {
        projectedLockAt = new Date(donation.createdAt.getTime() + ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS * 86_400_000).toISOString();
        break;
      }
    }
  }

  return {
    currentMonthMinor: supportWindowMinor,
    thresholdMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
    windowDays: ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS,
    unlocked,
    projectedLockAt,
    checkoutPreviewOnly: checkoutPreviewOnly(),
    oneTimeMinor: supportTopUpMinor(supportWindowMinor, ALLIANCE_UNLOCK_THRESHOLD_MINOR),
    monthlyMinor: unlocked ? null : supportTopUpMinor(0, ALLIANCE_UNLOCK_THRESHOLD_MINOR),
  };
}

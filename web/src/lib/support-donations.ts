import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { requireBotAdmin } from "@/lib/auth-helpers";
import { Prisma, type SupportSubscriptionState } from "@prisma/client";

export const DONATION_RETENTION_WORKER = "DonationRetentionWorker";
export const DONATION_RETENTION_POLICY =
  "Retain financial metadata for audit purposes while anonymizing supporterName/supporterEmail on consent revocation or deletion requests.";

function getRetentionState(isAnonymized: boolean): string {
  return isAnonymized ? "ANONYMIZED" : "ACTIVE";
}

type UpsertDonationInput = {
  amountMinor: number;
  currency: string;
  status: string;
  stripeCheckoutSessionId: string;
  stripePaymentIntentId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  // Use the signed payment event time for plan amounts and rolling funding
  // windows. Late delivery must not make an older receipt the newest one.
  createdAt?: Date;
  supporterName: string | null;
  supporterEmail: string | null;
  playerId: string | null;
  botUserId: string | null;
  discordId: string | null;
};

type SupporterDonationForTotal = {
  amountMinor: number;
  supporterName: string | null;
  supporterEmail?: string | null;
  playerId: string | null;
  botUserId?: string | null;
  discordId: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  createdAt: Date;
  player: {
    ingameName: string | null;
  } | null;
};

function normalizeAlias(value: string | null | undefined) {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : null;
}

function getDonationAliases(donation: SupporterDonationForTotal) {
  const aliases = [
    donation.playerId ? `player:${donation.playerId}` : null,
    donation.botUserId ? `botUser:${donation.botUserId}` : null,
    donation.discordId ? `discord:${donation.discordId}` : null,
    donation.stripeCustomerId ? `stripeCustomer:${donation.stripeCustomerId}` : null,
    donation.stripeSubscriptionId ? `stripeSubscription:${donation.stripeSubscriptionId}` : null,
  ];

  const email = normalizeAlias(donation.supporterEmail);
  if (email) aliases.push(`email:${email}`);

  const playerName = normalizeAlias(donation.player?.ingameName);
  if (playerName) aliases.push(`playerName:${playerName}`);

  const supporterName = normalizeAlias(donation.supporterName);
  if (supporterName) aliases.push(`supporterName:${supporterName}`);

  return aliases.filter((alias): alias is string => !!alias);
}

function getDisplayName(donation: SupporterDonationForTotal) {
  let name = donation.player?.ingameName?.trim();
  if (!name && donation.supporterName) {
    name = donation.supporterName.trim();
    if (!donation.discordId) {
      // Show only first name if no Discord sign-in
      name = name.split(" ")[0];
    }
  }

  return name || null;
}

function rankSupporterTotals(donations: SupporterDonationForTotal[], limit: number) {
  const aliasToGroup = new Map<string, string>();
  const totals = new Map<string, { name: string; totalMinor: number; lastAt: Date }>();

  function mergeGroups(targetGroup: string, sourceGroup: string) {
    if (targetGroup === sourceGroup) return targetGroup;

    const target = totals.get(targetGroup);
    const source = totals.get(sourceGroup);
    if (target && source) {
      target.totalMinor += source.totalMinor;
      if (source.lastAt > target.lastAt) {
        target.name = source.name;
        target.lastAt = source.lastAt;
      }
      totals.delete(sourceGroup);
    }

    for (const [alias, group] of aliasToGroup.entries()) {
      if (group === sourceGroup) {
        aliasToGroup.set(alias, targetGroup);
      }
    }

    return targetGroup;
  }

  for (const donation of donations) {
    const name = getDisplayName(donation);
    if (!name) continue;

    const aliases = getDonationAliases(donation);
    if (aliases.length === 0) continue;

    let group = aliases.map((alias) => aliasToGroup.get(alias)).find((aliasGroup): aliasGroup is string => !!aliasGroup);
    if (!group) {
      group = aliases[0];
    }

    for (const alias of aliases) {
      const existingGroup = aliasToGroup.get(alias);
      if (existingGroup) {
        group = mergeGroups(group, existingGroup);
      }
      aliasToGroup.set(alias, group);
    }

    const existing = totals.get(group);
    if (existing) {
      existing.totalMinor += donation.amountMinor;
      if (donation.createdAt > existing.lastAt) {
        existing.name = name;
        existing.lastAt = donation.createdAt;
      }
    } else {
      totals.set(group, { name, totalMinor: donation.amountMinor, lastAt: donation.createdAt });
    }
  }

  return Array.from(totals.values())
    .sort((a, b) => b.totalMinor - a.totalMinor || b.lastAt.getTime() - a.lastAt.getTime())
    .slice(0, limit)
    .map((item, index) => ({
      rank: index + 1,
      name: item.name,
      totalMinor: item.totalMinor,
    }));
}

const terminalStatuses = ["canceled", "incomplete_expired"];

// Stripe event timestamps have second precision. Prefer fewer entitlements
// on ties, independent of delivery order. Only active grants personal access.
function subscriptionPriority(status: string) {
  switch (status) {
    case "active": return 0;
    case "trialing": return 1;
    case "past_due": return 2;
    case "incomplete": return 3;
    case "paused": return 4;
    case "unpaid": return 5;
    case "incomplete_expired": return 6;
    case "canceled": return 7;
    default: return 3;
  }
}

function shouldApplyStatus(state: SupportSubscriptionState, status: string, eventAt: Date) {
  if (terminalStatuses.includes(state.status)) return false;
  if (terminalStatuses.includes(status) || !state.lastEventAt) return true;
  if (Math.floor(eventAt.getTime() / 1000) === Math.floor(state.lastEventAt.getTime() / 1000)) {
    return subscriptionPriority(status) > subscriptionPriority(state.status);
  }
  return eventAt > state.lastEventAt;
}

async function resolveSubscriptionStatus(
  tx: Prisma.TransactionClient,
  stripeSubscriptionId: string,
  event?: { status: string; createdAt: Date; currentStatus?: string },
) {
  // The unique insert serializes competing first deliveries. Hold the same row
  // lock through receipt insertion or status propagation on every later delivery.
  await tx.supportSubscriptionState.createMany({ data: [{ stripeSubscriptionId }], skipDuplicates: true });
  const [state] = await tx.$queryRaw<SupportSubscriptionState[]>`
    SELECT * FROM "SupportSubscriptionState"
    WHERE "stripeSubscriptionId" = ${stripeSubscriptionId} FOR UPDATE
  `;
  // Transaction-local compatibility marker for the rolling-upgrade triggers.
  // Only workers holding the plan lock can proceed to write its receipts.
  await tx.$executeRaw`SET LOCAL cerebro.ordered_subscription_writer = 'on'`;
  const previous = state.status;
  // Reconcile legacy receipts that disagree with the subscription snapshot.
  const divergent = await tx.supportDonation.findMany({
    where: {
      stripeSubscriptionId,
      OR: [{ stripeSubscriptionStatus: null }, { stripeSubscriptionStatus: { not: previous } }],
    },
    select: { stripeSubscriptionStatus: true },
  });
  for (const { stripeSubscriptionStatus: legacy } of divergent) {
    if (legacy && subscriptionPriority(legacy) > subscriptionPriority(state.status)) {
      state.status = legacy;
    }
  }
  // An undated restriction cannot be safely lifted by a delayed active event.
  // Establish the observation time once, without moving an existing cutoff back.
  const recovered = previous !== state.status || (!state.lastEventAt && !state.snapshotAt && state.status !== "active");
  if (recovered) {
    state.lastEventAt = new Date(Math.max(state.lastEventAt?.getTime() ?? 0, Date.now()));
  }
  // A migrated receipt does not tell us whether this event was in flight at
  // cutover. Resolve a conflict once, outside the lock, then check for races.
  if (event && state.snapshotAt && event.createdAt <= state.snapshotAt && !terminalStatuses.includes(event.status)) {
    if (state.lastEventAt || terminalStatuses.includes(state.status) || event.status === state.status) {
      event = undefined;
    } else if (!event.currentStatus) {
      return null;
    } else {
      event = { status: event.currentStatus, createdAt: state.snapshotAt };
    }
  }
  const accepted = event && shouldApplyStatus(state, event.status, event.createdAt) ? event : undefined;
  const status = accepted?.status ?? state.status;
  if (accepted || recovered) {
    await tx.supportSubscriptionState.update({
      where: { stripeSubscriptionId }, data: { status, lastEventAt: accepted?.createdAt ?? state.lastEventAt },
    });
  }
  if (divergent.length || previous !== status) {
    await tx.supportDonation.updateMany({
      where: { stripeSubscriptionId }, data: { stripeSubscriptionStatus: status },
    });
  }
  return status;
}

export async function updateStoredSubscriptionStatus(
  stripeSubscriptionId: string, status: string, created: number, readCurrentStatus: () => Promise<string>,
) {
  const createdAt = new Date(created * 1000);
  const apply = (currentStatus?: string) => prisma.$transaction(tx =>
    resolveSubscriptionStatus(tx, stripeSubscriptionId, { status, createdAt, currentStatus }),
  );
  if (await apply() !== null) return true;
  const currentStatus = await readCurrentStatus().catch(() => null);
  if (!currentStatus) return false;
  return await apply(currentStatus) !== null;
}

async function invoiceAttribution(tx: Prisma.TransactionClient, input: UpsertDonationInput) {
  if (input.discordId || !input.stripeCustomerId || !input.stripeSubscriptionId) return;
  // Skip receipts that never had identity. A prior role job on an unlinked
  // receipt is evidence of a removed link. Stop there or at a privacy action
  // instead of reaching past it to an older identity. Lock through insertion.
  type Attribution = Pick<UpsertDonationInput, "playerId" | "botUserId" | "discordId" | "supporterName">;
  const [linked] = await tx.$queryRaw<Attribution[]>`
    SELECT "playerId", "botUserId", "discordId", "supporterName"
    FROM (
      SELECT d."playerId", d."botUserId", d."discordId", d."supporterName",
             d."retentionState", d."anonymizedAt", d."deletedAt", d."consentRevoked"
      FROM "SupportDonation" d
      WHERE d."stripeCustomerId" = ${input.stripeCustomerId}
        AND d."stripeSubscriptionId" = ${input.stripeSubscriptionId}
        AND d.status = 'succeeded'
        AND (d."playerId" IS NOT NULL OR d."botUserId" IS NOT NULL OR d."discordId" IS NOT NULL
          OR d."retentionState" <> 'ACTIVE' OR d."anonymizedAt" IS NOT NULL
          OR d."deletedAt" IS NOT NULL OR d."consentRevoked"
          OR EXISTS (
            SELECT 1 FROM "BotJob" j WHERE j.type = 'ASSIGN_SUPPORTER_ROLE'
              AND j."referenceId" IN (d.id, 'manual-support-link:' || d.id)
          ))
      ORDER BY d."createdAt" DESC, d.id DESC
      LIMIT 1 FOR SHARE OF d
    ) candidate
    WHERE "retentionState" = 'ACTIVE' AND "anonymizedAt" IS NULL AND "deletedAt" IS NULL
      AND NOT "consentRevoked" AND ("playerId" IS NOT NULL OR "botUserId" IS NOT NULL OR "discordId" IS NOT NULL)
  `;
  if (!linked || (input.playerId && input.playerId !== linked.playerId) ||
      (input.botUserId && input.botUserId !== linked.botUserId)) return;
  return { ...linked, supporterName: input.supporterName ?? linked.supporterName };
}

export async function upsertSupportDonation({ source, ...input }: UpsertDonationInput & { source?: "invoice" }) {
  const { donation, firstSupporterPaymentEvent } = await prisma.$transaction(async (tx) => {
    const stripeSubscriptionStatus = input.stripeSubscriptionId
      ? await resolveSubscriptionStatus(tx, input.stripeSubscriptionId)
      : null;
    const attribution = source === "invoice" ? await invoiceAttribution(tx, input) : undefined;
    // Stripe can retry a checkout concurrently and deliver an earlier unpaid event
    // after settlement. Only advance payment status, never reapply customer details,
    // manual account links or a subscription status from an old checkout.
    const inserted = await tx.supportDonation.createMany({
      data: [{ ...input, ...attribution, stripeSubscriptionStatus, retentionState: getRetentionState(false) }],
      skipDuplicates: true,
    });
    let newlySettled = inserted.count === 1 && input.status === "succeeded";
    if (inserted.count === 0 && (input.status === "succeeded" || input.status === "failed")) {
      const updated = await tx.supportDonation.updateMany({
        where: {
          stripeCheckoutSessionId: input.stripeCheckoutSessionId,
          status: input.status === "succeeded" ? { in: ["pending", "failed"] } : "pending",
        },
        data: {
          status: input.status,
          createdAt: input.status === "succeeded" ? input.createdAt : undefined,
          stripePaymentIntentId: input.stripePaymentIntentId ?? undefined,
          stripeCustomerId: input.stripeCustomerId ?? undefined,
        },
      });
      newlySettled = updated.count === 1 && input.status === "succeeded";
    }

    const persisted = await tx.supportDonation.findUnique({
      where: { stripeCheckoutSessionId: input.stripeCheckoutSessionId },
    });

    if (!persisted) {
      throw new Error("Support donation upsert failed: record not found after transaction.");
    }

    const targetDiscordId = persisted.discordId;

    let firstSupporterPaymentEvent = false;
    if (newlySettled && targetDiscordId) {
      // The unique role job also identifies the first successful delivery for this donation.
      // ON CONFLICT DO NOTHING keeps concurrent webhook retries from aborting the transaction.
      const { count } = await tx.botJob.createMany({
        data: [{
          type: "ASSIGN_SUPPORTER_ROLE",
          referenceId: persisted.id,
          payload: { discordId: targetDiscordId, donationId: persisted.id },
        }],
        skipDuplicates: true,
      });
      firstSupporterPaymentEvent = count === 1;
    }

    return { donation: persisted, firstSupporterPaymentEvent };
  });

  logger.info(
    {
      donationId: donation.id,
      stripeCheckoutSessionId: donation.stripeCheckoutSessionId,
      status: donation.status,
      retentionState: donation.retentionState,
    },
    "Persisted support donation webhook event",
  );

  return { ...donation, firstSupporterPaymentEvent };
}

export async function anonymizeSupportDonationById(
  donationId: string,
  reason: "right_to_deletion" | "consent_revoked" = "right_to_deletion",
) {
  try {
    const donation = await prisma.supportDonation.update({
      where: { id: donationId },
      data: {
        supporterName: null,
        supporterEmail: null,
        // Only set to true if revoked; using undefined skips updating this field in the DB
        consentRevoked: reason === "consent_revoked" ? true : undefined,
        anonymizedAt: new Date(),
        retentionState: "ANONYMIZED",
      },
    });

    logger.info(
      {
        donationId,
        reason,
        worker: DONATION_RETENTION_WORKER,
        retentionState: donation.retentionState,
      },
      "Anonymized support donation PII",
    );

    return donation;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      logger.warn(
        { donationId, reason, worker: DONATION_RETENTION_WORKER },
        "Support donation not found during anonymization; treating as no-op",
      );
      return null;
    }

    throw error;
  }
}

export async function listTopSupporters(limit = 3) {
  const donations = await prisma.supportDonation.findMany({
    where: {
      status: "succeeded",
      anonymizedAt: null,
      deletedAt: null,
      consentRevoked: false,
    },
    select: {
      amountMinor: true,
      supporterName: true,
      supporterEmail: true,
      playerId: true,
      botUserId: true,
      discordId: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
      createdAt: true,
      player: {
        select: { ingameName: true },
      },
    },
  });

  return rankSupporterTotals(donations, limit);
}

export async function listPublicSupporters() {
  const donations = await prisma.supportDonation.findMany({
    where: {
      status: "succeeded",
      anonymizedAt: null,
      deletedAt: null,
      consentRevoked: false,
    },
    select: {
      id: true,
      supporterName: true,
      discordId: true,
      createdAt: true,
      player: {
        select: {
          ingameName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const supporterMap = new Map<string, { id: string; name: string; lastDonationAt: Date }>();
  for (const donation of donations) {
    let name = donation.player?.ingameName?.trim();
    if (!name && donation.supporterName) {
      name = donation.supporterName.trim();
      if (!donation.discordId) {
        // Show only first name if no Discord sign-in
        name = name.split(" ")[0];
      }
    }

    if (!name) {
      continue;
    }

    // Deduplicate by original full name/ingameName to prevent multiple entries for same person
    const key = donation.player?.ingameName?.trim() || donation.supporterName?.trim() || name;

    if (!supporterMap.has(key)) {
      supporterMap.set(key, {
        id: donation.id,
        name,
        lastDonationAt: donation.createdAt,
      });
    }
  }

  const supporters = Array.from(supporterMap.values())
    .sort((a, b) => b.lastDonationAt.getTime() - a.lastDonationAt.getTime())
    .slice(0, 12)
    .map((item) => ({ id: item.id, name: item.name }));

  logger.info({ count: supporters.length }, "Read public supporter list");

  return supporters;
}

export async function listSupportDonationsWithPiiForAdmin() {
  const actor = await requireBotAdmin("MANAGE_SYSTEM");
  logger.info({ actorId: actor.id }, "Read support donations with PII");

  return prisma.supportDonation.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      amountMinor: true,
      currency: true,
      status: true,
      supporterName: true,
      supporterEmail: true,
      retentionState: true,
      anonymizedAt: true,
      deletedAt: true,
      consentRevoked: true,
      createdAt: true,
    },
  });
}

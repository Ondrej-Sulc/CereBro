import SupportPageClient from "./SupportPageClient";
import { auth } from "@/auth";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getAllianceScreenshotUnlockStatus } from "@/lib/support-status";
import { prisma } from "@/lib/prisma";
import { getMonthlyTargetMinor, getCurrentMonthCoveredMinor } from "@/lib/support-config";
import { listTopSupporters } from "@/lib/support-donations";
import {
  ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS,
  ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES,
  ALLIANCE_UNLOCK_THRESHOLD_MINOR,
  FREE_SCREENSHOT_MONTHLY_LIMIT,
  PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR,
  SCREENSHOT_SUPPORT_CUTOFF,
  SCREENSHOT_GRACE_END,
} from "@cerebro/core/services/rosterScreenshotQuotaService";

async function getAllianceProgress() {
  const player = await getUserPlayerWithAlliance();
  if (!player?.alliance || !player.allianceId) return null;
  const { currentMonthMinor, thresholdMinor } = await getAllianceScreenshotUnlockStatus(player.allianceId);
  return {
    id: player.allianceId,
    name: player.alliance.name,
    fundedMinor: Math.min(currentMonthMinor, thresholdMinor),
  };
}

export default async function SupportPage() {
  const session = await auth();
  const discordId = session?.user?.discordId ?? null;

  const [stripeCustomerDonations, targetMinor, coveredMinor, topSupporters, alliance] = await Promise.all([
    discordId
      ? prisma.supportDonation.findMany({
          where: { discordId, stripeCustomerId: { not: null } },
          select: {
            status: true,
            stripeCustomerId: true,
            stripeSubscriptionId: true,
            stripeSubscriptionStatus: true,
            amountMinor: true,
            supporterName: true,
            player: { select: { ingameName: true } },
          },
          orderBy: { createdAt: "desc" },
        })
      : null,
    getMonthlyTargetMinor(),
    getCurrentMonthCoveredMinor(),
    listTopSupporters(3),
    session?.user?.id ? getAllianceProgress() : null,
  ]);

  const stripeCustomerDonation = stripeCustomerDonations?.[0] ?? null;
  // Keep billing controls for unresolved payments, but only label a paid plan active.
  const plans = stripeCustomerDonations?.filter(donation =>
    donation.stripeSubscriptionId &&
    ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES.some(status => status === donation.stripeSubscriptionStatus),
  );
  const activeSubscriptionDonation = plans?.find(donation =>
    donation.status === "succeeded" && donation.stripeSubscriptionStatus === "active",
  ) ?? plans?.[0];
  const planStatus = activeSubscriptionDonation?.stripeSubscriptionStatus === "active" &&
    activeSubscriptionDonation.status !== "succeeded"
    ? "unconfirmed" : activeSubscriptionDonation?.stripeSubscriptionStatus;

  const currentUserName =
    activeSubscriptionDonation?.player?.ingameName ??
    activeSubscriptionDonation?.supporterName ??
    stripeCustomerDonation?.player?.ingameName ??
    stripeCustomerDonation?.supporterName ??
    null;
  const subscriptionTierMinor = activeSubscriptionDonation
    ? activeSubscriptionDonation.amountMinor
    : null;
  const supporterRank =
    currentUserName
      ? (topSupporters.find((s) => s.name === currentUserName)?.rank ?? null)
      : null;

  const now = new Date();
  const gracePeriod = now >= SCREENSHOT_SUPPORT_CUTOFF && now < SCREENSHOT_GRACE_END
    ? {
        cutoff: SCREENSHOT_SUPPORT_CUTOFF.toLocaleString("en-GB", {
          timeZone: "Europe/Prague", dateStyle: "medium", timeStyle: "short",
        }),
        through: new Date(SCREENSHOT_GRACE_END.getTime() - 1).toLocaleDateString("en-GB", {
          timeZone: "Europe/Prague", dateStyle: "medium",
        }),
      }
    : null;

  return (
    <SupportPageClient
      isLoggedIn={!!session?.user}
      stripeCustomerId={activeSubscriptionDonation?.stripeCustomerId ?? stripeCustomerDonation?.stripeCustomerId ?? null}
      coveredMinor={coveredMinor}
      targetMinor={targetMinor}
      topSupporters={topSupporters}
      subscriptionTierMinor={subscriptionTierMinor}
      supporterRank={supporterRank}
      currentUserName={currentUserName}
      subscriptionStatus={planStatus ?? null}
      freeScreenshotLimit={FREE_SCREENSHOT_MONTHLY_LIMIT}
      coverageLifetimeMinor={PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR}
      gracePeriod={gracePeriod}
      allianceScreenshotUnlock={{
        alliance,
        thresholdMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
        windowDays: ALLIANCE_SUPPORT_UNLOCK_WINDOW_DAYS,
      }}
    />
  );
}

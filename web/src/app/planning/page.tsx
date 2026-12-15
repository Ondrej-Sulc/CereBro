import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import WarPlanningDashboard from "@/components/war-planning/war-planning-dashboard";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import logger from "@/lib/logger";

export const metadata: Metadata = {
  title: "War Planning - CereBro",
  description:
    "Create and manage alliance war plans, review past wars, and launch new war setups.",
};

export default async function WarPlanningPage() {
  const player = await getUserPlayerWithAlliance();
  
  if (!player) {
    redirect("/api/auth/discord-login?redirectTo=/planning");
  }

  if (!player.isBotAdmin && !player.allianceId) {
    return (
        <div className="container mx-auto py-20 text-center space-y-4">
            <h1 className="text-2xl font-bold text-white">Access Denied</h1>
            <p className="text-slate-400">You must be in an Alliance to access War Planning.</p>
        </div>
    );
  }

  logger.info({ userId: player.id, allianceId: player.allianceId }, "User accessing War Planning page");

  // Fetch past wars for the alliance
  const wars = player.allianceId ? await prisma.war.findMany({
    where: {
      allianceId: player.allianceId,
    },
    include: {
      fights: {
        select: { death: true }
      }
    },
    orderBy: {
      createdAt: "desc",
    },
  }) : [];

  // Pre-fill logic (example: based on last war)
  const lastWar = wars.length > 0 ? wars[0] : null;
  const defaultSeason = lastWar ? lastWar.season : 1;
  const defaultWarNumber = lastWar && lastWar.warNumber !== null ? lastWar.warNumber + 1 : 1;
  const defaultTier = lastWar ? lastWar.warTier : 1;

  const canPlan = canPlanAllianceWar(player, player.isBotAdmin);

  const bgColors = {
      1: player.alliance?.battlegroup1Color || "#ef4444",
      2: player.alliance?.battlegroup2Color || "#22c55e",
      3: player.alliance?.battlegroup3Color || "#3b82f6",
  };

  return (
    <div className="min-h-[calc(100dvh-var(--site-header-height))] py-4 sm:py-8">
      <WarPlanningDashboard 
        wars={wars}
        defaultSeason={defaultSeason}
        defaultWarNumber={defaultWarNumber}
        defaultTier={defaultTier}
        userTimezone={player.timezone}
        isBotAdmin={player.isBotAdmin}
        isOfficer={canPlan}
        bgColors={bgColors}
      />
    </div>
  );
}

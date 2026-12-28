import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import WarPlanner from "./war-planner";
import { encodePlannerRosters } from "@/lib/planner-rosters";
import { updateWarFight, updateWarStatus } from "../actions";
import { getFromCache } from "@/lib/cache";
import { getWarPlannerChampions } from "@/lib/data/champions";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import { SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { DEFAULT_PALETTE_STYLE, PlayerPaletteStyle } from "@/lib/player-colors";
import logger from "@/lib/logger";
import { cache } from "react";
import { getAvailableSeasons } from "@/lib/war-seasons";
import { getWarDefenseImportAccess } from "@/lib/war-defense-import-access";

interface WarDetailsPageProps {
  params: Promise<{ warId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

const getWar = cache(async (warId: string) => {
  return prisma.war.findUnique({
    where: { id: warId },
    include: { alliance: true },
  });
});

export async function generateMetadata({ params }: WarDetailsPageProps): Promise<Metadata> {
  const { warId } = await params;
  
  const player = await getUserPlayerWithAlliance();
  let isAuthorized = false;

  const war = await getWar(warId);

  if (player && war) {
    const isBotAdmin = player.isBotAdmin;
    const isMember = player.allianceId === war.allianceId;
    isAuthorized = isBotAdmin || isMember;
  }

  if (!war || !isAuthorized) {
    return {
      title: "War Plan Details - CereBro",
      description:
        "Review assignments, bans, defenders, and fight tracking for this alliance war plan.",
    };
  }

  const warLabel = war.warNumber ? `War ${war.warNumber}` : "Off-Season";
  const versusLabel = war.enemyAlliance ? ` vs ${war.enemyAlliance}` : "";

  return {
    title: `AW S${war.season} ${warLabel}${versusLabel} - CereBro`,
    description: `Review assignments, bans, defenders, and fight tracking for ${war.alliance.name}${war.enemyAlliance ? ` against ${war.enemyAlliance}` : ""}.`,
  };
}

export default async function WarDetailsPage({ params, searchParams }: WarDetailsPageProps) {
  const { warId } = await params;
  const query = await searchParams;
  const player = await getUserPlayerWithAlliance();
  
  if (!player) {
    redirect(`/api/auth/discord-login?redirectTo=/planning/${warId}`);
  }

  // 1. Fetch the War
  const war = await getWar(warId);

  if (!war) {
    return <p>War not found.</p>;
  }

  // 2. Permission Check
  const isBotAdmin = player.isBotAdmin;
  const isMember = player.allianceId === war.allianceId;

  if (!isBotAdmin && !isMember) {
    return <p>You do not have permission to view this war plan.</p>;
  }

  logger.info({ userId: player.id, allianceId: player.allianceId }, "User accessing War Planning [warId] page");

  const canPlan = canPlanAllianceWar(player, player.isBotAdmin);

  const [champions, historySeasons, defenderImportAccess] = await Promise.all([
    getWarPlannerChampions(),
    getAvailableSeasons(war.allianceId),
    canPlan && war.mapType === "STANDARD"
      ? getWarDefenseImportAccess(war.allianceId, warId).catch(error => {
          logger.error({ error, warId }, "Could not load defender import access");
          return null;
        })
      : null,
  ]);

  // Fetch Season Bans
  const seasonBans = await getFromCache(`season-bans-${war.season}-${war.warTier}`, 300, async () => {
    const bans = await prisma.seasonBan.findMany({
      where: {
        season: war.season,
        OR: [
          { minTier: null, maxTier: null },
          { minTier: { lte: war.warTier }, maxTier: { gte: war.warTier } }
        ]
      },
      include: {
          champion: {
              select: { id: true, name: true, images: true }
          }
      }
    });
    return bans as unknown as SeasonBanWithChampion[];
  });

  // Fetch War Bans
  const warBans = await getFromCache(`war-bans-${warId}`, 60, async () => {
    const bans = await prisma.warBan.findMany({
      where: { warId: warId },
      include: {
          champion: {
              select: { id: true, name: true, images: true }
          }
      }
    });
    return bans as unknown as WarBanWithChampion[];
  });

  const allianceMembers = await getFromCache(`alliance-members-${war.allianceId}`, 300, async () => {
    return await prisma.player.findMany({
      where: { allianceId: war.allianceId },
      orderBy: { ingameName: 'asc' },
      include: {
        attackPreferences: { select: { championId: true } },
        roster: {
          select: {
            id: true,
            championId: true,
            stars: true,
            rank: true,
            isAscended: true,
            ascensionLevel: true,
            isAwakened: true,
            sigLevel: true,
            reservedForAttack: true,
          }
        }
      }
    });
  });

  const bgColors = {
      1: war.alliance.battlegroup1Color || "#ef4444",
      2: war.alliance.battlegroup2Color || "#22c55e",
      3: war.alliance.battlegroup3Color || "#3b82f6",
  };

  const activeDefensePlan = await prisma.alliance.findUnique({
    where: { id: war.allianceId },
    select: {
      activeDefensePlan: {
        include: {
          placements: {
             select: {
                 defenderId: true,
                 playerId: true,
                 starLevel: true
             }
          }
        }
      }
    }
  });

  return (
    <WarPlanner
      war={war}
      warId={warId}
      updateWarFight={updateWarFight}
      updateWarStatus={updateWarStatus}
      champions={champions}
      players={encodePlannerRosters(allianceMembers.map(({ attackPreferences, ...member }) => ({
        ...member,
        attackPreferences: canPlan || member.id === player.id ? attackPreferences : undefined,
      })))}
      seasonBans={seasonBans}
      warBans={warBans}
      defenderImportAccess={defenderImportAccess?.mode === "locked" && !isMember ? null : defenderImportAccess}
      canShareTrialFunding={isMember && player.isOfficer}
      isOfficer={canPlan}
      canConfigureDiscord={player.isOfficer || isBotAdmin}
      bgColors={bgColors}
      activeDefensePlan={activeDefensePlan?.activeDefensePlan}
      userBattlegroup={player.battlegroup}
      initialBattlegroup={typeof query?.bg === 'string' ? Number(query.bg) : undefined}
      initialNodeNumber={typeof query?.node === 'string' ? Number(query.node) : undefined}
      latestHistorySeason={Math.max(historySeasons[0] ?? 0, war.season) || null}
      paletteStyle={(war.alliance.playerColorPalette as PlayerPaletteStyle) ?? DEFAULT_PALETTE_STYLE}
    />
  );
}

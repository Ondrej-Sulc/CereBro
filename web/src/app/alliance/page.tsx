import { canManageAllianceMembers } from "@/lib/alliance-permissions";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { AllianceManagementClient } from "./client-page";
import { Metadata } from "next";
import logger from "@/lib/logger";
import { getAllianceScreenshotUnlockStatus, listSupporterPlayerIds } from "@/lib/support-status";

export const metadata: Metadata = {
  title: "Alliance Overview - CereBro",
  description: "View your alliance members, battlegroups, and roster coverage.",
};

export default async function AlliancePage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
    const player = await getUserPlayerWithAlliance();
    
    // Redirect if not logged in or not in an alliance
    if (!player || !player.allianceId) {
        redirect("/");
    }

    logger.info({ userId: player.id, allianceId: player.allianceId }, "User accessing Alliance Management page");

    const manage = canManageAllianceMembers(player, player.isBotAdmin);
    const [members, alliance, screenshotUnlock, membershipRequests] = await Promise.all([
        prisma.player.findMany({
            where: { allianceId: player.allianceId },
            orderBy: { ingameName: 'asc' },
            select: {
                id: true, ingameName: true, avatar: true, allianceId: true,
                battlegroup: true, championPrestige: true, isOfficer: true, isPlanner: true,
                discordId: true, botUserId: true,
                _count: {
                    select: { roster: true }
                },
                roster: {
                    select: { updatedAt: true },
                    orderBy: { updatedAt: "desc" },
                    take: 1,
                },
            }
        }),
        prisma.alliance.findUnique({
            where: { id: player.allianceId },
            select: {
                id: true,
                name: true,
                tag: true,
                description: true,
                inviteOnly: true,
                guildId: true,
                battlegroup1Color: true,
                battlegroup2Color: true,
                battlegroup3Color: true,
                playerColorPalette: true,
                linkCode: manage,
                linkCodeExpires: manage,
                removeMissingMembers: manage,
                syncRolesFromDiscord: manage,
            }
        }),
        getAllianceScreenshotUnlockStatus(player.allianceId),
        manage ? prisma.allianceMembershipRequest.findMany({
            where: { allianceId: player.allianceId, type: "REQUEST", status: "PENDING" },
            select: {
                id: true, createdAt: true, type: true, status: true,
                player: { select: { ingameName: true, avatar: true } },
            },
        }) : [],
    ]);

    if (!alliance) return null;

    const { view } = await searchParams;
    const supporterPlayerIds = await listSupporterPlayerIds(members);
    const membersWithSupportStatus = members.map(({ roster, botUserId: _bot, discordId: _discord, ...member }) => ({
        ...member,
        rosterLastUpdatedAt: manage ? roster[0]?.updatedAt ?? null : null,
        isSupporter: supporterPlayerIds.has(member.id),
    }));

    return (
        <AllianceManagementClient 
            members={membersWithSupportStatus}
            initialView={view === "masteries" || view === "list" ? view : "board"}
            currentUser={{ id: player.id, allianceId: player.allianceId, isOfficer: player.isOfficer, isBotAdmin: player.isBotAdmin }}
            alliance={{
                ...alliance,
                discordLinked: !!alliance.guildId,
                guildId: manage ? alliance.guildId : null,
                linkCode: manage ? alliance.linkCode : null,
                linkCodeExpires: manage ? alliance.linkCodeExpires : null,
                removeMissingMembers: manage && alliance.removeMissingMembers,
                syncRolesFromDiscord: manage && alliance.syncRolesFromDiscord,
                membershipRequests,
                screenshotUnlock,
            }}
        />
    );
}

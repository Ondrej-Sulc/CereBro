import type { Metadata } from "next";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { AllianceOnboardingClient } from "./client-page";

export const metadata: Metadata = {
  title: "Alliance Onboarding - CereBro",
  description:
    "Join an existing alliance or create a new one to start planning with CereBro.",
};

export default async function AllianceOnboardingPage() {
    const player = await getUserPlayerWithAlliance();
    
    if (!player) {
        redirect("/api/auth/discord-login?redirectTo=/alliance/onboarding");
    }

    if (player.allianceId) {
        redirect("/alliance");
    }

    // Fetch pending invitations for the player
    const invitations = await prisma.allianceMembershipRequest.findMany({
        where: {
            playerId: player.id,
            type: 'INVITE',
            status: 'PENDING'
        },
        select: {
            id: true,
            alliance: { select: { id: true, name: true } },
            inviter: { select: { ingameName: true } }
        }
    });

    // Fetch existing requests from the player
    const sentRequests = await prisma.allianceMembershipRequest.findMany({
        where: {
            playerId: player.id,
            type: 'REQUEST',
            status: 'PENDING'
        },
        select: {
            id: true,
            alliance: { select: { id: true, name: true } }
        }
    });

    return (
        <AllianceOnboardingClient 
            invitations={invitations}
            sentRequests={sentRequests}
        />
    );
}

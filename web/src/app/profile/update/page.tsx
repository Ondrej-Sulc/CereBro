import type { Metadata } from "next";
import { RosterUpdateClient } from "./roster-update-client";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { ArrowLeft, Wrench } from "lucide-react";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getRosterScreenshotQuota } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { rosterQuotaSummary } from "@/lib/roster-quota-summary";
import { listDiagnostics } from "@/lib/roster-diagnostic-storage";
import { SharedRosterDiagnostics } from "@/components/roster-diagnostics";

export const metadata: Metadata = {
  title: "Update Roster - CereBro",
  description:
    "Upload roster screenshots to automatically refresh your profile and champion data.",
};

export default async function RosterUpdatePage() {
    const session = await auth();
    if (!session?.user?.id) {
      redirect("/api/auth/discord-login?redirectTo=/profile/update");
    }

    const currentUser = await getUserPlayerWithAlliance();
    if (!currentUser) {
        redirect("/api/auth/discord-login?redirectTo=/profile/update");
    }

    const { isBotAdmin, allianceId } = currentUser;
    const select = { id: true, ingameName: true };
    const [allProfiles, allianceMembers, quota, copies] = await Promise.all([
        prisma.player.findMany({ where: { discordId: currentUser.discordId }, select }),
        (currentUser.isOfficer || isBotAdmin) && allianceId
            ? prisma.player.findMany({ where: { allianceId }, select, orderBy: { ingameName: "asc" } })
            : [],
        getRosterScreenshotQuota(
            {
                playerId: currentUser.id,
                botUserId: currentUser.botUserId,
                discordId: currentUser.discordId,
                allianceId,
            },
            0,
            { prisma, webRoster: true }
        ),
        listDiagnostics(currentUser.id),
    ]);

    return (
        <div className="mx-auto max-w-3xl space-y-5 px-4 pb-12 pt-3 sm:px-8 sm:pt-7">
            <div>
                <div className="mb-1 flex items-center justify-between text-sm font-medium text-slate-400">
                    <Link href="/profile" className="inline-flex min-h-11 items-center gap-1.5 hover:text-white">
                        <ArrowLeft size={16} aria-hidden /> Profile
                    </Link>
                    {isBotAdmin && (
                        <Link href="/admin/debug-roster" className="inline-flex min-h-11 items-center gap-1.5 hover:text-white">
                            <Wrench size={14} aria-hidden /> Debug roster
                        </Link>
                    )}
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Update roster</h1>
                <p className="mt-1 text-sm leading-5 text-slate-400">Import champions from your in-game screenshots.</p>
            </div>
            <RosterUpdateClient
                currentUser={{ id: currentUser.id, ingameName: currentUser.ingameName }}
                allProfiles={allProfiles}
                allianceMembers={allianceMembers}
                quota={rosterQuotaSummary(quota)}
            />
            <SharedRosterDiagnostics copies={copies} />
        </div>
    );
}

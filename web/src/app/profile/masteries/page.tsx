import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { listMasteryPresets } from "@/lib/masteries/storage";
import { getPersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { prisma } from "@/lib/prisma";
import { MasteryWorkspace } from "./mastery-workspace";

export const metadata: Metadata = {
  title: "My Masteries | CereBro",
  robots: { index: false, follow: false },
};

export default async function MasteriesPage() {
  const player = await getUserPlayerWithAlliance();
  if (!player) redirect("/api/auth/discord-login?redirectTo=/profile/masteries");
  const [presets, access] = await Promise.all([
    listMasteryPresets(player.id),
    getPersonalScreenshotAccess(prisma, { playerId: player.id, botUserId: player.botUserId, discordId: player.discordId }),
  ]);
  return (
    <div className="mx-auto max-w-[1080px] px-3 pb-6 sm:px-6 lg:px-8">
      <Link href="/profile" className="inline-flex min-h-12 items-center gap-2 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={16} aria-hidden="true" /> My profile
      </Link>
      <MasteryWorkspace key={player.id} playerId={player.id} playerName={player.ingameName}
        initialPresets={presets} access={access} />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Eye } from "lucide-react";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { toMasteryPreset } from "@/lib/masteries/storage";
import { prisma } from "@/lib/prisma";
import { MemberMasteries } from "./member-masteries";

export const metadata: Metadata = {
  title: "Alliance member masteries | CereBro",
  robots: { index: false, follow: false },
};

export default async function MemberMasteriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer) notFound();
  if (viewer.id === id) redirect("/profile/masteries");
  if (!viewer.allianceId) notFound();

  // Check both memberships in the query that reads the saved setups.
  const member = await prisma.player.findFirst({
    where: {
      id,
      allianceId: viewer.allianceId,
      alliance: { members: { some: { id: viewer.id } } },
    },
    select: {
      ingameName: true,
      masteryPresets: { orderBy: { slot: "asc" } },
    },
  });
  if (!member) notFound();

  const setups = member.masteryPresets.map(row => {
    const { slot, name, isDefense, ranks, updatedAt } = toMasteryPreset(row);
    return { slot, name, isDefense, ranks, updatedAt };
  });
  return (
    <div className="mx-auto max-w-[1080px] px-3 pb-6 sm:px-6 lg:px-8">
      <Link href="/alliance?view=masteries#alliance-battlegroups" className="inline-flex min-h-12 items-center gap-2 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={16} aria-hidden="true" /> Alliance masteries
      </Link>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h1 className="break-words text-2xl font-bold tracking-tight text-slate-100 [overflow-wrap:anywhere] sm:text-3xl">
          <Link href={`/player/${id}`} className="hover:text-sky-200">{member.ingameName}</Link>’s masteries
        </h1>
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-400"><Eye size={16} aria-hidden="true" /> View only</span>
      </header>
      {setups.length ? <MemberMasteries key={id} setups={setups} /> :
        <p className="border-t border-slate-800 py-6 text-slate-400">This member hasn’t saved a mastery setup yet.</p>}
    </div>
  );
}

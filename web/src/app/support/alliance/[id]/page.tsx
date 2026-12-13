import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Shield } from "lucide-react";
import { auth } from "@/auth";
import { AllianceFunding } from "@/components/alliance/alliance-funding";
import { allianceSupportPath } from "@/lib/alliance-support-path";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getAllianceScreenshotUnlockStatus } from "@/lib/support-status";

export const metadata: Metadata = {
  title: "Alliance funding | CereBro",
  description: "Help your alliance unlock roster and defender screenshot imports.",
  robots: { index: false, follow: false },
};

export default async function AllianceFundingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/auth/signin?callbackUrl=${encodeURIComponent(allianceSupportPath(id))}`);
  }

  const player = await getUserPlayerWithAlliance();
  if (!player?.alliance || player.allianceId !== id) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-5 py-20 text-center">
        <h1 className="text-2xl font-bold text-white">Alliance members only</h1>
        <p className="text-slate-300">Select a game profile in this alliance, then reopen the shared link.</p>
        <Link className="inline-block text-indigo-300 underline underline-offset-4" href="/profile">Manage profiles</Link>
      </main>
    );
  }

  const support = await getAllianceScreenshotUnlockStatus(player.allianceId);
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8 sm:py-12">
      <Link href="/alliance" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
        <ArrowLeft className="size-4" aria-hidden="true" /> My alliance
      </Link>
      <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl sm:p-7">
        <header className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-indigo-300">
            <Shield className="size-4" aria-hidden="true" /> Alliance funding
          </div>
          <h1 className="break-words text-2xl font-bold text-white sm:text-3xl">{player.alliance.name}</h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Meeting the shared goal unlocks unlimited roster screenshot uploads for every member
            and defender imports for officers and planners in standard wars.
          </p>
        </header>
        <AllianceFunding key={id} allianceId={id} support={support} location="shared_page" />
      </div>
    </main>
  );
}

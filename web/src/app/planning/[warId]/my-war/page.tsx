import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Clock3, Swords, Video } from "lucide-react";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getMyWar, getBriefingDetails } from "@/lib/data/my-war";
import { WarBriefing } from "@/components/war-planning/my-war/briefing";
import sheet from "@/components/war-planning/my-war/briefing.module.css";
import { WarRouteArt } from "@/components/war-planning/my-war/summary";
import styles from "@/components/war-planning/my-war/my-war.module.css";

export const metadata: Metadata = { title: "My War - CereBro", robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ warId: string }>;
  searchParams: Promise<{ fight?: string }>;
};

export default async function MyWarPage({ params, searchParams }: Props) {
  const [{ warId }, { fight }, player] = await Promise.all([params, searchParams, getUserPlayerWithAlliance()]);
  const path = `/planning/${encodeURIComponent(warId)}/my-war`;
  if (!player) redirect(`/api/auth/discord-login?redirectTo=${encodeURIComponent(path)}`);

  const war = await getMyWar(player, warId);
  if (!war) return (
    <div className={styles.page}>
      <div className={styles.panel}>
        <h1 className="text-xl font-bold">No active assignments</h1>
        <p>This plan is unavailable for your current profile.</p>
        <Link href="/" className={styles.primary}>Return home</Link>
      </div>
    </div>
  );

  const details = await getBriefingDetails(player, war);
  return (
    <div className={sheet.page}>
      <div className={sheet.banner}>
        <WarRouteArt />
        <div>
          <p className={styles.kicker}><Swords size={16} />Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"}</p>
          <h1>My War</h1>
          <p>{war.enemy && <>vs <strong>{war.enemy}</strong> · </>}{war.groups.length === 1 ? "Battlegroup" : "BGs"} {war.groups.join(", ")} · Tier {war.tier}</p>
          <p className={styles.shared}>
            <Clock3 size={14} /> Shared <time dateTime={war.publishedAt.toISOString()}>{war.publishedAt.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC</time>
          </p>
        </div>
        <div className={sheet.actions}>
          <Link href={`/planning/${war.id}`} prefetch={false} aria-label="Open full war plan">Full plan <ArrowRight size={16} /></Link>
          {war.fights.some(f => f.attacker && f.defender) && (
            <Link href={`/war-videos/upload?myWar=${encodeURIComponent(war.id)}`} prefetch={false}>
              <Video size={16} />Add videos
            </Link>
          )}
        </div>
      </div>
      <WarBriefing {...details} team={war.team} prefights={war.prefights} conflicts={war.conflicts}
        multipleGroups={war.groups.length > 1} selectedId={fight}
        teamLimit={war.groups.length === 1 ? (war.mapType === "BIG_THING" ? 2 : 3) : undefined} />
    </div>
  );
}

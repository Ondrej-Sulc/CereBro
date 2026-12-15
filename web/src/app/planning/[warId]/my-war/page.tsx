import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Play, Route, StickyNote, Swords, Video, Zap } from "lucide-react";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { getMyWar, getMyWarVideos, type MatchVideo, type MyFight, type MyWar } from "@/lib/data/my-war";
import { Portrait, WarSummary } from "@/components/war-planning/my-war/summary";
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

  const requested = war.fights.findIndex(f => f.id === fight);
  const index = Math.max(requested, 0);
  const selected = war.fights[index];
  const videos = await getMyWarVideos(player, war.tier, war.fights);
  return (
    <div className={`${styles.page} ${selected ? styles.workspace : ""}`} data-detail={requested >= 0}>
      <WarSummary war={war} />
      <div className={`${styles.panel} ${styles.assignments}`}>
        {fight && requested < 0 && <p role="status">That fight is no longer assigned to you.</p>}
        {war.prefights.length > 0 && (
          <div>
            <h2 className="mb-2 flex items-center gap-2"><Zap size={16} className="text-amber-300" />Prefights to place</h2>
            {war.prefights.map(p => (
              <p key={`${p.battlegroup}-${p.node}-${p.champion.id}`} className="py-1 text-sm">
                {war.groups.length > 1 && `BG ${p.battlegroup} · `}Node {p.node} · <strong>{p.champion.name}</strong>
                {p.target && ` for ${p.target}`}
              </p>
            ))}
          </div>
        )}
        <div>
          <h2>My fights <span className={styles.count}>{war.fights.length}</span></h2>
          {!war.fights.length && <p className={styles.muted}>No attacks assigned yet.</p>}
          {war.fights.map((f, i) => {
            const prev = war.fights[i - 1];
            const count = videos.get(f.id)?.length ?? 0;
            return (
              <div key={f.id}>
                {(prev?.route !== f.route || prev.battlegroup !== f.battlegroup) && (
                  <h3 className={styles.route}>
                    <Route size={15} className="text-sky-300" />
                    {war.groups.length > 1 && `BG ${f.battlegroup} · `}{f.route}
                  </h3>
                )}
                <Link id={`fight-${f.id}`} href={`${path}?fight=${f.id}#matchup`} prefetch={false}
                  aria-current={index === i ? "true" : undefined} className={styles.row}>
                  <span className={styles.node}>Node <b>{f.node}</b></span>
                  <Portrait champion={f.defender} />
                  <span className="min-w-0 flex-1">
                    <strong>{f.defender?.name ?? "Defender pending"}</strong>
                    <span className={styles.muted}>{f.attacker ? `Use ${f.attacker.name}` : "Attacker pending"}</span>
                  </span>
                  <span className="flex items-center gap-1 text-xs text-sky-300">
                    {f.prefights.length > 0 && <Zap size={14} aria-label="Prefight" />}
                    {f.notes && <StickyNote size={15} className="text-amber-300" aria-label="Planner note" />}
                    {count > 0 && <><Video size={15} aria-label="Videos" />{count}</>}
                    <ChevronRight className="text-slate-400" size={16} />
                  </span>
                </Link>
              </div>
            );
          })}
        </div>
        <Link href={`/planning/${war.id}`} prefetch={false} className={styles.secondary}>Open full war plan <ArrowRight size={16} /></Link>
      </div>
      {selected && (
        <Matchup war={war} index={index} path={path} videos={videos.get(selected.id) ?? []} />
      )}
    </div>
  );
}

function Matchup({ war, index, path, videos }: { war: MyWar; index: number; path: string; videos: MatchVideo[] }) {
  const fight = war.fights[index];
  const previous = war.fights[index - 1];
  const next = war.fights[index + 1];
  const list = `${path}#fight-${fight.id}`;
  const link = (f: MyFight) => `${path}?fight=${f.id}#matchup`;
  return (
    <section id="matchup" aria-labelledby="matchup-title" className={styles.matchup}>
      <div className={styles.toolbar}>
        <Link className={styles.mobileBack} href={list} prefetch={false}><ArrowLeft size={16} /> My War</Link>
        <span className={styles.detailsLabel}><Swords size={18} />Fight details</span>
        <span>Fight {index + 1} of {war.fights.length}</span>
      </div>
      <div className={styles.duel}>
        <h2 id="matchup-title">Node {fight.node}</h2>
        <p className={styles.muted}>BG {fight.battlegroup} · {fight.route}</p>
        <div className={styles.pair}>
          <div><Portrait champion={fight.attacker} size={96} /><strong>{fight.attacker?.name ?? "Pending"}</strong><span>Attacker</span></div>
          <b className="mt-6 text-lg italic text-slate-400">VS</b>
          <div><Portrait champion={fight.defender} size={96} /><strong>{fight.defender?.name ?? "Pending"}</strong><span>Defender</span></div>
        </div>
      </div>
      <div className={styles.panel}>
        {fight.prefights.length > 0 && (
          <div>
            <h2>Prefights</h2>
            {fight.prefights.map(p => <p key={p.name} className="mt-1">{p.name} · {p.provider ?? "Unassigned"}</p>)}
          </div>
        )}
        {fight.notes && (
          <div className={styles.note}>
            <h2><StickyNote size={16} /> Planner note</h2>
            <p className="whitespace-pre-wrap">{fight.notes}</p>
          </div>
        )}
        <div>
          <h2 className={styles.videosTitle}><Video size={18} />Matchup videos {videos.length > 0 && <span className={styles.count}>{videos.length}</span>}</h2>
          <p className={styles.muted}>
            {videos.length ? `Same champions on node ${fight.node} · Tier ${war.tier}`
              : fight.attacker && fight.defender ? "No recordings for this matchup at this tier." : "Waiting for both champions to be assigned."}
          </p>
          {videos.map(v => (
            <Link key={v.id} href={`/war-videos/${v.id}`} prefetch={false} className={styles.row}>
              <span className={styles.thumbnail}><Portrait champion={fight.attacker} /><Portrait champion={fight.defender} /><Play fill="currentColor" size={17} /></span>
              <span className="flex-1">
                <strong>{fight.attacker?.name} vs {fight.defender?.name}</strong>
                <span className={styles.muted}>S{v.season} · {v.warNumber ? `War ${v.warNumber}` : "Offseason"}{v.player && ` · ${v.player}`}</span>
              </span>
              <ChevronRight size={16} className="text-slate-400" />
            </Link>
          ))}
        </div>
      </div>
      <nav aria-label="Fight navigation" className={styles.navigation}>
        {previous ? (
          <Link className={styles.secondary} href={link(previous)} prefetch={false} replace aria-label={`Previous fight, node ${previous.node}`}>
            <ChevronLeft size={16} /><span>Previous</span>
          </Link>
        ) : <span aria-hidden="true"><ChevronLeft size={16} /></span>}
        {!previous && next && <Link className={`${styles.secondary} ${styles.toList}`} href={list} prefetch={false}>All fights</Link>}
        {next ? (
          <Link className={styles.primary} href={link(next)} prefetch={false} replace aria-label={`Next fight, node ${next.node}`}>
            <span>Next · Node {next.node}</span> <ChevronRight size={16} />
          </Link>
        ) : (
          <Link className={`${styles.primary} ${styles.toList}`} href={list} prefetch={false} replace>Back to My War <ArrowRight size={16} /></Link>
        )}
        {!next && <span aria-hidden="true"><ChevronRight size={16} /></span>}
      </nav>
    </section>
  );
}

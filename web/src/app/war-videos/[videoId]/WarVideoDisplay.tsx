'use client';

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ExternalLink, Globe, Pencil, Play, Route, Trash, UsersRound } from "lucide-react";
import { UploadFightButton } from "@/components/UploadFightButton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import type { WarNode, Player, War, WarTactic, Tag } from "@prisma/client";
import type { Champion } from "@/types/champion";
import { fightRoute } from "@/lib/war-briefing";
import { formatFightTime, warVideoHref } from "@/lib/war-video-time";
import { Matchup, Outcome } from "../Matchup";
import { warDate, warOpponent } from "../labels";
import styles from "../videos.module.css";
import WarVideoPlayer from "./WarVideoPlayer";

export interface WarFight {
  id: string;
  startSeconds: number | null;
  death: number;
  attemptCount?: number;
  attemptNumber?: number;
  contribution?: number | null;
  videos: { id: string; description: string | null }[];
  canAddRecording?: boolean;
  battlegroup: number | null;
  attacker: (Champion & { tags: Tag[] }) | null;
  defender: (Champion & { tags: Tag[] }) | null;
  prefightChampions: { champion: Champion }[];
  node: WarNode;
  player: Pick<Player, "id" | "ingameName"> | null;
  war: Pick<War, "season" | "warNumber" | "warTier" | "enemyAlliance" | "mapType">;
}

export interface WarVideo {
  id: string;
  url: string | null;
  description: string | null;
  status: string;
  visibility: string;
  submittedBy: Pick<Player, "id" | "ingameName">;
  createdAt: Date;
  fights: WarFight[];
}

interface WarVideoDisplayProps {
  warVideo: WarVideo;
  initialFightId?: string;
  isAdmin: boolean;
  canEdit: boolean;
  activeTactic?: (WarTactic & { attackTag: Tag | null; defenseTag: Tag | null }) | null;
}

export default function WarVideoDisplay(props: WarVideoDisplayProps) {
  const { warVideo, initialFightId } = props;
  if (!warVideo.fights?.length) {
    return <main className={styles.page}>
      <ArchiveLink />
      <h1 className={styles.title}>No fight data</h1>
      <p>This video has no associated fight data.</p>
    </main>;
  }
  return <Recording key={`${warVideo.id}-${initialFightId}`} {...props} />;
}

function ArchiveLink() {
  return <Link className={styles.back} href="/war-videos"><ArrowLeft size={17} />War Archive</Link>;
}

function Recording({ warVideo, initialFightId, isAdmin, canEdit, activeTactic }: WarVideoDisplayProps) {
  const player = useRef<HTMLDivElement>(null);
  const [cue, setCue] = useState({ id: initialFightId, play: 0 });
  const chapter = warVideo.fights.find(f => f.id === cue.id && f.startSeconds != null);
  const first = warVideo.fights[0];
  const { war } = first;
  const opponent = warOpponent(war);
  const single = warVideo.fights.length === 1;
  const NodeHeading = single ? "h2" : "h3";
  const sorted = [...warVideo.fights].sort((a, b) =>
    (a.startSeconds ?? Infinity) - (b.startSeconds ?? Infinity) || a.node.nodeNumber - b.node.nodeNumber);
  const author = warVideo.submittedBy;
  const publicVideo = warVideo.visibility === "public";
  const visibility = publicVideo ? "Public" : warVideo.visibility === "alliance" ? "Alliance" : "Private";

  function seek(id: string) {
    setCue(previous => ({ id, play: previous.play + 1 }));
    const bounds = player.current?.getBoundingClientRect();
    if (bounds && (bounds.top < 64 || bounds.bottom > window.innerHeight)) {
      player.current?.scrollIntoView({ block: "start" });
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <ArchiveLink />
        {canEdit && <Link className={styles.edit} href={`/war-videos/${warVideo.id}/edit`}><Pencil size={15} />Edit</Link>}
      </div>
      <h1 className={styles.title}>
        Season {war.season} <span>·</span> {war.warNumber ? `War ${war.warNumber}` : "Offseason"}
        {opponent && <> <span>vs</span> {opponent}</>}
        {war.warTier != null && <small>Tier {war.warTier}</small>}
      </h1>
      {isAdmin && warVideo.status === "UPLOADED" && <Moderation videoId={warVideo.id} />}
      <div className={styles.layout}>
        <div className={styles.media}>
          <div ref={player} className={styles.watch}>
            <WarVideoPlayer key={cue.play} url={warVideo.url} startSeconds={chapter?.startSeconds ?? undefined} autoPlay={cue.play > 0} />
            <div className={styles.byline}>
              <span>By <Link href={`/player/${author.id}`}>{author.ingameName}</Link></span>
              <time dateTime={new Date(warVideo.createdAt).toISOString()} title={warVideo.status === "PUBLISHED" ? "Published" : "Submitted"}>{warDate(warVideo.createdAt)}</time>
              <span>{publicVideo ? <Globe size={14} /> : <UsersRound size={14} />}{visibility}</span>
              {warVideo.status !== "PUBLISHED" && <strong>{warVideo.status}</strong>}
              {warVideo.url && /^https?:\/\//i.test(warVideo.url) && (
                <a href={warVideo.url} target="_blank" rel="noopener noreferrer" aria-label="Open original video" title="Open original video"><span>Original</span><ExternalLink size={16} /></a>
              )}
            </div>
          </div>
          {warVideo.description && <section className={styles.description}>
            <h2>Description</h2>
            <p>{warVideo.description}</p>
          </section>}
        </div>
        <section className={styles.fights} aria-label="Fights in this video">
          {!single && <h2>Fights in this video <span>{sorted.length}</span></h2>}
          {sorted.map(fight => {
            const node = fight.node.nodeNumber;
            const fighter = fight.player?.id !== author.id ? fight.player : null;
            return (
              <article className={styles.fight} key={fight.id} aria-current={chapter?.id === fight.id || undefined}>
                <div className={styles.nodeBar}>
                  <NodeHeading>Node {node}</NodeHeading>
                  <Outcome deaths={fight.death} attempt={fight} />
                  {fight.startSeconds != null && (
                    <button type="button" aria-label={`Play node ${node} at ${formatFightTime(fight.startSeconds)}`}
                      aria-pressed={chapter?.id === fight.id} onClick={() => seek(fight.id)}>
                      <Play size={14} fill="currentColor" />{formatFightTime(fight.startSeconds)}
                    </button>
                  )}
                </div>
                <div className={styles.route}>
                  <Route size={15} />{fightRoute(node, fight.war.mapType)}
                  {!!fight.battlegroup && <span>BG {fight.battlegroup}</span>}
                  {fighter && <Link href={`/player/${fighter.id}`}>{fighter.ingameName}</Link>}
                </div>
                <Matchup featured={single} attacker={fight.attacker} defender={fight.defender}
                  prefights={fight.prefightChampions.map(p => p.champion)} tactic={activeTactic} />
                <RecordingLinks fight={fight} videoId={warVideo.id} />
              </article>
            );
          })}
          {single && first.defender && (
            <Link className={styles.related} href={`/war-videos?${new URLSearchParams({
              map: war.mapType, defender: first.defender.name, node: String(first.node.nodeNumber), hasVideo: "true",
            })}`}>
              Videos vs {first.defender.name} on node {first.node.nodeNumber}<ArrowRight size={16} />
            </Link>
          )}
        </section>
      </div>
    </main>
  );
}

function RecordingLinks({ fight, videoId }: { fight: WarFight; videoId: string }) {
  const multiple = fight.videos.length > 1;
  if (!multiple && !fight.canAddRecording) return null;
  return (
    <div className={styles.attempts} aria-label={`Videos for node ${fight.node.nodeNumber}`}>
      {multiple && fight.videos.map((video, index) => (
        <Link key={video.id} href={warVideoHref(video.id, fight.id)}
          aria-current={video.id === videoId ? "page" : undefined} title={video.description || undefined}>
          <Play size={13} />Video {index + 1}
        </Link>
      ))}
      {fight.canAddRecording && <UploadFightButton fightId={fight.id} label="Add video" />}
    </div>
  );
}

function Moderation({ videoId }: { videoId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  async function moderate(action: "approve" | "reject") {
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/war-videos/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Request failed");
      toast({ title: action === "approve" ? "Video approved" : "Video rejected" });
      if (action === "approve") router.refresh();
      else router.push("/");
    } catch (error) {
      toast({ title: "Unable to update video", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  return <div className={styles.moderation}>
    <Button disabled={saving} onClick={() => moderate("approve")}><Check size={16} />Approve</Button>
    <Button disabled={saving} variant="destructive" onClick={() => moderate("reject")}><Trash size={16} />Reject</Button>
  </div>;
}

import { warVideoHref } from "@/lib/war-video-time";
import { getFightRecordings, fightHasVisibleRecording, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { ArrowRight, Film, Play, Plus, VideoOff } from "lucide-react";
import { isChampionImages } from "@/lib/championHelper";
import { ChampionImages } from "@/types/champion";
import type { Champion, WarMapType } from "@prisma/client";
import { ChampionFilmstrip } from "./ChampionFilmstrip";
import { Matchup, Outcome } from "./Matchup";
import { warDate } from "./labels";
import styles from "./archive.module.css";
import { SearchFilters } from "@/components/SearchFilters";
import { UploadFightButton } from "@/components/UploadFightButton";
import { getCachedChampionOptions } from "@/lib/data/champions";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import logger from "@/lib/logger";

export const metadata: Metadata = {
  title: "War Archive - CereBro",
  description:
    "Browse and search community uploaded Alliance War videos and fight logs by attacker, defender, node, season, tier, player, and alliance.",
};

export const dynamic = 'force-dynamic';

interface WarVideosPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function WarVideosPage({ searchParams }: WarVideosPageProps) {
  const resolvedSearchParams = await searchParams;
  
  // Helper to safely get a single string value from searchParams
  const getSingleParam = (key: string) => {
    const value = resolvedSearchParams[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const query = getSingleParam("q") || "";
  const attacker = getSingleParam("attacker") || "";
  const defender = getSingleParam("defender") || "";
  const node = getSingleParam("node") ? parseInt(getSingleParam("node") as string) : undefined;
  const warNumber = getSingleParam("war") ? parseInt(getSingleParam("war") as string) : undefined;
  const mapTypeParam = getSingleParam("map");
  const mapType: WarMapType = mapTypeParam === "BIG_THING" ? "BIG_THING" : "STANDARD";
  
  const seasonParam = resolvedSearchParams.season;
  const selectedSeasons = (Array.isArray(seasonParam) ? seasonParam : [seasonParam])
    .filter((s): s is string => !!s)
    .map(s => parseInt(s));

  const tier = getSingleParam("tier") ? parseInt(getSingleParam("tier") as string) : undefined;
  const player = getSingleParam("player");
  const alliance = getSingleParam("alliance");
  const battlegroup = getSingleParam("battlegroup") ? parseInt(getSingleParam("battlegroup") as string) : undefined;
  const hasVideo = getSingleParam("hasVideo") === 'true';
  const outcomeParam = getSingleParam("outcome");
  const outcome = outcomeParam === "solo" || outcomeParam === "deaths" ? outcomeParam : undefined;

  // Fetch champions for filters
  const rawChampions = await getCachedChampionOptions();
  const champions = rawChampions.map(c => ({
    ...c,
    images: c.images as unknown as ChampionImages
  }));
  
  // Fetch available seasons
  const rawSeasons = await prisma.war.findMany({
    distinct: ['season'],
    select: { season: true },
    orderBy: { season: 'desc' }
  });
  const availableSeasons = rawSeasons.map(s => s.season);

  // Fetch all tactics
  const allTactics = await prisma.warTactic.findMany({
    include: { attackTag: true, defenseTag: true }
  });

  // Authentication & Current User Check
  const currentUser = await getUserPlayerWithAlliance();

  if (currentUser) {
    logger.info({ userId: currentUser.id, allianceId: currentUser.allianceId }, "User accessing War Archive page");
  }

  const recordingFields = { id: true, submittedById: true, status: true, visibility: true } as const;
  const rawFights = await prisma.warFight.findMany({
    where: {
      AND: [
        { war: { status: 'FINISHED' } },
        { war: { mapType: mapType } },
        { attacker: { isNot: null } },
        { defender: { isNot: null } },
        { player: { isNot: null } },
        {
            OR: [
                {
                    ...fightHasVisibleRecording(currentUser)
                },
                ...(currentUser?.allianceId ? [{
                    war: { allianceId: currentUser.allianceId }
                }] : [])
            ]
        },
        query ? {
          OR: [
            fightHasVisibleRecording(currentUser, { description: { contains: query, mode: 'insensitive' } }),
            { player: { ingameName: { contains: query, mode: "insensitive" } } },
            { attacker: { name: { contains: query, mode: "insensitive" } } },
            { defender: { name: { contains: query, mode: "insensitive" } } },
          ]
        } : {},
        attacker ? { attacker: { name: { contains: attacker, mode: "insensitive" } } } : {},
        defender ? { defender: { name: { contains: defender, mode: "insensitive" } } } : {},
        node ? { node: { nodeNumber: node } } : {},
        warNumber !== undefined ? { war: { warNumber: warNumber === 0 ? null : warNumber } } : {},
        selectedSeasons.length > 0 ? { war: { season: { in: selectedSeasons } } } : {},
        tier ? { war: { warTier: tier } } : {},
        player ? { player: { ingameName: { contains: player, mode: "insensitive" } } } : {},
        alliance ? { war: { alliance: { name: { contains: alliance, mode: "insensitive" } } } } : {},
        battlegroup !== undefined ? { battlegroup: battlegroup } : {},
        hasVideo ? fightHasVisibleRecording(currentUser) : {},
        outcome === "solo" ? { death: 0 } : {},
        outcome === "deaths" ? { death: { gt: 0 } } : {},
      ]
    },
    include: {
      attacker: { include: { tags: true } },
      defender: { include: { tags: true } },
      node: true,
      war: { include: { alliance: true } },
      player: true,
      prefightChampions: { 
        select: { 
            champion: { select: { id: true, name: true, images: true, class: true } }
        } 
      },
      video: { select: recordingFields },
      recordings: { select: { position: true, video: { select: recordingFields } } }
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const fights = rawFights.map(fight => {
    const videos = getFightRecordings(fight).filter(video => canViewFightRecording(video, fight.war.allianceId, currentUser));
    return {
      ...fight, video: videos[0] ?? null, videos,
      prefightChampions: fight.prefightChampions.map(p => p.champion),
    };
  });

  const frames = new Map<number, Champion>();
  for (const fight of fights) {
    for (const champion of [fight.attacker, fight.defender]) {
      if (champion && isChampionImages(champion.images)) frames.set(champion.id, champion);
    }
    if (frames.size >= 5) break;
  }

  return (
    <main className={styles.page}>
      <header className={styles.banner}>
        <ChampionFilmstrip frames={[...frames.values()].slice(0, 5)} />
        <div><Film size={16} />Alliance War</div>
        <h1>War Archive</h1>
        <Link href="/war-videos/upload/init">
          <Plus size={18} />{currentUser?.alliance?.canUploadFiles ? "Upload video" : "Add video"}
        </Link>
      </header>
      <SearchFilters champions={champions} availableSeasons={availableSeasons} currentUser={currentUser} />
      <div className={styles.heading}>
        <h2>{fights.length === 50 ? "Latest 50 fights" : `${fights.length} ${fights.length === 1 ? "fight" : "fights"}`}</h2>
        <span>Newest first</span>
      </div>
      {fights.length ? (
        <ul className={styles.results}>
          {fights.map(fight => {
            const { war, player, video, videos } = fight;
            const canAdd = currentUser && (fight.playerId === currentUser.id || currentUser.isBotAdmin ||
              (currentUser.isOfficer && currentUser.allianceId === war.allianceId));
            const tactic = allTactics.find(t => t.season === war.season &&
              (!t.minTier || t.minTier <= war.warTier) && (!t.maxTier || t.maxTier >= war.warTier));
            const node = fight.node.nodeNumber;
            return (
              <li key={fight.id} className={styles.result}>
                <div className={styles.node}>
                  <strong>Node {node}</strong>
                  <Outcome deaths={fight.death} />
                </div>
                <div className={styles.match}>
                  <Matchup attacker={fight.attacker} defender={fight.defender}
                    prefights={fight.prefightChampions} tactic={tactic} />
                </div>
                <div className={styles.war}>
                  <strong>S{war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"} · T{war.warTier}</strong>
                  <time dateTime={fight.createdAt.toISOString()}>{warDate(fight.createdAt)}</time>
                </div>
                <div className={styles.player}>
                  {player && <Link href={`/player/${player.id}`}>{player.ingameName}</Link>}
                  <span>{war.alliance.name}{!!fight.battlegroup && ` · BG\u00a0${fight.battlegroup}`}</span>
                </div>
                <div className={styles.actions}>
                  {canAdd && <UploadFightButton fightId={fight.id} label={video ? undefined : "Add video"} />}
                  {video ? (
                    <Link href={warVideoHref(video.id, fight.id)} className={styles.play}
                      aria-label={`Watch ${fight.attacker?.name} vs ${fight.defender?.name} on node ${node}`}>
                      <Play size={14} fill="currentColor" />
                      {videos.length > 1 ? `${videos.length} videos` : "Watch"}
                    </Link>
                  ) : !canAdd && <span><VideoOff size={16} />No video</span>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.empty}>
          <h3>No matching fights</h3>
          <Link href="/war-videos">View all fights <ArrowRight size={16} /></Link>
        </div>
      )}
      {fights.length === 50 && <p className={styles.limit}>Narrow your search to see older fights.</p>}
    </main>
  );
}

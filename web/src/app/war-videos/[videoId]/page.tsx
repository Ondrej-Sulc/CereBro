import { fightHasRecording, getFightRecordings, canViewFightRecording } from '@cerebro/core/domain/war-recordings';
import { getUserPlayerWithAlliance } from '@/lib/auth-helpers';
import type { Metadata } from "next";
import type { War } from "@prisma/client";
import { prisma } from '@cerebro/core/services/prismaService';
import { notFound } from 'next/navigation';
import WarVideoDisplay, { type WarVideo } from './WarVideoDisplay';
import WarVideoPlayer from './WarVideoPlayer';
import { getWarVideoEditAccess } from "@/lib/war-video-edit-auth";
import { warOpponent } from "../labels";
import { cache } from "react";

export const dynamic = 'force-dynamic';

interface PageProps {
    params: Promise<{ videoId: string }>;
    searchParams?: Promise<{ fight?: string }>;
}

const player = { select: { id: true, ingameName: true } } as const;
const getWarVideo = cache((videoId: string) =>
  prisma.warVideo.findUnique({
    where: { id: videoId },
    select: {
      id: true, url: true, description: true, status: true, visibility: true,
      submittedById: true, submittedBy: player, createdAt: true,
    },
  })
);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { videoId } = await params;
  const warVideo = await getWarVideo(videoId);

  if (!warVideo) {
    return {
      title: "Alliance War Video - CereBro",
      description:
        "Watch a submitted Alliance War video with fight details, nodes, attackers, defenders, and uploader information.",
    };
  }

  if (warVideo.status !== 'PUBLISHED' || warVideo.visibility !== 'public') {
    return {
      title: "Alliance War Video - CereBro",
      description: "Watch a submitted Alliance War video.",
      robots: { index: false, follow: false },
    };
  }

  // Keep both videoId indexes usable and recheck publication in the same snapshot as the links.
  const wars = await prisma.$queryRaw<Pick<War, 'season' | 'warNumber' | 'warTier' | 'enemyAlliance'>[]>`
    WITH earliest AS (
      SELECT "warId", "createdAt" FROM "WarFight" WHERE "videoId" = ${videoId}
      UNION ALL
      SELECT f."warId", f."createdAt"
      FROM "WarFightVideo" link JOIN "WarFight" f ON f.id = link."fightId"
      WHERE link."videoId" = ${videoId}
      ORDER BY "createdAt" ASC FETCH FIRST 1 ROW WITH TIES
    )
    SELECT season, "warNumber", "warTier", "enemyAlliance"
    FROM "War"
    WHERE id IN (SELECT "warId" FROM earliest)
      AND EXISTS (
        SELECT 1 FROM "WarVideo"
        WHERE id = ${videoId} AND status = 'PUBLISHED' AND visibility = 'public'
      )
    LIMIT 2
  `;
  // Duplicate links to one war are harmless. Don't name an opponent for a cross-war tie.
  if (wars.length !== 1) {
    return {
      title: "Alliance War Video - CereBro",
      description:
        "Watch a submitted Alliance War video with fight details, nodes, attackers, defenders, and uploader information.",
    };
  }

  const [war] = wars;
  const opponent = warOpponent(war);
  const title = `MCOC AW: S${war.season}${war.warNumber ? ` W${war.warNumber}` : " Offseason"} T${war.warTier}${opponent ? ` vs ${opponent}` : ""} - CereBro`;

  return {
    title,
    description: `Watch ${warVideo.submittedBy?.ingameName || "a community member"}'s Alliance War video${opponent ? ` against ${opponent}` : ""} with fight details, nodes, attackers, and defenders.`,
  };
}

export default async function WarVideoPage(props: PageProps) {
  const { videoId } = await props.params;
  if (!videoId) {
    notFound();
  }

  const videoRecord = await getWarVideo(videoId);
  if (!videoRecord) notFound();
  const [viewer, { canEdit, isAdmin }] = await Promise.all([
    getUserPlayerWithAlliance(),
    getWarVideoEditAccess(videoRecord.submittedById),
  ]);
  // Only alliance recordings have the direct-link playback exception.
  if (!canEdit && (videoRecord.status !== 'PUBLISHED' ||
      (videoRecord.visibility !== 'public' && videoRecord.visibility !== 'alliance'))) notFound();
  const restrictFightDetails = !canEdit && videoRecord.visibility !== 'public';
  const allianceId = restrictFightDetails ? viewer?.allianceId : null;
  const linkedFights = restrictFightDetails && !allianceId
    ? []
    : await prisma.warFight.findMany({
        where: {
          ...fightHasRecording({ id: videoId }),
          ...(allianceId ? { war: { allianceId } } : {}),
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, playerId: true, battlegroup: true, death: true,
          attemptCount: true, attemptNumber: true, contribution: true,
          war: { select: { season: true, warNumber: true, warTier: true, allianceId: true, enemyAlliance: true, mapType: true } },
          node: true, player, video: true,
          recordings: { include: { video: true }, orderBy: [{ position: 'asc' }, { videoId: 'asc' }] },
          attacker: { include: { tags: true, abilities: { include: { ability: true } } } },
          defender: { include: { tags: true, abilities: { include: { ability: true } } } },
          prefightChampions: { select: { champion: { include: { abilities: { include: { ability: true } } } } } },
        },
      });

  if (restrictFightDetails && !linkedFights.length) {
    if (videoRecord.visibility !== 'alliance' || !videoRecord.url) notFound();
    return <SharedWarVideo url={videoRecord.url} />;
  }
  const warVideo = { ...videoRecord, fights: linkedFights.map(fight => {
    const { video, recordings, ...details } = fight;
    const visible = getFightRecordings({ video, recordings }).filter(video => isAdmin || canViewFightRecording(video, fight.war.allianceId, viewer));
    return {
      ...details,
      startSeconds: recordings.find(link => link.video.id === videoId)?.startSeconds ?? null,
      videoId: visible[0]?.id || null,
      videos: visible.map(video => ({ id: video.id, description: video.description })),
      canAddRecording: !!viewer && (viewer.id === fight.playerId || viewer.isBotAdmin || (viewer.isOfficer && viewer.allianceId === fight.war.allianceId)),
    };
  }) };

  let activeTactic = null;
  const war = warVideo.fights[0]?.war;
  if (war?.warTier != null) {
     activeTactic = await prisma.warTactic.findFirst({
        where: {
            season: war.season,
            AND: [
              { OR: [{ minTier: null }, { minTier: { lte: war.warTier } }] },
              { OR: [{ maxTier: null }, { maxTier: { gte: war.warTier } }] },
            ],
        },
        include: { attackTag: true, defenseTag: true }
     });
  }

  const requested = (await props.searchParams)?.fight;
  const initialFightId = warVideo.fights.find(f => f.id === requested && f.startSeconds != null)?.id;
  return <WarVideoDisplay warVideo={warVideo as unknown as WarVideo} initialFightId={initialFightId} isAdmin={isAdmin} canEdit={canEdit} activeTactic={activeTactic} />;
}

function SharedWarVideo({ url }: { url: string }) {
  return (
    <div className="container mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <h1 className="text-xl font-bold text-white sm:text-2xl">Alliance War Video</h1>
      <WarVideoPlayer url={url} />
      {/^https?:\/\//i.test(url) && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-slate-900 px-4 text-sm font-medium text-sky-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          Open original video
        </a>
      )}
    </div>
  );
}

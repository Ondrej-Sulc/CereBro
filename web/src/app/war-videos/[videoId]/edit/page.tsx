import { fightHasRecording } from '@cerebro/core/domain/war-recordings';
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPlayableUploadChampions } from "@/lib/api/upload-form";
import { getWarVideoEditAccess } from "@/lib/war-video-edit-auth";
import styles from "../../upload/upload.module.css";
import { WarVideoForm } from "../../upload/WarVideoForm";

export const dynamic = "force-dynamic";

const playerSelect = {
  id: true,
  ingameName: true,
  allianceId: true,
  battlegroup: true,
  alliance: { select: { canUploadFiles: true } },
} as const;

interface PageProps {
  params: Promise<{ videoId: string }>;
}

export default async function EditWarVideoPage({ params }: PageProps) {
  const { videoId } = await params;

  const video = await prisma.warVideo.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      url: true,
      description: true,
      visibility: true,
      submittedById: true,
      submittedBy: { select: playerSelect },
    },
  });

  if (!video) notFound();

  const access = await getWarVideoEditAccess(video.submittedById);
  if (!access.canEdit) redirect(`/war-videos/${videoId}`);

  const [champions, nodes, players, linkedFights] = await Promise.all([
    getPlayableUploadChampions(),
    prisma.warNode.findMany({ orderBy: { nodeNumber: "asc" } }),
    video.submittedBy.allianceId
      ? prisma.player.findMany({
          where: { allianceId: video.submittedBy.allianceId },
          orderBy: { ingameName: "asc" },
          select: playerSelect,
        })
      : Promise.resolve([video.submittedBy]),
    prisma.warFight.findMany({
      where: fightHasRecording({ id: videoId }),
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        nodeId: true,
        attackerId: true,
        defenderId: true,
        battlegroup: true,
        death: true,
        attemptNumber: true,
        attemptCount: true,
        contribution: true,
        attemptRevision: true,
        recordings: { where: { videoId }, select: { startSeconds: true } },
        war: { select: { season: true, warNumber: true, warTier: true, mapType: true } },
        player: { select: { id: true, ingameName: true } },
        prefightChampions: { select: { championId: true } },
      },
    }),
  ]);

  const playerOptions = players.some(player => player.id === video.submittedById)
    ? players
    : [...players, video.submittedBy];

  const preFilledFights = linkedFights.map(({ recordings, prefightChampions, ...fight }) => ({
    ...fight,
    startSeconds: recordings[0]?.startSeconds ?? null,
    prefightChampions: prefightChampions.map(({ championId }) => ({ id: championId })),
  }));

  return (
    <div className={styles.page}>
      <WarVideoForm
        token="edit"
        initialChampions={champions}
        initialNodes={nodes}
        initialPlayers={playerOptions}
        initialUserId={video.submittedById}
        preFilledFights={preFilledFights}
        mode="edit"
        editVideoId={video.id}
        initialVideo={{
          url: video.url,
          description: video.description,
          visibility: video.visibility,
        }}
        canUploadFilesOverride={access.isAdmin || !!video.submittedBy.alliance?.canUploadFiles}
      />
    </div>
  );
}

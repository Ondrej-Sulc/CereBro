import { fightHasRecording } from '@cerebro/core/domain/war-recordings';
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCachedChampions } from "@/lib/data/champions";
import { getWarVideoEditAccess } from "@/lib/war-video-edit-auth";
import styles from "../../upload/upload.module.css";
import { WarVideoForm } from "../../upload/WarVideoForm";
import type { PreFilledFight } from "../../upload/hooks/useWarVideoForm";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ videoId: string }>;
}

export default async function EditWarVideoPage({ params }: PageProps) {
  const { videoId } = await params;

  const videoRecord = await prisma.warVideo.findUnique({
    where: { id: videoId },
    include: {
      submittedBy: { include: { alliance: true } },

    },
  });

  if (!videoRecord) notFound();

  const linkedFights = await prisma.warFight.findMany({
    where: fightHasRecording({ id: videoId }),
    include: {
          recordings: { where: { videoId }, select: { startSeconds: true } },
          war: true,
          player: true,
          attacker: {
            include: {
              abilities: { include: { ability: true } },
            },
          },
          defender: {
            include: {
              abilities: { include: { ability: true } },
            },
          },
          node: true,
          prefightChampions: {
            include: {
              champion: {
                include: {
                  abilities: { include: { ability: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "asc" },
  });
  const video = { ...videoRecord, fights: linkedFights };

  const access = await getWarVideoEditAccess(video.submittedById);
  if (!access.canEdit) redirect(`/war-videos/${videoId}`);

  const [champions, nodes, players] = await Promise.all([
    getCachedChampions(),
    prisma.warNode.findMany({ orderBy: { nodeNumber: "asc" } }),
    video.submittedBy.allianceId
      ? prisma.player.findMany({
          where: { allianceId: video.submittedBy.allianceId },
          orderBy: { ingameName: "asc" },
          include: { alliance: true },
        })
      : Promise.resolve([video.submittedBy]),
  ]);

  const playerOptions = players.some(player => player.id === video.submittedById)
    ? players
    : [...players, video.submittedBy];

  const preFilledFights = video.fights.map(fight => ({
    ...fight,
    startSeconds: fight.recordings[0]?.startSeconds ?? null,
    prefightChampions: fight.prefightChampions.map(prefight => prefight.champion),
  })) as unknown as PreFilledFight[];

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

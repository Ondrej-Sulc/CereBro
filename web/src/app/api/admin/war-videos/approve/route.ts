import { recordBatch, recordChange } from "@/lib/admin-audit";
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import logger from "@/lib/logger";
import { withRouteContext } from '@/lib/with-request-context';
import { getModerationActor } from '@/lib/admin-war-video-auth';

export const POST = withRouteContext(async (req: NextRequest) => {
  try {
    const actor = await getModerationActor();
    if (!actor) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { videoId } = await req.json();

    if (!videoId) {
      return NextResponse.json({ error: 'Missing videoId' }, { status: 400 });
    }

    const video = await prisma.warVideo.findUnique({
      where: { id: videoId },
      include: { submittedBy: true },
    });
    if (!video) {
      return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }

    if (video.status === 'PUBLISHED') {
      return NextResponse.json({ message: 'Video already approved' }, { status: 200 });
    }

    const approvedVideos = await prisma.$transaction(async tx => {
      const uploader = await tx.player.findUniqueOrThrow({
        where: { id: video.submittedById }, select: { id: true, isTrustedUploader: true },
      });
      const trusted = await tx.player.update({
        where: { id: uploader.id }, data: { isTrustedUploader: true },
        select: { id: true, isTrustedUploader: true },
      });
      await recordChange(tx, actor, "Uploader trust", { before: uploader, after: trusted });
      const rows = await tx.warVideo.findMany({
        where: { OR: [{ id: videoId }, { submittedById: uploader.id, status: 'UPLOADED' }] },
        select: { id: true, status: true },
      });
      const result = await tx.warVideo.updateMany({
        where: { id: { in: rows.map(row => row.id) } },
        data: { status: 'PUBLISHED' },
      });
      await recordBatch(tx, actor, "War video", rows.map(before => ({
        before, after: { id: before.id, status: 'PUBLISHED' },
      })));
      return result;
    }, { isolationLevel: "RepeatableRead" });

    logger.info({
      videoId,
      submittedById: video.submittedById,
      approvedCount: approvedVideos.count,
    }, 'War video approved and uploader trusted');

    return NextResponse.json({
      message: 'Video approved',
      approvedCount: approvedVideos.count,
      trustedUploader: {
        id: video.submittedBy.id,
        ingameName: video.submittedBy.ingameName,
      },
    }, { status: 200 });
  } catch (error) {
    logger.error({ err: error }, 'Error approving video');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
});

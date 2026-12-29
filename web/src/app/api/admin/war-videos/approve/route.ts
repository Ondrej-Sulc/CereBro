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

    if (typeof videoId !== 'string' || !videoId) {
      return NextResponse.json({ error: 'Missing videoId' }, { status: 400 });
    }

    const result = await prisma.$transaction(async tx => {
      const video = await tx.warVideo.findUnique({
        where: { id: videoId },
        select: { status: true, submittedById: true },
      });
      if (!video) return null;
      if (video.status !== 'UPLOADED') return 'stale';

      // RepeatableRead aborts this batch if a concurrent review changes any pending row.
      const rows = await tx.warVideo.updateManyAndReturn({
        where: { submittedById: video.submittedById, status: 'UPLOADED' },
        data: { status: 'PUBLISHED' },
        select: { id: true, status: true },
      });
      const uploader = await tx.player.findUniqueOrThrow({
        where: { id: video.submittedById }, select: { id: true, isTrustedUploader: true },
      });
      const trusted = await tx.player.update({
        where: { id: uploader.id }, data: { isTrustedUploader: true },
        select: { id: true, ingameName: true, isTrustedUploader: true },
      });
      await recordChange(tx, actor, "Uploader trust", { before: uploader, after: trusted });
      await recordBatch(tx, actor, "War video", rows.map(after => ({
        before: { id: after.id, status: 'UPLOADED' }, after,
      })));
      return { approvedCount: rows.length, trustedUploader: { id: trusted.id, ingameName: trusted.ingameName } };
    }, { isolationLevel: "RepeatableRead" });
    if (!result) return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    if (result === 'stale') return NextResponse.json({ error: 'Video is no longer pending review' }, { status: 409 });

    logger.info({
      videoId,
      submittedById: result.trustedUploader.id,
      approvedCount: result.approvedCount,
    }, 'War video approved and uploader trusted');

    return NextResponse.json({
      message: 'Video approved',
      ...result,
    }, { status: 200 });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: 'A review changed. Refresh and try again.' }, { status: 409 });
    }
    logger.error({ err: error }, 'Error approving video');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
});

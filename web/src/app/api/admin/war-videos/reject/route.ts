import { recordChange } from "@/lib/admin-audit";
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

    // The editable URL cannot establish that CereBro owns the remote upload.
    const rejected = await prisma.$transaction(async tx => {
      const [after] = await tx.warVideo.updateManyAndReturn({
        where: { id: videoId, status: 'UPLOADED' },
        data: { status: 'REJECTED' },
        select: { id: true, status: true },
      });
      if (!after) return false;
      await recordChange(tx, actor, "War video", { before: { id: videoId, status: 'UPLOADED' }, after });
      return true;
    });
    if (!rejected) {
      const exists = await prisma.warVideo.findUnique({ where: { id: videoId }, select: { id: true } });
      return exists
        ? NextResponse.json({ error: 'Video is no longer pending review' }, { status: 409 })
        : NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }

    logger.info({ videoId }, 'War video rejected');
    return NextResponse.json({ message: 'Video rejected' }, { status: 200 });
  } catch (error) {
    logger.error({ err: error }, 'Error rejecting video');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
});

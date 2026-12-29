import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import logger from '@/lib/logger';
import { validateUploadToken, FightMismatchError, InvalidFightInput } from '@/lib/api/submission-helpers';
import { InvalidFightTime, submitWarRecording, WarRecordingAccessError } from '@/lib/api/war-recording-submission';
import { withRouteContext } from '@/lib/with-request-context';
import { isVideoUrl } from '@/lib/youtube';

export const POST = withRouteContext(async req => {
  try {
    const body = await req.json();
    const auth = await validateUploadToken(prisma, body?.token, false);
    if (!auth.success) return NextResponse.json({ error: auth.error }, { status: auth.status });
    if (typeof body.videoUrl !== 'string' || !isVideoUrl(body.videoUrl.trim())) {
      return NextResponse.json({ error: 'Missing or invalid videoUrl' }, { status: 400 });
    }
    const result = await submitWarRecording(prisma, auth.player, {
      url: body.videoUrl.trim(), description: body.description, visibility: body.visibility,
      fights: body.fights, fightUpdates: body.fightUpdates,
      startSeconds: body.startSeconds,
      fightIds: typeof body.fightIds === 'string' ? JSON.parse(body.fightIds) : body.fightIds,
      season: parseInt(body.season), warNumber: body.warNumber ? parseInt(body.warNumber) : null,
      warTier: parseInt(body.warTier), battlegroup: parseInt(body.battlegroup),
      mapType: body.mapType === 'BIG_THING' ? 'BIG_THING' : 'STANDARD',
      playerId: body.playerId, customPlayerName: body.customPlayerName, isGlobal: body.isGlobal === true,
    });
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof InvalidFightTime || error instanceof InvalidFightInput) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Invalid recording data' }, { status: 400 });
    if (error instanceof WarRecordingAccessError || error instanceof FightMismatchError) {
      return NextResponse.json({ error: error.message }, { status: error instanceof WarRecordingAccessError ? 403 : 409 });
    }
    logger.error('Link error');
    return NextResponse.json({ error: 'Link failed' }, { status: 500 });
  }
});

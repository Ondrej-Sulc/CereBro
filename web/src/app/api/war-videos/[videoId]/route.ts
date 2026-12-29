import { NextRequest, NextResponse } from "next/server";
import { existsSync } from "fs";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { parseFormData, InvalidUploadForm, cleanupUpload } from "@/lib/parseFormData";
import { withRouteContext } from "@/lib/with-request-context";
import { getWarVideoEditAccess } from "@/lib/war-video-edit-auth";
import {
  FightMismatchError,
  InvalidFightInput,
  validateFightInputs,
  syncWarVideoEditedFights,
} from "@/lib/api/submission-helpers";
import type { EditableFightInput } from "@/lib/api/submission-helpers";
import { getYouTubeService } from "@cerebro/core/services/youtubeService";
import { isVideoUrl } from "@/lib/youtube";
import { WarMapType } from "@prisma/client";
import { validFightTime } from "@/lib/war-video-time";

type EditPayload = {
  videoUrl?: string;
  description?: string;
  visibility?: string;
  playerId?: string;
  customPlayerName?: string;
  isGlobal?: boolean | string;
  season?: string | number;
  warNumber?: string | number | null;
  warTier?: string | number;
  battlegroup?: string | number;
  mapType?: string;
  fights?: EditableFightInput[] | string;
};

export const PATCH = withRouteContext(async (
  req: NextRequest,
  context: { params: Promise<{ videoId: string }> }
) => {
  const { videoId } = await context.params;
  let tempFilePath: string | null = null;
  let replacementId: string | null = null;

  try {
    const video = await prisma.warVideo.findUnique({
      where: { id: videoId },
      include: {
        submittedBy: { include: { alliance: true } },
      },
    });

    if (!video) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 });
    }

    const access = await getWarVideoEditAccess(video.submittedById);
    if (!access.canEdit) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const contentType = req.headers.get("content-type") || "";
    let payload: EditPayload;

    if (contentType.includes("multipart/form-data")) {
      const parsed = await parseFormData(req);
      tempFilePath = parsed.tempFilePath;
      payload = parsed.fields;
    } else {
      payload = await req.json();
    }

    if (!payload || (payload.visibility !== undefined && !["public", "alliance", "private"].includes(payload.visibility)) ||
        (payload.description !== undefined && typeof payload.description !== "string")) {
      return NextResponse.json({ error: "Invalid video details" }, { status: 400 });
    }
    const fights = parseFights(payload.fights);
    if (fights.some(f => f.startSeconds != null && !validFightTime(f.startSeconds))) {
      return NextResponse.json({ error: "Invalid fight timestamp" }, { status: 400 });
    }
    const parsedSeason = parseRequiredInt(payload.season, "season");
    const parsedWarNumber = parseNullableInt(payload.warNumber);
    const parsedWarTier = parseRequiredInt(payload.warTier, "warTier");
    const parsedBattlegroup = parseRequiredInt(payload.battlegroup, "battlegroup");
    const mapType: WarMapType = payload.mapType === "BIG_THING" ? "BIG_THING" : "STANDARD";
    const isGlobal = payload.isGlobal === true || payload.isGlobal === "true";
    const description = payload.description ?? video.description ?? "";

    const canReplaceWithFile = access.isAdmin || !!video.submittedBy.alliance?.canUploadFiles;
    let nextUrl = typeof payload.videoUrl === "string" ? payload.videoUrl.trim() : video.url;

    if (tempFilePath) {
      if (!canReplaceWithFile) {
        return NextResponse.json({ error: "Direct video upload is restricted to authorized alliances only." }, { status: 403 });
      }

      if (!existsSync(tempFilePath)) {
        return NextResponse.json({ error: "No video file found" }, { status: 400 });
      }

      const youtube = getYouTubeService();
      const title = buildEditTitle({
        season: parsedSeason,
        warNumber: parsedWarNumber,
        warTier: parsedWarTier,
        firstFight: fights[0],
      });
      replacementId = await youtube.uploadVideo(tempFilePath, title, description, "unlisted") ?? null;
      if (!replacementId) throw new Error("YouTube upload failed");
      nextUrl = youtube.getVideoUrl(replacementId);
    } else if (!nextUrl || (nextUrl !== video.url && !isVideoUrl(nextUrl))) {
      return NextResponse.json({ error: "A valid video URL is required" }, { status: 400 });
    }

    await syncWarVideoEditedFights(prisma, {
      videoId,
      allianceId: video.submittedBy.allianceId,
      season: parsedSeason,
      warNumber: parsedWarNumber,
      warTier: parsedWarTier,
      battlegroup: parsedBattlegroup,
      mapType,
      fights,
      playerId: typeof payload.playerId === "string" ? payload.playerId : video.submittedById,
      customPlayerName: typeof payload.customPlayerName === "string" ? payload.customPlayerName : undefined,
      isGlobal,
      videoUpdates: {
        ...(nextUrl !== video.url && { url: nextUrl }),
        ...(payload.description !== undefined && { description }),
        ...(payload.visibility !== undefined && { visibility: payload.visibility }),
      },
      notifySourceChange: nextUrl !== video.url,
    });

    replacementId = null;
    return NextResponse.json({ message: "Video updated", videoIds: [videoId] }, { status: 200 });
  } catch (error: unknown) {
    if (replacementId) {
      // Only a freshly uploaded ID is known to belong to this operation.
      try {
        await getYouTubeService().deleteVideo(replacementId);
      } catch {
        logger.warn({ videoId, replacementId }, "Failed to clean up unlinked replacement video");
      }
    }
    if (error instanceof SyntaxError || error instanceof InvalidUploadForm || error instanceof InvalidFightInput) {
      return NextResponse.json({ error: "Invalid video edit" }, { status: 400 });
    }
    if (error instanceof FightMismatchError) {
      return NextResponse.json({
        error: "Fight details do not match this war",
        details: error.message,
      }, { status: 409 });
    }

    logger.error({ videoId }, "War video edit failed");
    return NextResponse.json({ error: "Video update failed" }, { status: 500 });
  } finally {
    await cleanupUpload(tempFilePath);
  }
});

function parseFights(value: EditPayload["fights"]): EditableFightInput[] {
  const fights = typeof value === "string" ? JSON.parse(value) : value;
  validateFightInputs(fights);
  return fights;
}

function parseRequiredInt(value: unknown, field: string): number {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isSafeInteger(parsed)) {
    throw new InvalidUploadForm(`${field} is required`);
  }
  return parsed;
}

function parseNullableInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return parseRequiredInt(value, "warNumber");
}

function buildEditTitle(params: {
  season: number;
  warNumber: number | null;
  warTier: number;
  firstFight: EditableFightInput;
}) {
  return `MCOC AW: S${params.season} ${params.warNumber ? `W${params.warNumber}` : "Offseason"} T${params.warTier} - Updated Video`;
}

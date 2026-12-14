import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { NextRequest, NextResponse } from "next/server";
import { processRosterScreenshot, processBGViewScreenshot } from "@cerebro/core/commands/roster/ocr/process";
import { inspectRosterScreenshot } from "@/lib/roster-image-quality-server";
import { isSameRequestOrigin, readBoundedBody } from "@/lib/bounded-request";
import { getRosterScreenshotQuota } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { withRouteContext } from "@/lib/with-request-context";
import { ProductEvents } from "@/lib/observability/events";
import { captureServerEvent } from "@/lib/observability/server";
import { rosterQuotaSummary } from "@/lib/roster-quota-summary";
import { canUploadRosterFor } from "@/lib/roster-upload-access";
import type { RosterUploadReview } from "@/lib/roster-review";
import { diagnosticOffer } from "@/lib/roster-diagnostic-offer";
import { diagnosticBucketConfigured } from "@/lib/roster-diagnostic-bucket";
import type { DiagnosticOffer } from "@/lib/roster-diagnostics";
import { revalidatePath } from "next/cache";
import { clearCache } from "@/lib/cache";
import { resolveRosterAscensionUpdate } from "@cerebro/core/domain/roster-ascension-state";

export const maxDuration = 60; // Allow 60 seconds for processing

export const POST = withRouteContext(async (req: NextRequest) => {
  let reservationId: string | null = null;
  let retryOnFailure = false;
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isSameRequestOrigin(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });

    const account = await prisma.account.findFirst({
      where: { userId: session.user.id, provider: "discord" },
    });

    if (!account?.providerAccountId) {
      return NextResponse.json({ error: "Discord account not found" }, { status: 404 });
    }

    const player = await getUserPlayerWithAlliance();

    if (!player) {
      return NextResponse.json({ error: "Player profile not found" }, { status: 404 });
    }

    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.startsWith("multipart/form-data;")) {
      return NextResponse.json({ error: "Choose screenshot files." }, { status: 415 });
    }
    let formData: FormData;
    try {
      const body = await readBoundedBody(req, 64 * 1024 * 1024);
      formData = await new Response(body, { headers: { "content-type": contentType } }).formData();
    } catch (error) {
      if (error instanceof RangeError) return NextResponse.json({ error: "Upload fewer screenshots at once (64 MB maximum)." }, { status: 413 });
      return NextResponse.json({ error: "Could not read the upload. Select your screenshots again." }, { status: 400 });
    }
    const mode = formData.get("mode") as string || "grid-view"; // Default to old 'grid-view'
    const stars = parseInt(formData.get("stars") as string);
    const rank = parseInt(formData.get("rank") as string);
    const ascendedInput = formData.get("isAscended"), levelInput = formData.get("ascensionLevel");
    if (ascendedInput !== null && ascendedInput !== "true" && ascendedInput !== "false") return NextResponse.json({ error: "Invalid ascended status" }, { status: 400 });
    const ascension = resolveRosterAscensionUpdate({ ...(ascendedInput !== null ? { isAscended: ascendedInput === "true" } : {}), ...(levelInput !== null && levelInput !== "" ? { ascensionLevel: Number(levelInput) } : {}) });
    if (!ascension.ok) return NextResponse.json({ error: ascension.message }, { status: 400 });
    const { isAscended, ascensionLevel } = ascension.value;
    const files = formData.getAll("images");
    const targetPlayerIdRaw = formData.get("targetPlayerId") as string | null;

    if (files.length === 0 || !files.every((file): file is File => file instanceof File)) {
      return NextResponse.json({ error: "No images provided" }, { status: 400 });
    }
    if (mode !== "grid-view" && mode !== "stats-view") {
      return NextResponse.json({ error: "Choose Battlegrounds or Champions view." }, { status: 400 });
    }

    if (mode === 'grid-view' && (isNaN(stars) || isNaN(rank))) {
        return NextResponse.json({ error: "Invalid stars or rank for Grid View" }, { status: 400 });
    }

    // Resolve effective player — officer/admin may upload on behalf of another player
    let effectivePlayerId = player.id;
    let effectiveAllianceId = player.allianceId;
    if (targetPlayerIdRaw && targetPlayerIdRaw !== player.id) {
      const targetPlayer = await prisma.player.findUnique({
        where: { id: targetPlayerIdRaw },
        select: { id: true, allianceId: true, ingameName: true },
      });
      if (!targetPlayer) {
        return NextResponse.json({ error: "Target player not found" }, { status: 404 });
      }
      if (!canUploadRosterFor(player, targetPlayer)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
      }
      logger.info(
        {
          actor: player.id,
          actorName: player.ingameName,
          target: targetPlayer.id,
          targetName: targetPlayer.ingameName,
          action: "upload",
          mode,
          fileCount: files.length,
        },
        "Officer/admin roster screenshot upload"
      );
      effectivePlayerId = targetPlayerIdRaw;
      effectiveAllianceId = targetPlayer.allianceId;
    }

    // Validate the entire selection before spending quota or sending any file to OCR.
    for (const [index, file] of files.entries()) {
      const issue = file.size > 16 * 1024 * 1024
        ? "Use a screenshot under 16 MB."
        : await inspectRosterScreenshot(Buffer.from(await file.arrayBuffer()));
      if (issue) return NextResponse.json({
        reason: "screenshot_preflight",
        error: `Image ${index + 1}: ${issue} No screenshots were counted.`,
      }, { status: 422 });
    }

    const actor = {
      playerId: player.id, botUserId: player.botUserId,
      discordId: account.providerAccountId, allianceId: player.allianceId,
    };
    // Use the same transaction lock as relic scans. Reserve first so simultaneous
    // tabs cannot both spend the final screenshot or the monthly retry.
    const { quota, eventId } = await prisma.$transaction(async tx => {
      const identity = actor.botUserId || actor.discordId;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(718264, hashtext(${identity}))`;
      const quota = await getRosterScreenshotQuota(actor, files.length, { prisma: tx, webRoster: true });
      if (!quota.allowed) return { quota, eventId: null };
      const event = await tx.rosterUploadEvent.create({
        data: {
          source: "web", mode, status: "processing", fileCount: files.length,
          actorPlayerId: player.id, actorBotUserId: player.botUserId, discordUserId: actor.discordId,
          allianceId: effectiveAllianceId, targetPlayerId: effectivePlayerId,
        },
        select: { id: true },
      });
      return { quota, eventId: event.id };
    });

    const uploadMode = mode === "stats-view" ? "stats-view" : "grid-view";
    const trackUpload = (
      event: typeof ProductEvents.rosterScreenshotQuotaRejected | typeof ProductEvents.rosterUploadCompleted,
      properties: Record<string, number>,
    ) => {
      try {
        captureServerEvent(event, {
          source: "roster_screenshots",
          upload_mode: uploadMode,
          requested: files.length,
          on_behalf: effectivePlayerId !== player.id,
          ...properties,
        }, { distinctId: session.user.id });
      } catch {
        logger.warn({ event }, "Could not capture roster upload metrics");
      }
    };

    if (!eventId) {
      trackUpload(ProductEvents.rosterScreenshotQuotaRejected, { remaining: quota.remaining });
      return NextResponse.json(
        {
          error: `You have used ${quota.used}/${quota.limit} screenshots this month. This batch has ${quota.requested} screenshots.`,
          ...rosterQuotaSummary(quota),
          requested: quota.requested,
          reason: quota.reason,
        },
        { status: 403 }
      );
    }

    reservationId = eventId;
    retryOnFailure = !quota.unlimitedReason;
    logger.info({
        playerId: effectivePlayerId,
        mode,
        stars,
        rank,
        isAscended,
        ascensionLevel,
        fileCount: files.length,
    }, "Starting roster update via screenshot upload");

    const startTime = Date.now();
    let totalCount = 0;
    let successfulFiles = 0;
    const errors: string[] = [];
    const failureReasons: ("no_champions" | "processing_error")[] = [];
    const noChampions = mode === "stats-view"
      ? "No champions recognized. Open Battlegrounds → Deck, clear the deck and capture the full grid with stats visible. For My Champions, switch to Champions View."
      : "No champions recognized. Use an uncropped My Champions screenshot with names visible. For a battle deck, switch to Battlegrounds View.";

    const allAdded = [];
    const diagnostics: DiagnosticOffer[] = [];
    const review: RosterUploadReview = { playerId: effectivePlayerId, slots: [], choices: [] };

    for (const [index, file] of files.entries()) {
      const image = `Image ${index + 1}`;
      let buffer: Buffer | undefined;
      let reason: DiagnosticOffer["reason"] | undefined;
      try {
        const fileStartTime = Date.now();
        buffer = Buffer.from(await file.arrayBuffer());
        
        logger.info({ playerId: effectivePlayerId, index, fileSize: buffer.length }, "Processing roster screenshot");

        // Call the core processing logic
        let result;

        if (mode === 'stats-view') {
             result = await processBGViewScreenshot(
                buffer,
                false, // debugMode
                effectivePlayerId
             );
        } else {
             result = await processRosterScreenshot(
                buffer,
                stars,
                rank,
                isAscended,
                ascensionLevel,
                false, // debugMode
                effectivePlayerId
             );
        }

        if ("review" in result && result.review) {
          if (result.review.slots.length) reason = "review";
          review.choices = result.review.choices;
          review.slots.push(...result.review.slots.map(slot => ({ ...slot, imageIndex: index })));
        }
        const added = "champions" in result ? result.champions.flat() : [];
        if (!added.length) {
          reason = "empty";
          failureReasons.push("no_champions");
          errors.push(`${image}: ${noChampions}`);
          continue;
        }
        totalCount += added.length;
        retryOnFailure = false;
        allAdded.push(...added);
        successfulFiles++;
        if ("errors" in result && result.errors?.length) {
          reason ??= "skipped";
          errors.push(...result.errors.map(error => `${image}: ${error}`));
        }
        logger.info({ playerId: effectivePlayerId, index, addedCount: added.length, duration: Date.now() - fileStartTime }, "Successfully processed roster screenshot");
      } catch (err: unknown) {
        // Battlegrounds and My Champions use different OCR processors.
        const noText = err instanceof Error && (
          err.message === "No text detected in image" || err.message === "Could not detect any text in the image."
        );
        reason = noText ? "empty" : "interrupted";
        failureReasons.push(noText ? "no_champions" : "processing_error");
        if (!noText) logger.error({ error: err, playerId: effectivePlayerId, index }, "Error processing roster screenshot");
        errors.push(`${image}: ${noText ? noChampions : "Processing was interrupted. Check your roster before retrying this screenshot."}`);
      } finally {
        if (reason && buffer && mode === "stats-view" && effectivePlayerId === player.id && diagnosticBucketConfigured()) {
          const offer = diagnosticOffer(player.id, eventId, index, reason, buffer);
          if (offer) diagnostics.push(offer);
        }
      }
    }

    const duration = Date.now() - startTime;
    logger.info({
        playerId: effectivePlayerId,
        totalAdded: totalCount,
        errorCount: errors.length,
        duration
    }, "Completed roster update request");

    const likelySlots = review.slots.filter(slot => slot.confidence === "likely").length;
    const uncertainSlots = review.slots.length - likelySlots;
    const retryEligible = totalCount === 0 && !quota.unlimitedReason;
    await prisma.rosterUploadEvent.update({
      where: { id: eventId },
      data: {
        status: !totalCount ? "failed" : errors.length || likelySlots ? "partial" : "success",
        visionRequestCount: files.length,
        processedChampionCount: totalCount,
        successCount: successfulFiles,
        errorCount: errors.length,
        durationMs: duration,
        errorMessages: errors.slice(0, 20).map(error => error.slice(0, 1000)),
        metadata: {
            likelySlots,
            uncertainSlots,
            failureReasons,
            retryEligible,
            targetChanged: effectivePlayerId !== player.id,
            stars: Number.isNaN(stars) ? null : stars,
            rank: Number.isNaN(rank) ? null : rank,
            isAscended,
            ascensionLevel,
        },
      },
    });

    reservationId = null;
    trackUpload(ProductEvents.rosterUploadCompleted, {
      likely_slots: likelySlots,
      uncertain_slots: uncertainSlots,
      processed_files: successfulFiles,
      champion_count: totalCount,
      error_count: errors.length,
    });

    // Invalidate caches
    revalidatePath("/profile/roster");
    revalidatePath("/champions");
    if (effectivePlayerId !== player.id) {
        revalidatePath(`/player/${effectivePlayerId}/roster`);
    }
    if (player.allianceId) clearCache(`alliance-members-${player.allianceId}`);

    const updatedQuota = retryEligible
      ? rosterQuotaSummary(await getRosterScreenshotQuota(actor, 0, { prisma, webRoster: true }))
      : undefined;
    return NextResponse.json({
      count: totalCount, added: allAdded, errors, quota: updatedQuota,
      review: review.slots.length ? review : undefined,
      diagnostics: diagnostics.length ? diagnostics : undefined,
    }, { headers: { "Cache-Control": "no-store" } });

  } catch (err: unknown) {
    if (reservationId) {
      // An interrupted final write can have committed. Never downgrade a completed event.
      await prisma.rosterUploadEvent.updateMany({
        where: { id: reservationId, status: "processing" },
        data: {
          status: "failed", errorCount: 1,
          metadata: { retryEligible: retryOnFailure, failureReasons: ["processing_error"] },
        },
      }).catch(error => logger.error({ error }, "Could not close roster upload reservation"));
    }
    logger.error({ error: err }, "API Error");
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
});

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { isSameRequestOrigin, readBoundedBody } from "@/lib/bounded-request";
import { prisma } from "@/lib/prisma";
import { matchesDiagnosticOffer } from "@/lib/roster-diagnostic-offer";
import { diagnosticConsent } from "@/lib/roster-diagnostics";
import { diagnosticBucketConfigured } from "@/lib/roster-diagnostic-bucket";
import { saveDiagnostic } from "@/lib/roster-diagnostic-storage";
import { ROSTER_IMAGE_MAX_PIXELS } from "@/lib/roster-image-quality";
import { withRouteContext } from "@/lib/with-request-context";

const offerSchema = z.object({
  uploadId: z.string().min(1).max(64),
  imageIndex: z.number().int().min(0).max(2147483647),
  reason: z.enum(["empty", "review", "skipped", "interrupted"]),
  signature: z.string().length(43),
});
const reject = (status: number) => new NextResponse(null, { status });

export const POST = withRouteContext(async (req: NextRequest) => {
  if (!isSameRequestOrigin(req)) return reject(403);
  const player = await getUserPlayerWithAlliance();
  if (!player) return reject(401);
  if (req.headers.get("x-roster-consent") !== diagnosticConsent) return reject(400);
  if (!diagnosticBucketConfigured()) return reject(503);
  let offer;
  let bytes: Buffer;
  try {
    offer = offerSchema.parse(JSON.parse(req.headers.get("x-roster-offer") ?? "null"));
    bytes = Buffer.from(await readBoundedBody(req, 16 * 1024 * 1024));
  } catch (error) {
    return reject(error instanceof RangeError ? 413 : 400);
  }
  if (!matchesDiagnosticOffer(player.id, offer, bytes)) return reject(403);
  const { uploadId, imageIndex, reason } = offer;
  const feedback = z.enum(["false_alarm", "missed_card", "incorrect"]).safeParse(req.headers.get("x-roster-feedback"));
  const upload = await prisma.rosterUploadEvent.findFirst({
    where: {
      id: uploadId, source: "web", mode: "stats-view", actorPlayerId: player.id, targetPlayerId: player.id,
      status: { in: ["success", "partial", "failed"] }, fileCount: { gt: imageIndex },
      createdAt: { gt: new Date(Date.now() - 30 * 60_000) },
    },
    select: { id: true },
  });
  if (!upload) return reject(410);

  // The ticket already binds the exact preflighted bytes. Strip metadata and
  // preserve the decoded pixels without another lossy JPEG encoding.
  let image: Buffer;
  try {
    image = await sharp(bytes, { limitInputPixels: ROSTER_IMAGE_MAX_PIXELS })
      .webp({ lossless: true, effort: 1 }).toBuffer();
  } catch {
    return reject(422);
  }
  if (image.length > 8 * 1024 * 1024) return reject(413);
  try {
    const saved = await saveDiagnostic({
      ownerId: player.id, uploadId, imageIndex, reason: feedback.success ? feedback.data : reason,
    }, image);
    return new NextResponse(null, { status: saved ? 201 : 409 });
  } catch {
    // Keep storage request details out of exception reporting.
    return reject(503);
  }
});

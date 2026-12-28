import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { getPersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { isSameRequestOrigin, readBoundedBody } from "@/lib/bounded-request";
import { readMasteryScreenshot } from "@/lib/masteries/screenshot";
import { prisma } from "@/lib/prisma";
import { withRouteContext } from "@/lib/with-request-context";

const fileLimit = 8 * 1024 * 1024;
const bodyLimit = fileLimit + 64 * 1024;
const pixelLimit = 24_000_000;
let activeScans = 0;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Only generate a review preview. Saving uses the same validated preset API as manual entry.
export const POST = withRouteContext(async (request: NextRequest) => {
  const player = await getUserPlayerWithAlliance();
  if (!player) return json({ error: "Sign in and select a profile." }, 401);
  if (!isSameRequestOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data;")) return json({ error: "Screenshot upload required." }, 415);
  const access = await getPersonalScreenshotAccess(prisma, {
    playerId: player.id, botUserId: player.botUserId, discordId: player.discordId,
  });
  if (access.kind !== "subscription" && access.kind !== "grace") {
    return json({ error: "Screenshot import requires an active personal subscription. Refresh to see plans." }, 403);
  }

  let form: FormData;
  try {
    const bytes = await readBoundedBody(request, bodyLimit);
    form = await new Response(bytes, { headers: { "content-type": contentType } }).formData();
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Choose an image up to 8 MB." }, 413);
    return json({ error: "Invalid screenshot upload." }, 400);
  }
  const file = form.get("image");
  if (form.getAll("playerId").length !== 1 || [...form.keys()].length !== 2 ||
    !(file instanceof File) || !file.size) return json({ error: "Choose one screenshot per import." }, 400);
  if (form.get("playerId") !== player.id) return json({ error: "Your active profile changed. Refresh first." }, 409);
  if (file.size > fileLimit) return json({ error: "Choose an image up to 8 MB." }, 413);

  // Bound simultaneous full-size decodes in this worker, including across different accounts.
  if (activeScans >= 2) return json({ error: "The scanner is busy. Try again in a moment." }, 429);
  activeScans++;
  try {
    const image = Buffer.from(await file.arrayBuffer());
    const meta = await sharp(image, { limitInputPixels: pixelLimit }).metadata();
    const { width, height } = meta.autoOrient;
    if (!["png", "jpeg", "webp"].includes(meta.format) || (meta.pages ?? 1) !== 1 ||
        width < 500 || height < 250 || width <= height || width * height > pixelLimit) {
      return json({ error: "Use a landscape PNG, JPEG or WebP screenshot of one mastery tree." }, 422);
    }
    const preview = await readMasteryScreenshot(image);
    if (!preview || !Object.keys(preview.ranks).length) {
      return json({ error: "No ranks recognized. Try a full screenshot of one mastery tree." }, 422);
    }
    return json(preview);
  } catch {
    return json({ error: "This screenshot could not be read. Try a smaller or clearer image." }, 422);
  } finally {
    activeScans--;
  }
});

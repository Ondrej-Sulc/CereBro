import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { WarDefenseScreenshotReadError } from "@cerebro/core/services/warDefenseScreenshotService";
import { allianceFundingCohort } from "@/lib/alliance-funding-metrics";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { isSameRequestOrigin, readBoundedBody } from "@/lib/bounded-request";
import logger from "@/lib/logger";
import { ProductEvents, type ProductEventName } from "@/lib/observability/events";
import { captureServerEvent } from "@/lib/observability/server";
import { prisma } from "@/lib/prisma";
import { WAR_DEFENSE_SCREENSHOT_LIMIT, WAR_DEFENSE_UPLOAD_BYTES, WAR_DEFENSE_IMAGE_BYTES, type WarDefenseImportMode } from "@/lib/war-defense-import";
import {
  checkImportTarget, previewWarDefenseImport, saveWarDefenseImport, startWarDefenseImportTrial, WarDefenseImportError,
} from "@/lib/war-defense-import-server";
import { withRouteContext } from "@/lib/with-request-context";

export const runtime = "nodejs";
export const maxDuration = 60;

const selectionSchema = z.object({
  profileId: z.string().min(1),
  selections: z.array(z.object({
    node: z.number().int().positive(),
    defenderId: z.number().int().positive(),
    expectedDefenderId: z.number().int().positive().nullable(),
  })).min(1).max(50),
});

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof WarDefenseImportError) return json({ error: error.message }, error.status);
  if (error instanceof WarDefenseScreenshotReadError) return json({ error: error.message }, 422);
  if (error instanceof RangeError) return json({ error: "The upload is too large." }, 413);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Check the selected nodes and defenders." }, 400);
  logger.error({ error }, "War defender screenshot import failed");
  return json({ error: "Could not complete the defender import. Try again shortly." }, 500);
}

type ImportMetrics = {
  alliance_id?: string;
  access_mode?: WarDefenseImportMode;
  free_war_started?: boolean;
  screenshot_count?: number;
  detected_node_count?: number;
  review_node_count?: number;
  missing_node_count?: number;
  unread_badge_count?: number;
  unavailable_portrait_count?: number;
  selected_node_count?: number;
  changed_node_count?: number;
  trial_funding_eligible?: boolean;
};

function withImportMetrics(
  event: ProductEventName,
  handler: (req: NextRequest, metrics: ImportMetrics) => Promise<Response>,
) {
  return withRouteContext(async (req: NextRequest) => {
    const started = Date.now();
    const metrics: ImportMetrics = {};
    let response: Response;
    try {
      response = await handler(req, metrics);
    } catch (error) {
      response = failure(error);
    }

    if (metrics.alliance_id || response.status >= 500) {
      try {
        captureServerEvent(event, {
          ...metrics,
          ...(response.ok && metrics.changed_node_count && metrics.alliance_id
            ? { alliance_cohort: allianceFundingCohort(metrics.alliance_id) } : {}),
          status: response.status,
          outcome: response.ok ? "success" : "failure",
          duration_ms: Date.now() - started,
        });
      } catch (error) {
        logger.warn({ error }, "Could not capture defender import metrics");
      }
    }
    return response;
  });
}

async function getTarget(req: NextRequest) {
  const actor = await getUserPlayerWithAlliance();
  if (!actor) throw new WarDefenseImportError("Sign in and select a game profile first.", 401);
  if (!isSameRequestOrigin(req)) throw new WarDefenseImportError("Invalid request origin.", 403);
  const params = req.nextUrl.searchParams;
  const warId = params.get("warId");
  const group = params.get("battlegroup");
  if (!warId || !group || !/^[1-3]$/.test(group)) {
    throw new WarDefenseImportError("Choose a war and battlegroup.", 400);
  }
  const access = await checkImportTarget(prisma, actor, warId);
  return { actor, access, target: { warId, battlegroup: Number(group) } };
}

export const POST = withImportMetrics(ProductEvents.warDefenderImportScanFinished, async (req, metrics) => {
  const { actor, access, target } = await getTarget(req);
  metrics.alliance_id = access.allianceId;
  metrics.access_mode = access.mode;
  const contentType = req.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) {
    return json({ error: "Choose screenshots to upload." }, 415);
  }

  const bytes = await readBoundedBody(req, WAR_DEFENSE_UPLOAD_BYTES);
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { "content-type": contentType } }).formData();
  } catch {
    return json({ error: "The screenshot upload could not be read." }, 400);
  }
  const files = form.getAll("image");
  if (!files.length || files.length > WAR_DEFENSE_SCREENSHOT_LIMIT || files.some(file => !(file instanceof File))) {
    return json({ error: `Choose 1 to ${WAR_DEFENSE_SCREENSHOT_LIMIT} screenshots.` }, 400);
  }
  metrics.screenshot_count = files.length;

  const images = [];
  for (const [index, file] of (files as File[]).entries()) {
    if (file.size > WAR_DEFENSE_IMAGE_BYTES) return json({ error: `Screenshot ${index + 1} exceeds 12 MB.` }, 413);
    const buffer = Buffer.from(await file.arrayBuffer());
    try {
      const meta = await sharp(buffer, { limitInputPixels: 24_000_000 }).metadata();
      const { width, height } = meta.autoOrient ?? meta;
      if (!width || !height || width < 720 || height < 300 || width <= height
        || !["png", "jpeg", "webp"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1) {
        throw new Error("Unsupported screenshot format");
      }
    } catch {
      return json({ error: `Screenshot ${index + 1} must be a landscape PNG, JPEG, or WebP of the war map.` }, 422);
    }
    images.push(buffer);
  }
  const preview = await previewWarDefenseImport(actor, target, images);
  metrics.detected_node_count = preview.rows.length;
  metrics.review_node_count = preview.rows.filter(row => row.review).length;
  metrics.missing_node_count = preview.missingCount;
  metrics.unread_badge_count = preview.unreadCount;
  metrics.unavailable_portrait_count = preview.unavailablePortraits;
  if (access.mode === "trial_available" && preview.rows.length) {
    const trial = await startWarDefenseImportTrial(actor, target.warId);
    metrics.access_mode = trial.mode;
    metrics.free_war_started = trial.started;
    if (trial.started) revalidatePath(`/planning/${target.warId}`);
  }
  return json(preview);
});

export const PUT = withImportMetrics(ProductEvents.warDefenderImportSaveFinished, async (req, metrics) => {
  const { actor, access, target } = await getTarget(req);
  metrics.alliance_id = access.allianceId;
  metrics.access_mode = access.mode;
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "The defender selections must be sent as JSON." }, 415);
  }
  const bytes = await readBoundedBody(req, 32 * 1024);
  const { profileId, selections } = selectionSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  if (profileId !== actor.id) return json({ error: "Your active profile changed. Scan again before saving." }, 409);
  metrics.selected_node_count = selections.length;

  const { mode, ...result } = await saveWarDefenseImport(actor, target, selections);
  metrics.access_mode = mode;
  metrics.changed_node_count = result.changed;
  if (mode === "trial_active" && result.changed > 0) metrics.trial_funding_eligible = !!result.trialFunding;
  revalidatePath(`/planning/${target.warId}`);
  return json(result);
});

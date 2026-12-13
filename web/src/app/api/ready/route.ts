import { get } from "node:http";
import logger from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Warm the actual route bundles in this Next process. No caller-supplied host,
// credentials or redirects, and no dependency on the private artwork service.
const paths = ["/api/champions", "/champions", "/crystals", "/crystals/compare", "/relics", "/"];
let completed = 0;
let running = false;
let retryAt = 0;

function warmRoute(port: number, path: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const request = get({ hostname: "127.0.0.1", port, path, signal }, response => {
      response.once("error", reject);
      response.once("end", () => {
        if (response.statusCode === 200 && response.complete) resolve();
        else reject(new Error("Unexpected warm-up response", { cause: response.statusCode }));
      });
      // Discard the body as it arrives, including the large champion catalog.
      response.resume();
    });
    request.once("error", reject);
  });
}

async function warmWebsite() {
  running = true;
  const start = Date.now();
  try {
    const port = Number(process.env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Missing website port");
    const deadline = AbortSignal.timeout(60_000);
    while (completed < paths.length) {
      const path = paths[completed];
      const started = Date.now();
      await warmRoute(port, path, AbortSignal.any([deadline, AbortSignal.timeout(15_000)]));
      completed++;
      logger.info({ path, durationMs: Date.now() - started }, "Website route warmed");
    }
    logger.info({ durationMs: Date.now() - start }, "Website warm-up complete");
  } catch (error) {
    retryAt = Date.now() + 5_000;
    logger.warn({
      path: paths[completed], durationMs: Date.now() - start,
      status: error instanceof Error && typeof error.cause === "number" ? error.cause : undefined,
      reason: error instanceof Error ? error.name : "unknown",
    }, "Website warm-up failed");
  } finally {
    running = false;
  }
}

export function GET() {
  if (process.env.WEBSITE_WARMUP === "1" && completed < paths.length) {
    // A health probe may disconnect or be retried while the pass is running.
    // The persistent Next process owns the work, independent of that request.
    if (!running && Date.now() >= retryAt) void warmWebsite();
    return new Response("warming", {
      status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "1" },
    });
  }
  return new Response("ready", { headers: { "Cache-Control": "no-store" } });
}

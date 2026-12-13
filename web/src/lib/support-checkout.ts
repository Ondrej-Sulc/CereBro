import { ProductEvents } from "@/lib/observability/events";
import { captureServerEvent } from "@/lib/observability/server";
import logger from "@/lib/logger";

export const ROSTER_CHECKOUT_SOURCE = "roster_screenshots";
export const ALLIANCE_CHECKOUT_SOURCE = "alliance_support";

export function trackSupportCheckout(
  source: typeof ROSTER_CHECKOUT_SOURCE | typeof ALLIANCE_CHECKOUT_SOURCE,
  stage: "started" | "confirmed",
  mode: "payment" | "subscription",
  userId: string,
) {
  try {
    captureServerEvent(
      stage === "started" ? ProductEvents.supportCheckoutStarted : ProductEvents.supportWebhookCompleted,
      { source, mode },
      { distinctId: userId },
    );
  } catch {
    // Telemetry must not interrupt a checkout or trigger a webhook retry.
    logger.warn({ source, stage }, "Could not capture support checkout event");
  }
}

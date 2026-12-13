import { ProductEvents } from "@/lib/observability/events";
import { captureServerEvent } from "@/lib/observability/server";
import logger from "@/lib/logger";

export const ROSTER_CHECKOUT_SOURCE = "roster_screenshots";

export function trackRosterCheckout(
  stage: "started" | "confirmed",
  mode: "payment" | "subscription",
  userId: string,
) {
  try {
    captureServerEvent(
      stage === "started" ? ProductEvents.supportCheckoutStarted : ProductEvents.supportWebhookCompleted,
      { source: ROSTER_CHECKOUT_SOURCE, mode },
      { distinctId: userId },
    );
  } catch {
    // Telemetry must not interrupt a checkout or trigger a webhook retry.
    logger.warn({ stage }, "Could not capture roster checkout event");
  }
}

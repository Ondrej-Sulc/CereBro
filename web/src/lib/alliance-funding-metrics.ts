import { createHash } from "node:crypto";
import { ProductEvents } from "@/lib/observability/events";
import { captureServerEvent } from "@/lib/observability/server";
import { ALLIANCE_CHECKOUT_SOURCE } from "@/lib/support-checkout";

// A stable grouping key across different planners and contributors. No payment,
// profile or war identifiers are needed to follow an alliance over time.
export function allianceFundingCohort(allianceId: string) {
  return createHash("sha256").update(`cerebro:alliance-funding:v1:${allianceId}`).digest("hex");
}

export function trackStandardWarCreated(allianceId: string) {
  try {
    captureServerEvent(ProductEvents.warPlanCreated, {
      map_type: "STANDARD", alliance_cohort: allianceFundingCohort(allianceId),
    });
  } catch {
    // A committed plan must still open when analytics is unavailable.
  }
}

// Only call after a signed payment's first successful settlement. Older checkouts
// have no verified target. A player's current membership cannot reconstruct it.
export function trackAllianceFunding(metadata: Record<string, string>, kind: "one_time" | "sponsorship" | "renewal") {
  const cohort = metadata.allianceCohort;
  if (metadata.source !== ALLIANCE_CHECKOUT_SOURCE || !cohort || !/^[a-f0-9]{64}$/.test(cohort)) return;
  try {
    captureServerEvent(ProductEvents.allianceFundingConfirmed, {
      source: ALLIANCE_CHECKOUT_SOURCE, alliance_cohort: cohort, funding_kind: kind, $process_person_profile: false,
    }, { distinctId: `alliance-funding:${cohort}` });
  } catch {
    // Analytics must not cause payment retries.
  }
}

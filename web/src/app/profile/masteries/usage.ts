import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";

// Keep names, screenshots, ranks and profile details out of the event payload.
type MasteryEvent =
  | [typeof ProductEvents.masteryScanFinished, { screenshot_count: number; accepted_tree_count: number; outcome: "success" | "partial" | "failure" }]
  | [typeof ProductEvents.masteryImportApplied, { tree_count: number }]
  | [typeof ProductEvents.masterySetupSaved, { operation: "create" | "update" }];

export function trackMastery(...[event, properties]: MasteryEvent) {
  try {
    captureClientEvent(event, properties);
  } catch {
    // A telemetry failure must never interrupt a scan or imply a save failed.
  }
}

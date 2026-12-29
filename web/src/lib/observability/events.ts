export const ObservabilityEvents = {
  clientEvent: "web_client_event",
  deploymentMismatchReloaded: "web_deployment_mismatch_reloaded",
  serverOperationCompleted: "web_server_operation_completed",
} as const;

export const ProductEvents = {
  allianceJoinRequested: "alliance_join_requested",
  allianceSupportLinkCopied: "alliance_support_link_copied",
  allianceCheckoutClicked: "alliance_checkout_clicked",
  allianceFundingConfirmed: "alliance_funding_confirmed",
  masteryScanFinished: "mastery_scan_finished",
  masteryImportApplied: "mastery_import_applied",
  masterySetupSaved: "mastery_setup_saved",
  questCounterSaved: "quest_counter_saved",
  questPlanViewed: "quest_plan_viewed",
  rosterScreenshotLimitViewed: "roster_screenshot_limit_viewed",
  rosterScreenshotQuotaRejected: "roster_screenshot_quota_rejected",
  rosterScreenshotCheckoutClicked: "roster_screenshot_checkout_clicked",
  rosterScreenshotUploadResumed: "roster_screenshot_upload_resumed",
  rosterUploadCompleted: "roster_upload_completed",
  rosterSlotReviewed: "roster_slot_reviewed",
  supportCheckoutStarted: "support_checkout_started",
  supportWebhookCompleted: "support_webhook_completed",
  warDefenderImportScanFinished: "war_defender_import_scan_finished",
  warDefenderImportSaveFinished: "war_defender_import_save_finished",
  warDefenderImportTrialFundingShown: "war_defender_import_trial_funding_shown",
  warDefenderImportUnlockOpened: "war_defender_import_unlock_opened",
  warDefenderImportSupportClicked: "war_defender_import_support_clicked",
  warFightUpdated: "war_fight_updated",
  warPlanCreated: "war_plan_created",
  warPlanDistributed: "war_plan_distributed",
} as const;

export type ObservabilityEventName =
  (typeof ObservabilityEvents)[keyof typeof ObservabilityEvents];

export type ProductEventName =
  (typeof ProductEvents)[keyof typeof ProductEvents];

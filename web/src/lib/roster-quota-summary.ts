import {
  PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR,
  type RosterScreenshotQuotaResult,
} from "@cerebro/core/services/rosterScreenshotQuotaService";
import { checkoutPreviewOnly, supportTopUpMinor } from "./support-pricing";

// Keep the price shown by the upload form and the charge validated at checkout identical.
export function rosterLifetimeCheckoutMinor(personalLifetimeMinor: number): number | null {
  return supportTopUpMinor(personalLifetimeMinor, PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR);
}

export function rosterQuotaSummary(quota: RosterScreenshotQuotaResult) {
  // Only expose progress toward the goal. Higher totals and other members' support stay private.
  const personalLifetimeMinor = Math.min(quota.personalLifetimeMinor, PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR);
  return {
    limit: quota.limit,
    used: quota.used,
    remaining: quota.remaining,
    resetAt: quota.resetAt,
    supportUrl: quota.supportUrl,
    unlimitedReason: quota.unlimitedReason,
    personalLifetimeMinor,
    lifetimeThresholdMinor: PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR,
    checkoutPreviewOnly: checkoutPreviewOnly(),
    lifetimeCheckoutMinor: quota.unlimitedReason ? null : rosterLifetimeCheckoutMinor(personalLifetimeMinor),
  };
}

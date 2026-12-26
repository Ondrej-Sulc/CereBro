import type { RosterScreenshotQuotaResult } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { checkoutPreviewOnly, supportTopUpMinor } from "./support-pricing";

// Only advertise the inline €5 plan when checkout supports that exact price.
export function rosterSubscriptionCheckoutAvailable(): boolean {
  return supportTopUpMinor(0, 500) === 500;
}

export function rosterQuotaSummary(quota: RosterScreenshotQuotaResult) {
  return {
    limit: quota.limit,
    used: quota.used,
    remaining: quota.remaining,
    resetAt: quota.resetAt,
    supportUrl: quota.supportUrl,
    unlimitedReason: quota.unlimitedReason,
    graceExpiresAt: quota.graceExpiresAt,
    checkoutPreviewOnly: checkoutPreviewOnly(),
    subscriptionCheckoutAvailable: !quota.unlimitedReason && rosterSubscriptionCheckoutAvailable(),
  };
}

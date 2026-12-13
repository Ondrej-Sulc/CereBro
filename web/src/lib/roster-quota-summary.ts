import {
  PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR,
  type RosterScreenshotQuotaResult,
} from "@cerebro/core/services/rosterScreenshotQuotaService";
import { isBetaEnvironment } from "./deployment-tier";

// A production Next build can also run on beta. Only allow Stripe test keys there.
export function rosterCheckoutPreviewOnly() {
  return (isBetaEnvironment() || process.env.NEXT_PUBLIC_DEPLOYMENT_TIER === "beta") &&
    !/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

// Keep the price shown by the upload form and the charge validated at checkout identical.
export function rosterLifetimeCheckoutMinor(personalLifetimeMinor: number): number | null {
  if ((process.env.STRIPE_SUPPORT_CURRENCY || "eur").toLowerCase() !== "eur") return null;
  if (!Number.isSafeInteger(personalLifetimeMinor) || personalLifetimeMinor < 0) return null;
  const remaining = PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR - personalLifetimeMinor;
  if (remaining <= 0) return null;

  const minimum = Number(process.env.STRIPE_SUPPORT_MIN_AMOUNT || 5);
  const maximum = Number(process.env.STRIPE_SUPPORT_MAX_AMOUNT || 1000);
  // Unsupported configuration falls back to the standard support page.
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0) return null;
  const amount = Math.max(remaining, Math.round(minimum * 100));
  if (amount / 100 < minimum || amount / 100 > maximum || amount > PERSONAL_LIFETIME_UNLOCK_THRESHOLD_MINOR) {
    return null;
  }
  return amount;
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
    checkoutPreviewOnly: rosterCheckoutPreviewOnly(),
    lifetimeCheckoutMinor: quota.unlimitedReason ? null : rosterLifetimeCheckoutMinor(personalLifetimeMinor),
  };
}

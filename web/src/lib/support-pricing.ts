import { isBetaEnvironment } from "./deployment-tier";

// Beta also runs an optimized production Next.js build and may share live credentials.
export function checkoutPreviewOnly() {
  return (isBetaEnvironment() || process.env.NEXT_PUBLIC_DEPLOYMENT_TIER === "beta") &&
    !/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

// Quote the shortfall in cents. A configuration that cannot meet the goal in
// one EUR checkout should never produce a misleading purchase button.
export function supportTopUpMinor(funded: number, threshold: number): number | null {
  if ((process.env.STRIPE_SUPPORT_CURRENCY || "eur").toLowerCase() !== "eur") return null;
  if (!Number.isSafeInteger(funded) || funded < 0 || funded >= threshold) return null;
  const minimum = Number(process.env.STRIPE_SUPPORT_MIN_AMOUNT || 5);
  const maximum = Number(process.env.STRIPE_SUPPORT_MAX_AMOUNT || 1000);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0) return null;
  const amount = Math.max(threshold - funded, Math.round(minimum * 100));
  if (amount / 100 < minimum || amount / 100 > maximum || amount > threshold) return null;
  return amount;
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { allianceSupportPath } from "@/lib/alliance-support-path";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents, type ProductEventName } from "@/lib/observability/events";
import type { AllianceScreenshotUnlockStatus } from "@/lib/support-status";

const euros = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });
const eurosWithCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" });
export const formatFundingAmount = (minor: number) => (minor % 100 ? eurosWithCents : euros).format(minor / 100);
type Mode = "payment" | "subscription";
type Props = {
  allianceId: string;
  support: AllianceScreenshotUnlockStatus;
  location: "war_planner" | "shared_page";
};

function track(event: ProductEventName, allianceId: string, context = {}) {
  try {
    captureClientEvent(event, { alliance_id: allianceId, ...context });
  } catch {
    // Sharing and checkout must still work when analytics is unavailable.
  }
}

export function CopyFundingLink({ allianceId, location }: { allianceId: string; location: Props["location"] | "trial_save" }) {
  const compact = location === "trial_save";
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");

  async function copy() {
    const url = new URL(allianceSupportPath(allianceId), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManualLink("");
      setCopied(true);
      track(ProductEvents.allianceSupportLinkCopied, allianceId, { source: "alliance_support", location });
    } catch {
      setCopied(false);
      setManualLink(url);
    }
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-2 border-t border-slate-800 pt-4"}>
      <Button type="button" className="h-10 w-full gap-2" variant="outline" onClick={copy}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Alliance link copied" : compact ? "Copy funding link" : "Copy link for Discord"}</span>
      </Button>
      {manualLink && (
        <label className="block text-xs text-slate-300">
          Select and copy the link to share with your alliance.
          <input className="mt-1 h-10 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-sm" readOnly
            value={manualLink} onFocus={event => event.target.select()} />
        </label>
      )}
      {!compact && <p className="text-center text-xs text-slate-400">Only members signed in with an alliance profile can see the funding page.</p>}
    </div>
  );
}

function FundingActions({ allianceId, support, location }: Props) {
  const router = useRouter();
  const [opening, setOpening] = useState<Mode | null>(null);
  const [checkout, setCheckout] = useState<{ url: string; blocked: boolean } | null>(null);
  const [error, setError] = useState("");
  const [refreshing, startTransition] = useTransition();
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  const { oneTimeMinor, monthlyMinor, checkoutPreviewOnly } = support;

  useEffect(() => {
    if (opening || refreshing) return;
    // Refresh from the server after tabbing back from Stripe or a shared link.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [opening, refreshing, refresh]);

  async function openCheckout(mode: Mode) {
    const price = mode === "payment" ? oneTimeMinor : monthlyMinor;
    if (!price || opening || checkout || refreshing || checkoutPreviewOnly) return;
    setError("");
    setOpening(mode);
    track(ProductEvents.allianceCheckoutClicked, allianceId, { source: "alliance_support", location, mode });
    let tab: Window | null = null;
    try {
      tab = window.open("about:blank", "_blank");
      if (tab && !tab.closed) {
        tab.opener = null;
        tab.document.title = "Opening Stripe checkout…";
        tab.document.body.textContent = "Opening Stripe checkout…";
      }
      const response = await fetch("/api/support/checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "alliance_support", allianceId, mode,
          ...(mode === "payment" ? { amount: price / 100 } : { tierAmount: price / 100 }),
        }),
      });
      const data: { url?: string; error?: string } = await response.json();
      if (!response.ok) {
        tab?.close();
        setError(data.error || "Couldn’t open checkout. Please try again.");
        if (response.status === 409 || response.status === 403) refresh();
        return;
      }
      if (!data.url || new URL(data.url).origin !== "https://checkout.stripe.com") throw new Error();
      const blocked = !tab || tab.closed;
      if (tab && !blocked) tab.location.replace(data.url);
      setCheckout({ url: data.url, blocked });
    } catch {
      tab?.close();
      setError("Couldn’t open checkout. Please try again.");
    } finally {
      setOpening(null);
    }
  }

  return (
    <div className="space-y-3">
      {checkoutPreviewOnly ? (
        <p>Beta preview only. Live alliance checkout is disabled.</p>
      ) : checkout ? (
        <div className="space-y-2">
          <p role="status">
            {checkout.blocked ? "Your browser blocked the new tab. Use the link below." : "Checkout opened in a new tab."}
            {" "}If you paid, allow a moment for confirmation and check access before paying again.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <a href={checkout.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-300 underline underline-offset-4">
              Open Stripe checkout <ExternalLink aria-hidden="true" className="size-4" />
            </a>
            <Button type="button" variant="ghost" disabled={refreshing} onClick={() => setCheckout(null)}>Change choice</Button>
          </div>
        </div>
      ) : oneTimeMinor || monthlyMinor ? (
        <>
          {oneTimeMinor != null && oneTimeMinor > support.thresholdMinor - support.currentMonthMinor && (
            <p>The minimum one-time contribution is {formatFundingAmount(oneTimeMinor)}.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {oneTimeMinor != null && (
              <Button type="button" disabled={!!opening || refreshing} onClick={() => openCheckout("payment")} className="h-11 grow bg-indigo-600 text-white hover:bg-indigo-500">
                {opening === "payment" ? "Opening checkout…" : `Give ${formatFundingAmount(oneTimeMinor)} once`}
              </Button>
            )}
            {monthlyMinor != null && (
              <Button type="button" variant="outline" disabled={!!opening || refreshing} onClick={() => openCheckout("subscription")} className="h-11 grow">
                {opening === "subscription" ? "Opening checkout…" : `Sponsor for ${formatFundingAmount(monthlyMinor)}/month`}
              </Button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Stripe opens in a new tab. Other members can contribute while you check out, so the total may exceed the goal. {monthlyMinor != null && "Sponsorship covers the full goal and renews monthly until you cancel from your profile."}
          </p>
        </>
      ) : null}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!checkoutPreviewOnly && (
          <Link href="/support" target="_blank" rel="noopener noreferrer"
            className="text-indigo-300 underline underline-offset-4"
            onClick={() => { if (location === "war_planner") track(ProductEvents.warDefenderImportSupportClicked, allianceId); }}>
            Support CereBro
          </Link>
        )}
        <Button type="button" variant="ghost" disabled={!!opening || refreshing} onClick={refresh}>
          <RefreshCw aria-hidden="true" className={refreshing ? "animate-spin" : ""} /> {refreshing ? "Checking…" : "Check access"}
        </Button>
      </div>
    </div>
  );
}

export function AllianceFunding(props: Props) {
  const { allianceId, support, location } = props;
  const { currentMonthMinor, thresholdMinor, projectedLockAt, unlocked } = support;
  const progress = Math.min(100, Math.max(0, currentMonthMinor * 100 / thresholdMinor));
  const balance = `${formatFundingAmount(currentMonthMinor)} of ${formatFundingAmount(thresholdMinor)}`;
  return (
    <section aria-label="Alliance support" className="ph-no-capture ph-mask space-y-4 text-sm text-slate-300">
      <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap justify-between gap-2">
          <span>Monthly alliance support</span>
          <span className="font-semibold tabular-nums text-slate-100">{balance}</span>
        </div>
        <Progress value={progress} aria-label="Monthly alliance support progress" aria-valuetext={balance}
          indicatorClassName={unlocked ? "bg-emerald-400" : "bg-indigo-400"} />
        <p role="status" className={unlocked ? "font-semibold text-emerald-300" : undefined}>
          {unlocked ? "Alliance uploads unlocked" : `${formatFundingAmount(thresholdMinor - currentMonthMinor)} more to unlock`}
        </p>
        {unlocked && (projectedLockAt ? (
          <p>With current contributions, access is projected to end on{" "}
            <time dateTime={projectedLockAt}>{new Date(projectedLockAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC</time>.
          </p>
        ) : <p>Current subscriptions cover the goal while they remain eligible.</p>)}
      </div>
      <div className="space-y-1 text-slate-400">
        <p>Support follows your game profile if you change alliances.</p>
        <details>
          <summary className="cursor-pointer py-1 font-medium text-slate-200">How monthly support is counted</summary>
          <ul className="list-disc space-y-1 pl-5">
            <li>One-time donations count in a rolling {support.windowDays}-day window.</li>
            <li>Each monthly plan counts once at its latest paid amount while active or for {support.windowDays} days after that payment.</li>
          </ul>
        </details>
      </div>
      {!unlocked && <FundingActions key={`${allianceId}:${currentMonthMinor}:${support.checkoutPreviewOnly}`} {...props} />}
      <CopyFundingLink key={allianceId} allianceId={allianceId} location={location} />
    </section>
  );
}

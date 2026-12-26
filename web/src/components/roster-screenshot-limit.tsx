"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { RosterScreenshotQuotaSummary } from "./RosterUpdateForm";

export const unlimitedUploadOptions = "an active personal subscription at any monthly tier or €25 in alliance support over the last 30 days";

export function trackRosterUpload(
    event: "rosterScreenshotLimitViewed" | "rosterScreenshotCheckoutClicked" | "rosterScreenshotUploadResumed",
    requested: number, remaining: number, onBehalf: boolean,
) {
    try {
        captureClientEvent(ProductEvents[event], {
            source: "roster_screenshots", requested, remaining, on_behalf: onBehalf,
            ...(event !== "rosterScreenshotLimitViewed" && { mode: "subscription" }),
        });
    } catch {
        // Analytics is optional. Checkout and upload state must survive SDK failures.
    }
}

interface Props {
    quota: RosterScreenshotQuotaSummary;
    requested: number;
    targetPlayerId?: string;
    onReduce: () => void;
    onRefresh: (quota: RosterScreenshotQuotaSummary, checkout: boolean) => void;
}

export function RosterScreenshotLimit({ quota, requested, targetPlayerId, onReduce, onRefresh }: Props) {
    const onBehalf = !!targetPlayerId;
    const { remaining, checkoutPreviewOnly, subscriptionCheckoutAvailable } = quota;
    const [opening, setOpening] = useState(false);
    const [checkout, setCheckout] = useState<{ url: string; blocked: boolean } | null>(null);
    const [checking, setChecking] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const viewed = useRef(false);
    const refreshing = useRef(false);

    useEffect(() => {
        if (viewed.current) return;
        viewed.current = true;
        trackRosterUpload("rosterScreenshotLimitViewed", requested, remaining, onBehalf);
    }, [requested, remaining, onBehalf]);

    const refresh = useCallback(async () => {
        if (refreshing.current) return;
        refreshing.current = true;
        setChecking(true);
        setNotice("");
        try {
            const response = await fetch("/api/profile/roster/quota", { cache: "no-store" });
            if (!response.ok) throw new Error();
            const updated: RosterScreenshotQuotaSummary = await response.json();
            onRefresh(updated, !!checkout);
            setNotice(checkout
                ? "Access hasn’t updated yet. If you paid, wait a moment and check again."
                : "Your screenshot allowance is up to date.");
        } catch {
            setNotice("Couldn’t check your allowance. Please try again.");
        } finally {
            setChecking(false);
            refreshing.current = false;
        }
    }, [checkout, onRefresh]);

    useEffect(() => {
        if (opening) return;
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, [refresh, opening]);

    async function openCheckout() {
        if (subscriptionCheckoutAvailable !== true || checkoutPreviewOnly || opening || checkout || checking) return;
        setOpening(true);
        setNotice("");
        setError("");
        trackRosterUpload("rosterScreenshotCheckoutClicked", requested, remaining, onBehalf);

        // Reserve the tab during the click and detach its opener before leaving our origin.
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
                    source: "roster_screenshots", mode: "subscription", tierAmount: 5, requested, targetPlayerId,
                }),
            });
            const data: { url?: string; error?: string } = await response.json();
            if (!response.ok) {
                tab?.close();
                setError(data.error || "Couldn’t start checkout. Please try again.");
                if (response.status === 409) await refresh();
                return;
            }
            if (!data.url || new URL(data.url).origin !== "https://checkout.stripe.com") throw new Error();
            const blocked = !tab || tab.closed;
            if (tab && !blocked) tab.location.replace(data.url);
            setCheckout({ url: data.url, blocked });
        } catch {
            tab?.close();
            setError("Couldn’t start checkout. Your screenshots are still selected. Please try again.");
        } finally {
            setOpening(false);
        }
    }

    return (
        <section aria-label="Screenshot allowance" className="ph-no-capture ph-mask space-y-4 rounded-xl border border-sky-800/60 bg-sky-950/20 p-4 text-sm text-slate-300">
            <div className="space-y-1">
                <h3 role="status" className="font-semibold text-white">
                    {requested} selected · {remaining} free {remaining === 1 ? "upload" : "uploads"} left this month
                </h3>
                {onBehalf && <p>These uploads count toward your allowance, even when updating another roster.</p>}
                <p>
                    {remaining > 0 && `Remove ${requested - remaining} to upload for free. `}
                    {quota.resetAt && `Your ${quota.limit} free screenshots reset on ${new Date(quota.resetAt).toLocaleDateString()}.`}
                </p>
                {remaining > 0 && (
                    <Button type="button" variant="outline" className="mt-2 h-10" onClick={onReduce} disabled={opening}>
                        {remaining === 1 ? "Keep first image only" : `Keep first ${remaining} images only`}
                    </Button>
                )}
            </div>

            <div className="space-y-3 border-t border-sky-900/70 pt-4">
                <h4 className="font-semibold text-white">Unlock unlimited screenshots</h4>
                <p>You’ll need {unlimitedUploadOptions}.</p>
                {checkoutPreviewOnly ? (
                    <p>Beta preview only. Live screenshot checkout is disabled. You can still use your free allowance.</p>
                ) : checkout ? (
                    <>
                        <p role="status">
                            {checkout.blocked
                                ? "Your browser blocked the new tab. Use the link below to continue."
                                : "Checkout opened in a new tab. Return here after paying to finish your upload."}
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                            <a href={checkout.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-sky-200 underline underline-offset-4">
                                Open Stripe checkout <ExternalLink aria-hidden="true" size={14} />
                            </a>
                            <Button type="button" variant="ghost" disabled={checking} onClick={() => { setCheckout(null); setNotice(""); }}>
                                Back to options
                            </Button>
                        </div>
                    </>
                ) : subscriptionCheckoutAvailable === true && (
                    <>
                        <Button type="button" className="h-11 w-full bg-sky-400 text-slate-950 hover:bg-sky-300 sm:w-auto" disabled={opening || checking} onClick={openCheckout}>
                            {opening ? "Opening checkout…" : "Subscribe for €5/month"}
                        </Button>
                        <p className="text-xs text-slate-400">Renews monthly until you cancel. Stripe opens in a new tab. Keep this tab open to save your selection.</p>
                    </>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3">
                {!checkoutPreviewOnly && (
                    <a className="text-sky-200 underline underline-offset-4" href={quota.supportUrl} target="_blank" rel="noopener noreferrer">
                        View support options
                    </a>
                )}
                <Button type="button" variant="ghost" onClick={refresh} disabled={opening || checking}>
                    <RefreshCw aria-hidden="true" className={checking ? "animate-spin" : ""} />
                    {checking ? "Checking…" : "Check access"}
                </Button>
            </div>
            {error && <p role="alert" className="text-red-300">{error}</p>}
            {notice && <p role="status">{notice}</p>}
        </section>
    );
}

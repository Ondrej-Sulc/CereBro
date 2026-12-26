"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ScanLine, Network, ChartNoAxesColumnIncreasing, Users, LogIn, Settings, Crown, Trophy, Award, ChevronDown, ChevronRight, Lock, ArrowRight } from "lucide-react";
import { SupporterCrest } from "./components/SupporterCrest";
import { allianceSupportPath } from "@/lib/alliance-support-path";
import PageBackground from "@/components/PageBackground";
import { signInAction } from "@/app/actions/auth";
import { FundingBar } from "./components/FundingBar";

const CURRENCY = "EUR";
const SUBSCRIPTION_TIERS = [5, 10, 25, 50] as const;
const SUGGESTED_AMOUNTS = [5, 10, 25, 50, 100];

const MIN_DONATION_AMOUNT = 5;
const MAX_DONATION_AMOUNT = 1000;

type Mode = "subscription" | "payment";

type Supporter = {
  id: string;
  name: string;
};

function parseAmount(rawAmount: string): number | null {
  const parsed = Number(rawAmount.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function formatCurrency(amount: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: CURRENCY,
    maximumFractionDigits,
  }).format(amount);
}

function formatThreshold(minor: number): string {
  return formatCurrency(minor / 100, minor % 100 === 0 ? 0 : 2);
}

type TopSupporter = {
  rank: number;
  name: string;
  totalMinor: number;
};

export default function SupportPageClient({
  isLoggedIn,
  stripeCustomerId,
  coveredMinor,
  targetMinor,
  topSupporters,
  subscriptionTierMinor,
  supporterRank,
  currentUserName,
  subscriptionStatus,
  freeScreenshotLimit,
  coverageLifetimeMinor,
  gracePeriod,
  allianceScreenshotUnlock,
}: {
  isLoggedIn: boolean;
  stripeCustomerId: string | null;
  coveredMinor: number;
  targetMinor: number | null;
  topSupporters: TopSupporter[];
  subscriptionTierMinor: number | null;
  supporterRank: number | null;
  currentUserName: string | null;
  subscriptionStatus: string | null;
  freeScreenshotLimit: number;
  coverageLifetimeMinor: number;
  gracePeriod: { cutoff: string; through: string } | null;
  allianceScreenshotUnlock: {
    thresholdMinor: number;
    windowDays: number;
    alliance: { id: string; name: string; fundedMinor: number } | null;
  };
}) {
  const [mode, setMode] = useState<Mode>("subscription");
  const [selectedTier, setSelectedTier] = useState<number>(10);
  const [amount, setAmount] = useState("10");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supporters, setSupporters] = useState<Supporter[]>([]);
  const [showGiveMore, setShowGiveMore] = useState(false);

  const isSubscriber = isLoggedIn && !!stripeCustomerId && subscriptionTierMinor !== null;

  const allianceGoal = formatThreshold(allianceScreenshotUnlock.thresholdMinor);
  const { windowDays, alliance, thresholdMinor } = allianceScreenshotUnlock;
  const active = isSubscriber && subscriptionStatus === "active";
  const canContribute = !isSubscriber || showGiveMore;

  const formattedOneTimePreview = useMemo(() => {
    const parsed = parseAmount(amount);
    if (parsed === null || parsed <= 0) return null;
    return formatCurrency(parsed, 2);
  }, [amount]);

  // Minor units of the currently selected amount for the funding bar preview
  const previewMinor = useMemo(() => {
    if (!targetMinor || !canContribute) return 0;
    if (mode === "subscription") return selectedTier * 100;
    const parsed = parseAmount(amount);
    if (parsed === null || parsed < MIN_DONATION_AMOUNT || parsed > MAX_DONATION_AMOUNT) return 0;
    return Math.round(parsed * 100);
  }, [mode, selectedTier, amount, targetMinor, canContribute]);

  useEffect(() => {
    let isMounted = true;

    async function loadSupporters() {
      try {
        const response = await fetch("/api/support/supporters", { cache: "no-store" });
        if (!response.ok) return;

        const data: { supporters?: Supporter[] } = await response.json();
        if (
          !isMounted ||
          !Array.isArray(data.supporters) ||
          !data.supporters.every(
            (s) => s && typeof s.id === "string" && typeof s.name === "string",
          )
        ) {
          return;
        }

        setSupporters(data.supporters);
      } catch {
        // Keep donation form usable even if supporter list fails
      }
    }

    loadSupporters();
    return () => { isMounted = false; };
  }, []);

  function handleModeSwitch(newMode: Mode) {
    setMode(newMode);
    setError(null);
    // Sync the amount field with the currently selected tier when switching
    if (newMode === "payment") {
      setAmount(String(selectedTier));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      if (mode === "subscription") {
        const response = await fetch("/api/support/checkout-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "subscription", tierAmount: selectedTier }),
        });

        const data: { url?: string; error?: string } = await response.json();
        if (!response.ok || !data.url) {
          setError(data.error || "Could not start checkout. Please try again.");
          return;
        }

        window.location.assign(data.url);
        return;
      }

      // One-time payment
      const parsedAmount = parseAmount(amount);

      if (parsedAmount === null || parsedAmount <= 0) {
        setError("Please enter a valid amount.");
        return;
      }

      if (parsedAmount < MIN_DONATION_AMOUNT) {
        setError(`Minimum donation is ${formatCurrency(MIN_DONATION_AMOUNT)}.`);
        return;
      }

      if (parsedAmount > MAX_DONATION_AMOUNT) {
        setError(`Maximum donation is ${formatCurrency(MAX_DONATION_AMOUNT)}.`);
        return;
      }

      const response = await fetch("/api/support/checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "payment", amount: parsedAmount }),
      });

      const data: { url?: string; error?: string } = await response.json();
      if (!response.ok || !data.url) {
        setError(data.error || "Could not start checkout. Please try again.");
        return;
      }

      window.location.assign(data.url);
    } catch {
      setError("Network error while starting checkout. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleManageSubscription() {
    setIsOpeningPortal(true);
    setError(null);

    try {
      const response = await fetch("/api/support/portal-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnPath: "/support" }),
      });

      const data: { url?: string; error?: string } = await response.json();
      if (!response.ok || !data.url) {
        setError(data.error || "Could not open billing portal. Please try again.");
        return;
      }

      window.location.assign(data.url);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setIsOpeningPortal(false);
    }
  }

  const benefits = [
    {
      Icon: ScanLine, color: "text-cyan-300 bg-cyan-400/10", href: "/profile/update",
      title: "Unlimited roster & relic scans",
      description: active ? "Scan on the web or Discord." : `Free accounts get ${freeScreenshotLimit} scans a month across web and Discord.`,
    },
    {
      Icon: Network, color: "text-violet-300 bg-violet-400/10", href: "/profile/masteries",
      title: "Mastery screenshot imports",
      description: active ? "Import all three trees into a setup." : "Manual editing and saving are free.",
    },
    {
      Icon: ChartNoAxesColumnIncreasing, color: "text-emerald-300 bg-emerald-400/10", href: "/champions?view=personal&insights=coverage",
      title: "Personal upgrade ideas",
      description: active ? "Fill gaps in your roster coverage." : "See who to rank up beyond the free Coverage overview.",
    },
  ];

  const billing = (
    <button type="button" onClick={handleManageSubscription} disabled={isOpeningPortal}
      className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-sky-200 hover:text-white disabled:opacity-60">
      <Settings size={16} aria-hidden="true" />{isOpeningPortal ? "Opening portal…" : "Manage subscription"}
    </button>
  );

  const checkout = (
    <div className="space-y-4">
      {!isSubscriber && (
        <div className="flex items-center border-b border-slate-700/70" role="group" aria-label="Payment frequency">
          {(["subscription", "payment"] as const).map(option => (
            <button type="button" key={option} aria-pressed={mode === option} onClick={() => handleModeSwitch(option)}
              className="-mb-px min-h-11 flex-1 border-b-2 border-transparent pb-2 text-sm font-semibold text-slate-400 hover:text-white aria-pressed:border-cyan-300 aria-pressed:text-cyan-200">
              {option === "subscription" ? "Monthly" : "One-time"}
            </button>
          ))}
        </div>
      )}
      <p className="text-sm leading-relaxed text-slate-300" aria-live="polite">
        {mode === "subscription" ? "All monthly amounts unlock the same benefits and count toward your alliance goal." : <>
          One-time donations count toward your alliance goal and unlock personal Coverage ideas for the rest of this month.
          {" "}{formatThreshold(coverageLifetimeMinor)} in total contributions unlocks those ideas for life.
          {" "}<strong className="font-medium text-white">Personal screenshot access requires a subscription.</strong>
        </>}
      </p>
      {!isLoggedIn && (
        <form action={signInAction} className="border-l-2 border-amber-300/50 pl-3 text-sm text-slate-300">
          Sign in to link your support to your account and alliance. Guest payments won’t unlock benefits.
          <button type="submit" className="flex min-h-11 items-center gap-2 font-semibold text-amber-200 hover:text-white">
            <LogIn size={16} aria-hidden="true" /> Sign in with Discord
          </button>
        </form>
      )}
      <form onSubmit={handleSubmit} className="space-y-3">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-white">{mode === "subscription" ? "Monthly amount" : "Donation amount"}</legend>
          <div className={mode === "subscription" ? "grid grid-cols-4 gap-2" : "grid grid-cols-5 gap-1.5"}>
            {(mode === "subscription" ? SUBSCRIPTION_TIERS : SUGGESTED_AMOUNTS).map(value => (
              <button key={value} type="button"
                aria-pressed={(mode === "subscription" ? selectedTier : parseAmount(amount)) === value}
                aria-label={mode === "subscription" ? `${formatCurrency(value)} per month` : `Donate ${formatCurrency(value)}`}
                onClick={() => {
                  if (mode === "subscription") setSelectedTier(value);
                  else setAmount(String(value));
                  setError(null);
                }}
                className="min-h-11 rounded-lg border border-slate-700 bg-slate-950/40 text-sm font-semibold tabular-nums text-slate-200 hover:border-slate-500 aria-pressed:border-cyan-300 aria-pressed:bg-cyan-400/10 aria-pressed:text-cyan-200">
                {formatCurrency(value)}
              </button>
            ))}
          </div>
        </fieldset>
        {mode === "payment" && (
          <label className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-700 bg-slate-950/50 px-3 focus-within:border-sky-300">
            <span className="text-sm text-slate-400">EUR</span>
            <input id="donation-amount" aria-label="Donation amount in euros" name="amount" inputMode="decimal" autoComplete="off"
              value={amount} onChange={(event) => { setAmount(event.target.value); setError(null); }}
              className="min-w-0 flex-1 bg-transparent py-2 text-white focus:outline-none" />
          </label>
        )}
        <button type="submit" disabled={isSubmitting || (mode === "payment" && !formattedOneTimePreview)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-200 disabled:opacity-50">
          {isSubmitting ? "Redirecting to Stripe…" : mode === "subscription"
            ? `Subscribe for ${formatCurrency(selectedTier)}/month` : `Donate ${formattedOneTimePreview ?? ""} once`}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <Lock size={13} aria-hidden="true" /> Stripe Checkout{mode === "subscription" && " · Cancel anytime"}
        </p>
      </form>
      {!isSubscriber && isLoggedIn && stripeCustomerId && billing}
    </div>
  );

  const notice = error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>;

  return (
    <div className="page-container relative">
      <PageBackground />
      <div className="relative z-10 mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <header className="mb-5">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Support CereBro</h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-400 sm:text-base">
            {active ? "Thank you for keeping CereBro running." : "Help cover hosting, screenshot processing and new features."}
          </p>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr] lg:gap-6">
          <section aria-labelledby="membership-title"
            className="min-w-0 overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0b1526]">
            <div className="relative isolate flex min-h-28 flex-col justify-center overflow-hidden border-b border-slate-700/70 bg-[radial-gradient(ellipse_at_85%_50%,#493345,#1e2039_40%,#101b30_80%)] py-4 pl-4 pr-28 sm:min-h-32 sm:pl-6 sm:pr-36">
              <SupporterCrest />
              <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id="membership-title" className="text-xs font-bold uppercase tracking-[.15em] text-amber-200">
                  {isSubscriber ? "Your plan" : "CereBro Supporter"}
                </h2>
                {isSubscriber && (
                  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${active ? "text-emerald-300" : "text-amber-300"}`}>
                    <span className="size-1.5 rounded-full bg-current" />
                    {active ? "Active" : subscriptionStatus === "past_due" ? "Payment past due"
                      : subscriptionStatus === "trialing" ? "Trial" : "Payment unconfirmed"}
                  </span>
                )}
              </div>
              <p className="relative mt-1 text-base text-slate-300">
                {!isSubscriber && "From "}
                <strong className="text-3xl font-bold tracking-tight text-white">
                  {isSubscriber ? formatThreshold(subscriptionTierMinor) : formatCurrency(SUBSCRIPTION_TIERS[0])}
                </strong>/month
              </p>
              {isSubscriber && <div className="relative -mb-2">{billing}</div>}
            </div>

            {isSubscriber && !active && <p className="px-4 pt-4 text-sm text-amber-200 sm:px-6">
              {subscriptionStatus === "past_due" ? "Update your payment method to restore subscription benefits."
                : "Subscription benefits start once your payment is confirmed."}
            </p>}
            <ul aria-label={active ? "Your benefits" : "Monthly benefits"} className="divide-y divide-slate-700/60 px-4 sm:px-6">
              {benefits.map(({ Icon, color, href, title, description }) => {
                const content = <>
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={21} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-5 text-white group-hover:text-cyan-200">{title}</span>
                    <span className="mt-1 block text-[13px] leading-[1.4] text-slate-400">{description}</span>
                  </span>
                </>;
                return <li key={href}>
                  {active ? (
                    <Link href={href} prefetch={false} className="group flex items-center gap-3 py-4">
                      {content}<ChevronRight size={17} aria-hidden="true" className="text-slate-400 group-hover:text-cyan-200" />
                    </Link>
                  ) : <div className="flex items-center gap-3 py-4">{content}</div>}
                </li>;
              })}
            </ul>
            {isSubscriber && (
              <div className="border-t border-slate-700/60 px-4 py-1 sm:px-6">
                <button type="button" aria-expanded={showGiveMore} onClick={() => {
                  setShowGiveMore(!showGiveMore);
                  setMode("payment");
                  setError(null);
                }} className="flex min-h-11 w-full items-center justify-between gap-2 text-sm font-medium text-sky-200 hover:text-white">
                  Make a one-time donation
                  <ChevronDown size={16} aria-hidden="true" className={showGiveMore ? "rotate-180" : ""} />
                </button>
                {showGiveMore && <div className="pb-4">{checkout}</div>}
                {notice}
              </div>
            )}
          </section>

          {!isSubscriber && (
            <section aria-label="Choose your contribution" className="min-w-0 rounded-2xl border border-slate-700/80 bg-[#0b1526] p-4 sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              {checkout}
              {notice}
            </section>
          )}

          <div className={isSubscriber ? "min-w-0 space-y-3" : "contents"}>
            <section aria-labelledby="alliance-title" className="min-w-0 rounded-2xl border border-indigo-400/25 bg-[#11172c] px-4 pt-4 sm:px-6 sm:pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="alliance-title" className="flex items-center gap-2 text-base font-semibold text-white">
                  <Users aria-hidden="true" size={19} className="text-indigo-300" /> Alliance goal
                </h2>
                <span className="text-sm font-semibold text-indigo-200">{allianceGoal} in {windowDays} days</span>
              </div>
              {alliance && (
                <Link prefetch={false} href={allianceSupportPath(alliance.id)} className="group mt-3 block py-1">
                  <span className="flex items-center gap-2 text-sm">
                    <span className="flex-1 truncate font-medium text-slate-200 group-hover:text-white">{alliance.name}</span>
                    <span className="text-indigo-200">{alliance.fundedMinor >= thresholdMinor ? "Unlocked" : `${formatThreshold(thresholdMinor - alliance.fundedMinor)} to go`}</span>
                    <ChevronRight size={16} className="text-indigo-300" aria-hidden="true" />
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-indigo-200/10">
                    <span className="block h-full rounded-full bg-indigo-300" style={{ width: `${100 * alliance.fundedMinor / thresholdMinor}%` }} />
                  </span>
                </Link>
              )}
              <p className="my-3 text-sm leading-relaxed text-slate-300">
                {alliance && alliance.fundedMinor >= thresholdMinor ? "Your alliance has" : "Unlock"} unlimited roster and relic scans for everyone, plus defender imports for war planners and officers.
              </p>
              <details className="group border-t border-indigo-300/15 text-sm text-slate-300">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium text-indigo-200 [&::-webkit-details-marker]:hidden">
                  How alliance support works <ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
                </summary>
                <div className="space-y-2 pb-4 leading-relaxed">
                  <p>Sign in and select a profile in your alliance before checkout. One-time donations count for {windowDays} days. Each subscription counts once at its latest paid amount while active or for {windowDays} days after that payment.</p>
                  <p>The goal uses a rolling {windowDays}-day window. Your alliance gets one free war of defender imports. Mastery imports and personal Coverage ideas stay separate.</p>
                </div>
              </details>
            </section>

            <section aria-label="Support details" className={`min-w-0 divide-y divide-slate-800 px-1 text-sm text-slate-300 ${isSubscriber ? "" : "lg:col-span-2"}`}>
              {gracePeriod && !active && (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium [&::-webkit-details-marker]:hidden">
                    Already donated? <ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
                  </summary>
                  <p className="pb-3 leading-relaxed text-slate-400">Personal contributions before {gracePeriod.cutoff} (Prague time) include unlimited roster and relic scans and Mastery screenshot imports through {gracePeriod.through}.</p>
                </details>
              )}
              <p className="flex items-start gap-2 py-3 text-[13px] text-slate-400">
                <Crown size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />
                {active ? "Your subscription includes the Discord Supporter role." : isLoggedIn
                  ? "Subscriptions and donations include the Discord Supporter role."
                  : "Sign in before subscribing or donating to get the Discord Supporter role."}
              </p>
            </section>
            {targetMinor != null && targetMinor > 0 && (
              <div className="border-y border-slate-800 py-5 lg:col-span-2">
                <FundingBar coveredMinor={coveredMinor} targetMinor={targetMinor} previewMinor={previewMinor} />
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
          {/* Leaderboard */}
          {topSupporters.length > 0 && (
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.15em] text-slate-500 font-semibold mb-4">
                All-time top supporters
              </p>
              <div className="space-y-2">
                {topSupporters.map((s) => {
                  const rankStyles = [
                    { ring: "border-amber-400/40 bg-amber-400/10", label: "text-amber-300", bar: "from-amber-500 to-amber-300", track: "bg-amber-900/30", Icon: Crown },
                    { ring: "border-slate-400/30 bg-slate-400/8", label: "text-slate-300", bar: "from-slate-500 to-slate-300", track: "bg-slate-800/40", Icon: Trophy },
                    { ring: "border-orange-500/30 bg-orange-500/8", label: "text-orange-300", bar: "from-orange-600 to-orange-400", track: "bg-orange-900/30", Icon: Award },
                  ][s.rank - 1];

                  if (!rankStyles) return null;

                  const maxMinor = topSupporters[0].totalMinor;
                  const fillPct = Math.round((s.totalMinor / maxMinor) * 100);

                  return (
                    <div
                      key={s.rank}
                      className={`flex items-center gap-3 rounded-xl border ${rankStyles.ring} px-4 py-2.5`}
                    >
                      <rankStyles.Icon className={`w-4 h-4 shrink-0 ${rankStyles.label}`} />
                      <span className="flex-1 text-sm font-medium text-white truncate min-w-0">{s.name}</span>
                      {/* Relative mini-bar */}
                      <div className={`w-20 h-2 rounded-sm ${rankStyles.track} overflow-hidden shrink-0`}>
                        <div
                          className={`h-full rounded-sm bg-gradient-to-r ${rankStyles.bar} transition-all duration-500`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {supporters.length > 0 && (
            <div className="min-w-0">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-[.15em] text-slate-400">Recent supporters</h2>
              <p className="text-sm leading-7 text-slate-300">
                {supporters.map((supporter, idx) => (
                  <span key={supporter.id}>
                    {idx > 0 && <span className="px-2 text-slate-600">·</span>}
                    <span className={currentUserName === supporter.name ? "text-amber-200" : "break-words"}>{supporter.name}</span>
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>
        {supporterRank && <p className="mt-3 text-sm text-amber-200">You’re our #{supporterRank} all-time supporter. Thank you!</p>}
        <Link href="/about" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm text-sky-200 hover:text-white">
          About CereBro <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

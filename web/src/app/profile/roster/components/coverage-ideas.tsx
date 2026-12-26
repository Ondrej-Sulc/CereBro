import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, LockKeyhole, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { rosterChampionPageParams } from "@/lib/champion-page-state";
import type { coveragePlans } from "@/lib/roster-coverage-plans";
import { formatCoverage, type CoverageScope } from "@/lib/roster-coverage";
import { CheckIcon, Portrait } from "./coverage-icons";
import s from "./roster-coverage.module.css";

type Plans = ReturnType<typeof coveragePlans>;
type CoveragePlan = Plans["owned"][number];

function impact(gaps: number, backups: number) {
  return [
    gaps > 0 && `${gaps} ${gaps === 1 ? "gap" : "gaps"}`,
    backups > 0 && `${backups} ${backups === 1 ? "backup" : "backups"}`,
  ].filter(Boolean).join(" · ");
}

function Plan({ plan, initialOpen }: { plan: CoveragePlan; initialOpen: boolean }) {
  const [expanded, setExpanded] = useState(initialOpen);
  const { entry, targetRank, changes, gaps } = plan;
  const { champion, stars } = entry;
  const awaken = changes.some(change => change.needsAwakening);
  const target = entry.isUnowned ? `Target ${stars}★ R${targetRank}`
    : `${stars}★ R${entry.rank}` + (targetRank > entry.rank ? ` → R${targetRank}` : "");
  const params = rosterChampionPageParams({
    ...entry, rank: targetRank, isAwakened: awaken || entry.isAwakened, sigLevel: awaken ? 1 : entry.sigLevel,
  }, "abilities");
  return <article className={s.plan}>
    <button className={s.planToggle} type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
      <Portrait entry={entry} size={44} />
      <span className={s.identity}>
        <strong>{champion.name}</strong>
        <span>{target}{awaken && " · Awaken"}</span>
        <span className={s.impact}>{impact(gaps, changes.length - gaps)}</span>
      </span>
      <ChevronDown size={18} aria-hidden="true" />
    </button>
    {expanded && <div className={s.changes}>
      {changes.map(({ row, before, source, needsAwakening }) => (
        <div key={row.key} className={s.change}>
          <CheckIcon row={row} />
          <span>
            {row.label}
            <small>{[row.kind === "category" && source, needsAwakening && "Needs awakening"].filter(Boolean).join(" · ")}</small>
          </span>
          <span className={s.delta} data-tier={before + 2}>
            <span>
              {formatCoverage(before / row.eligible)}<ArrowRight size={14} aria-hidden="true" /><span className="sr-only"> to </span>
              <strong>{formatCoverage((before + 1) / row.eligible)}</strong>
            </span>
            <small>{before + 1} / {row.eligible} <span className="sr-only">eligible champions</span></small>
          </span>
        </div>
      ))}
      {champion.slug && <Link prefetch={false} href={`/champions/${encodeURIComponent(champion.slug)}?${params}`} className={s.abilityLink}>
        Preview abilities <ArrowUpRight size={15} aria-hidden="true" />
      </Link>}
    </div>}
  </article>;
}

function PlanList({ plans }: { plans: CoveragePlan[] }) {
  const [limit, setLimit] = useState(6);
  return <div>
    {plans.slice(0, limit).map((plan, i) => <Plan key={plan.entry.id} plan={plan} initialOpen={i === 0} />)}
    {plans.length > limit && <button type="button" className={s.more} onClick={() => setLimit(limit + 10)}>
      Show {Math.min(10, plans.length - limit)} more <ChevronDown size={16} aria-hidden="true" />
    </button>}
  </div>;
}

function Suggestions({ plans, scope }: { plans: Plans; scope: CoverageScope }) {
  const first = plans.owned.length ? "owned" : "targets";
  const [choice, setChoice] = useState<keyof Plans>(first);
  const active = plans[choice].length ? choice : first;
  const best = plans[first][0];
  const lead = first === "owned" ? "Upgrade ideas" : "Champions to look for";
  return <Dialog onOpenChange={open => { if (open) setChoice(first); }}>
    <DialogTrigger asChild>
      <button type="button" className={s.ideas}>
        <span className={s.faces} aria-hidden="true">
          {plans[first].slice(0, 3).map(p => <Portrait key={p.entry.id} entry={p.entry} size={34} />)}
        </span>
        <span className={s.identity}>
          <strong>{lead}</strong>
          <span>{best.entry.champion.name} · {impact(best.gaps, best.changes.length - best.gaps)}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </DialogTrigger>
    <DialogContent className={s.sheet}>
      <div className={s.sheetHeader}>
        <div className={s.heading}>
          <DialogTitle>Improve coverage</DialogTitle>
          <DialogClose aria-label="Close suggestions"><X size={20} /></DialogClose>
        </div>
        <DialogDescription>
          {scope.stars === 1 ? "All rarities" : `${scope.stars}★${scope.stars === 7 ? "" : "+"}`} · {scope.rank === 1 ? "All ranks" : `Rank ${scope.rank}${scope.rank === 6 ? "" : "+"}`}.
          {" "}Each suggestion is a separate preview.
        </DialogDescription>
        {plans.owned.length > 0 && plans.targets.length > 0 && <div role="group" aria-label="Suggestion type" className={s.options}>
          <button type="button" aria-pressed={active === "owned"} onClick={() => setChoice("owned")}>Owned · {plans.owned.length}</button>
          <button type="button" aria-pressed={active === "targets"} onClick={() => setChoice("targets")}>To collect · {plans.targets.length}</button>
        </div>}
      </div>
      <div className={s.results} key={active}>
        <p>Ranked by core gaps filled, then backups added. Situational checks don’t count.</p>
        <PlanList plans={plans[active]} />
      </div>
    </DialogContent>
  </Dialog>;
}

type Result = { access: "locked" | "loading" | "error" | "changed" }
  | { access: "unlocked"; plans: Plans };

export function CoverageIdeas({ playerId, scope }: { playerId: string; scope: CoverageScope }) {
  const [result, setResult] = useState<Result>({ access: "loading" });
  const [attempt, setAttempt] = useState(0);
  const { stars, rank } = scope;
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ playerId, stars: String(stars), rank: String(rank) });
    async function load() {
      try {
        const response = await fetch("/api/profile/roster/coverage-ideas?" + params, {
          signal: controller.signal, cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) setResult({ access: "changed" });
          return;
        }
        if (!response.ok) throw new Error("Coverage unavailable");
        const data = await response.json();
        if (data?.access !== "locked" && !(data?.access === "unlocked"
          && Array.isArray(data.plans?.owned) && Array.isArray(data.plans?.targets))) {
          throw new Error("Invalid coverage response");
        }
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult({ access: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [playerId, stars, rank, attempt]);

  if (result.access === "locked") return (
    <Link href="/support" prefetch={false} className={s.ideas} data-locked>
      <span className={s.lock}><LockKeyhole size={17} aria-hidden="true" /></span>
      <span className={s.identity}>
        <strong>Upgrade ideas <small>Supporter</small></strong>
        <span>See which rank-ups, awakenings and new champions would fill the most gaps.</span>
        <span className={s.supportLink}>View support options <ArrowUpRight size={14} aria-hidden="true" /></span>
      </span>
    </Link>
  );
  if (result.access === "changed") return <div className={s.complete} role="status">
    Refresh My Roster to check your active profile.
    <button type="button" onClick={() => window.location.reload()}>Refresh</button>
  </div>;
  if (result.access === "error") return <div className={s.complete} role="status">
    Couldn’t load upgrade ideas.
    <button type="button" onClick={() => { setResult({ access: "loading" }); setAttempt(n => n + 1); }}>Retry</button>
  </div>;
  if (result.access !== "unlocked") return <div className={s.complete} role="status">Checking upgrade ideas…</div>;
  if (!result.plans.owned.length && !result.plans.targets.length) {
    return <div className={s.complete} role="status">No upgrades match these filters.</div>;
  }
  return <Suggestions plans={result.plans} scope={scope} />;
}

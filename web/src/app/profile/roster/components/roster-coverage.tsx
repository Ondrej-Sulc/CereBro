"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, ChevronRight, ChevronsUp, CircleHelp, Search, Star, X } from "lucide-react";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { rosterChampionPageParams } from "@/lib/champion-page-state";
import type { RosterFilterIndex } from "@/lib/roster-filtering";
import { formatCoverage, indexCoverage, inScope, minCoveragePicks, minInflicters, rosterCoverage, type CoverageRow, type CoveragePick, type CoverageScope } from "@/lib/roster-coverage";
import type { ProfileRosterEntry } from "../types";
import { Portrait, CheckIcon } from "./coverage-icons";
import { CoverageIdeas } from "./coverage-ideas";
import { CounterFinder } from "./counter-finder";
import s from "./roster-coverage.module.css";

const sections = { category: "Counters & utility", immunity: "Immunities", resistance: "Resistances", ability: "Abilities" };
const filters = ["All", "Gaps", "One pick", "2+ picks"];
const tier = (row: CoverageRow) => row.coverage === null ? 0 : Math.min(row.matches.length + 1, 3);

function Champions({ picks, title, category }: { picks: CoveragePick[]; title: string; category: boolean }) {
  const [limit, setLimit] = useState(5);
  if (!picks.length) return null;
  return (
    <div className={s.champions}>
      <h4>{title} · {picks.length}</h4>
      {picks.slice(0, limit).map(({ entry, source, activation, reason }) => {
        const { champion } = entry;
        const params = rosterChampionPageParams(entry.isUnowned ? undefined : entry, "abilities");
        const content = <>
          <Portrait entry={entry} size={36} />
          <span className={s.identity}>
            <strong>{champion.name}</strong>
            <span>{[!entry.isUnowned && `${entry.stars}★ R${entry.rank}`, category && source,
              !reason && activation !== "Base kit" && activation, reason].filter(Boolean).join(" · ")}</span>
          </span>
          {champion.slug && <ArrowUpRight size={15} aria-hidden="true" />}
        </>;
        return champion.slug
          ? <Link key={entry.id} className={s.pick} prefetch={false}
              href={`/champions/${encodeURIComponent(champion.slug)}?${params}`}>{content}</Link>
          : <div key={entry.id} className={s.pick}>{content}</div>;
      })}
      {picks.length > limit && <button className={s.more} type="button" onClick={() => setLimit(limit + 10)}>
        Show {Math.min(10, picks.length - limit)} more <ChevronDown size={14} aria-hidden="true" />
      </button>}
    </div>
  );
}

function CheckRow({ row }: { row: CoverageRow }) {
  const [open, setOpen] = useState(false);
  const count = row.matches.length;
  const situational = row.relevance === "situational";
  const category = row.kind === "category";
  const owned = open ? row.alternatives.filter(p => !p.entry.isUnowned) : [];
  const targets = open ? row.alternatives.filter(p => p.entry.isUnowned) : [];
  return (
    <details className={s.row} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary data-tier={situational || row.coverage === null ? "neutral" : tier(row)}>
        <CheckIcon row={row} />
        <span className={s.name}>{category || row.kind === "immunity" ? row.name : row.label}
          {row.coverage === null ? <small>No eligible champions</small> :
            <span className={s.track} aria-hidden="true"><span style={{ width: row.coverage * 100 + "%" }} /></span>}
        </span>
        <span className={s.faces} aria-hidden="true">
          {row.matches.slice(0, 3).map(p => <Portrait key={p.entry.id} entry={p.entry} size={27} />)}
        </span>
        <span className={s.count}>
          <strong>{formatCoverage(row.coverage)}</strong>
          {row.eligible > 0 && <small>{count} / {row.eligible}<span className="sr-only"> eligible champions ready</span></small>}
        </span>
        <ChevronDown className={s.chevron} size={16} aria-hidden="true" />
      </summary>
      {open && <div className={s.details}>
        {row.eligible > 0 && <p className={s.context}>
          {situational && <strong>Situational · </strong>}
          {count} of {row.eligible} eligible {row.eligible === 1 ? "champion" : "champions"} ready.
          {row.kind === "immunity" && <> {row.inflicters} {row.inflicters === 1 ? "champion is" : "champions are"} recorded as inflicting {row.name} across all rarities.</>}
        </p>}
        <Champions picks={row.matches} title="Ready in your roster" category={category} />
        {!row.eligible && <p>Try a lower minimum rank or rarity to see possible picks.</p>}
        <Champions picks={owned} title="Other owned champions" category={category} />
        <Champions picks={targets} title="Champions to look for" category={category} />
      </div>}
    </details>
  );
}

function ScopeControls({ scope, change }: { scope: CoverageScope; change: (next: CoverageScope) => void }) {
  return <div className={s.scope}>
    <label data-active={scope.stars > 1}>
      <Star size={15} aria-hidden="true" />
      {scope.stars === 1 ? "All rarities" : `${scope.stars}★${scope.stars < 7 ? "+" : " only"}`}
      <ChevronDown size={15} aria-hidden="true" />
      <select aria-label="Minimum rarity" value={scope.stars}
        onChange={event => change({ ...scope, stars: Number(event.target.value) })}>
        <option value="1">All rarities</option>
        {[7, 6, 5, 4, 3, 2].map(n => <option key={n} value={n}>{n}★{n < 7 ? " and up" : " only"}</option>)}
      </select>
    </label>
    <label data-active={scope.rank > 1}>
      <ChevronsUp size={17} aria-hidden="true" />
      {scope.rank === 1 ? "All ranks" : `Rank ${scope.rank}${scope.rank < 6 ? "+" : ""}`}
      <ChevronDown size={15} aria-hidden="true" />
      <select aria-label="Minimum rank" value={scope.rank}
        onChange={event => change({ ...scope, rank: Number(event.target.value) })}>
        <option value="1">All ranks</option>
        {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>Rank {n}{n < 6 ? "+" : ""}</option>)}
      </select>
    </label>
  </div>;
}

function CheckGroup({ title, rows }: { title: string; rows: CoverageRow[] }) {
  const [limit, setLimit] = useState(16);
  if (!rows.length) return null;
  return <section className={s.section}>
    <h3>{title}<span>{rows.length}</span></h3>
    {rows.slice(0, limit).map(row => <CheckRow key={row.key} row={row} />)}
    {rows.length > limit && <button type="button" className={s.more} onClick={() => setLimit(limit + 16)}>
      More {title.toLowerCase()} <ChevronDown size={16} aria-hidden="true" />
    </button>}
  </section>;
}

const allBuilds = { stars: 1, rank: 1 };
const elite = { stars: 7, rank: 3 };

export default function RosterCoverage({ index, playerId }: { playerId: string; index: RosterFilterIndex<ProfileRosterEntry> }) {
  const catalog = useMemo(() => indexCoverage(index), [index]);
  const [scope, setScope] = useCollectionState("coverageScope", allBuilds);
  const [query, setQuery] = useCollectionState("coverageQuery", "");
  const [filter, setFilter] = useCollectionState("coverageFilter", 0);
  const [view, setView] = useCollectionState<"finder" | "core" | "situational">("coverageView", "finder");
  const input = useRef<HTMLInputElement>(null);
  const searching = Boolean(query.trim());
  const browsingSituational = !searching && view === "situational";
  const rows = useMemo(() => view === "finder" ? [] : rosterCoverage(catalog, scope, query, view), [catalog, scope, query, view]);
  const total = new Set(catalog.owned.filter(entry => inScope(entry, scope)).map(entry => entry.championId)).size;
  const counts = [rows.length, 0, 0, 0];
  for (const row of rows) {
    if (row.coverage !== null) counts[tier(row)]++;
  }
  const available = counts[1] + counts[2] + counts[3];
  const filtered = filter && !browsingSituational ? rows.filter(row => tier(row) === filter) : rows;
  const change = (next: CoverageScope) => { setScope(next); setFilter(0); };
  const search = (value: string) => { setQuery(value); setFilter(0); };
  const canNarrow = scope.rank <= elite.rank && (scope.rank < elite.rank || scope.stars < elite.stars)
    && catalog.owned.some(entry => inScope(entry, elite));

  if (!catalog.owned.length) return <p className={s.empty}>Add champions to My Roster to see your coverage.</p>;

  return (
    <section className={s.root} aria-label="Roster coverage">
      <div className={s.heading}>
        <h2>Roster coverage</h2>
        <span>{total} {total === 1 ? "champion" : "champions"}</span>
      </div>
      <div className={s.views} role="group" aria-label="Coverage focus">
        {(["finder", "core", "situational"] as const).map(mode => <button key={mode} type="button" aria-pressed={view === mode}
          onClick={() => { setView(mode); search(""); }}>
          {mode === "finder" ? "Counter finder" : mode === "core" ? "Core coverage" : "Situational"}
        </button>)}
      </div>
      <div className={s.tools} data-finder={view === "finder"}>
        <ScopeControls scope={scope} change={change} />
        {view !== "finder" && <div className={s.search}>
          <Search size={17} aria-hidden="true" />
          <input ref={input} aria-label="Search effects and categories" placeholder="Search effects and categories"
            value={query} onChange={event => search(event.target.value)} />
          {query && <button aria-label="Clear search" type="button" onClick={() => { search(""); input.current?.focus(); }}><X size={17} /></button>}
        </div>}
      </div>
      {view === "finder" ? <CounterFinder catalog={catalog} scope={scope} resetScope={() => change(allBuilds)} /> : <>
      {browsingSituational && <p className={s.explanation}>For specific matchups. These checks don’t affect your core score or upgrade ideas.</p>}
      {!total && <div className={s.empty} role="status">
        No champions meet both filters.
        <button type="button" className={s.more} onClick={() => change(allBuilds)}>Use all rarities and ranks</button>
      </div>}
      {!rows.length ? <div className={s.empty} role="status">
        {searching ? "No effects found. Try a different name." : browsingSituational ? "No situational checks." : "No core checks at these settings. Try Situational or broaden your filters."}
        {searching && <button type="button" className={s.more} onClick={() => search("")}>Show overview</button>}
      </div> : <>
        {!browsingSituational && <div className={s.report}>
          <div className={s.score} role="status">
            {available > 0 && <strong>{available - counts[1]}<span> / {available}</span></strong>}
            <span>{searching ? `${available ? "covered" : "None eligible"} · ${rows.length} matching ${rows.length === 1 ? "check" : "checks"}` : "core checks covered by at least one pick"}</span>
          </div>
          <div className={s.bar} aria-hidden="true">
            {[1, 2, 3].map(n => counts[n] > 0 && <span key={n} data-tier={n} style={{ flex: counts[n] }} />)}
          </div>
          <div className={s.filters} role="group" aria-label="Filter by coverage">
            {filters.map((label, i) => <button key={label} type="button" data-tier={i} aria-pressed={filter === i}
              onClick={() => setFilter(filter === i ? 0 : i)}>
              <strong>{counts[i]}</strong>{label}
            </button>)}
          </div>
          {!searching && (counts[1] || counts[2] ?
            <CoverageIdeas key={JSON.stringify([playerId, scope.stars, scope.rank])} playerId={playerId} scope={scope} />
            : <div className={s.complete}>
              <span>Every core check has a backup.</span>
              {canNarrow && <button type="button" onClick={() => change(elite)}>Try 7★ R3+ <ChevronRight size={15} /></button>}
            </div>)}
        </div>}
        {!filtered.length && <div className={s.empty} role="status">
          {filter === 1 ? "No gaps in these checks." : "No checks in this group."}
          <button type="button" className={s.more} onClick={() => setFilter(0)}>Show all checks</button>
        </div>}
        {!!filtered.length && <p className={s.guide}>Ready picks / eligible champions · Lowest coverage first</p>}
        <div className={s.groups} key={JSON.stringify([view, query, filter, scope])}>
          {Object.entries(sections).map(([kind, title]) =>
            <CheckGroup key={kind} title={title} rows={filtered.filter(row => row.kind === kind)} />)}
        </div>
      </>}
      <details className={s.help}>
        <summary><CircleHelp size={15} aria-hidden="true" /> How coverage works</summary>
        <p>Each percentage compares your ready picks with all distinct champions who have that ability or protection and can reach your chosen rarity and rank. For example, 3 ready picks out of 12 eligible champions is 25%. N/A means no champion qualifies, so the check doesn’t count as a gap.</p>
        <p>Core checks need at least {minCoveragePicks} distinct champions who can reach your settings, including champions you don’t own. Immunities also need to be on the general-purpose shortlist and have at least {minInflicters} champions recorded as inflicting that effect. This measures kit coverage, not how often you’ll face it.</p>
        <p>Situational checks stay out of your score and upgrade ideas. Search includes both groups, individual abilities and resistances.</p>
        <p>Each champion counts once per check, using the highest eligible rarity. A backup is a second distinct champion. Signature-only effects require awakening. Synergies and identified defender-only sources are excluded. Fight conditions still apply.</p>
        <p>Supporter upgrade ideas show which champions could meet your filters. Previews use the minimum qualifying rank and signature level 1 for a new awakening. They never change your roster.</p>
      </details>
      </>}
    </section>
  );
}

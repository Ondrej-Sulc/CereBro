import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Plus, Search, X } from "lucide-react";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { rosterChampionPageParams } from "@/lib/champion-page-state";
import type { CoverageIndex, CoverageScope } from "@/lib/roster-coverage";
import { counterOptions, indexCounters, matchingCounters, type Counter, type Requirement } from "@/lib/roster-counters";
import { CheckIcon, Portrait } from "./coverage-icons";
import s from "./counter-finder.module.css";
import shared from "./roster-coverage.module.css";

function Result({ counter, selected }: { counter: Counter; selected: Requirement[] }) {
  const { entry, sources } = counter;
  const { champion, rank, stars, isAwakened, sigLevel } = entry;
  const basic = selected.every(check => {
    const source = sources.get(check.key)!;
    return check.kind !== "category" && source.activation === "Base kit" && !source.reduction;
  });
  const content = <>
    <Portrait entry={entry} size={48} />
    <div>
      <strong>{champion.name}</strong>
      <span>{stars}★ · Rank {rank} · {isAwakened ? "Sig " + sigLevel : "Unawakened"}</span>
      {basic ? <span className={s.base}>
        {selected.map(check => <CheckIcon key={check.key} row={check} />)}
        Base kit
      </span> : <ul>
        {selected.map(check => {
          const source = sources.get(check.key)!;
          return <li key={check.key}>
            <CheckIcon row={check} />
            <span>{check.label}
              <small>{[check.kind === "category" && source.name, source.reduction, source.activation]
                .filter(Boolean).join(" · ")}</small>
            </span>
          </li>;
        })}
      </ul>}
    </div>
    {champion.slug && <ArrowUpRight size={17} aria-hidden />}
  </>;
  return champion.slug
    ? <Link className={s.result} prefetch={false}
        href={`/champions/${encodeURIComponent(champion.slug)}?${rosterChampionPageParams(entry, "abilities")}`}>{content}</Link>
    : <div className={s.result}>{content}</div>;
}

const all = { stars: 1, rank: 1 };
type Props = { catalog: CoverageIndex; scope: CoverageScope; resetScope: () => void };
const matchesLabel = (n: number) => n === 1 ? "1 match" : n + " matches";

export function CounterFinder({ catalog, scope, resetScope }: Props) {
  const [keys, setKeys] = useCollectionState<string[]>("counterRequirements", []);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(8);
  const [resultsLimit, setResultsLimit] = useState(8);
  const input = useRef<HTMLInputElement>(null);
  const builds = useMemo(() => indexCounters(catalog), [catalog]);
  const selected = useMemo(() => keys.flatMap(key => catalog.checks.find(c => c.key === key) ?? []), [keys, catalog]);
  const options = useMemo(() => counterOptions(catalog.checks, selected, query), [catalog, selected, query]);
  const find = (checks: Requirement[]) => matchingCounters(builds, scope, checks);
  const results = selected.length ? find(selected) : [];
  const picking = adding || !selected.length;
  const unrestricted = !results.length && selected.length && (scope.rank > 1 || scope.stars > 1)
    ? matchingCounters(builds, all, selected).length : 0;
  const alternatives = !results.length && selected.length > 1
    ? selected.map(check => ({ check, count: find(selected.filter(c => c !== check)).length }))
      .filter(option => option.count).sort((a,b) => b.count - a.count)
    : [];

  function closePicker() {
    setQuery("");
    setLimit(8);
    setAdding(false);
    input.current?.blur();
  }

  function choose(checks: Requirement[]) {
    setKeys(checks.map(check => check.key));
    setResultsLimit(8);
    closePicker();
  }

  return <section className={s.finder} aria-label="Find counters">
    {!!selected.length && <div className={s.selection}>
      <div className={s.title}>
        <h3>Must have all</h3>
        <button type="button" onClick={() => choose([])}>Clear all</button>
      </div>
      <div className={s.chips}>
        {selected.map(check => <button key={check.key} type="button" aria-label={"Remove " + check.label}
          onClick={() => choose(selected.filter(c => c !== check))}>
          <CheckIcon row={check} />{check.label}<X size={15} aria-hidden />
        </button>)}
      </div>
    </div>}
    <div className={s.searchRow}>
      <div className={shared.search}>
        <Search size={17} aria-hidden />
        <input ref={input} type="search" aria-label="Search counter requirements"
          placeholder={selected.length ? "Add another requirement" : "Find an immunity, ability or counter"}
          value={query} onFocus={() => setAdding(true)} onClick={() => setAdding(true)}
          onChange={event => { setAdding(true); setQuery(event.target.value); setLimit(8); }}
          onKeyDown={event => { if (event.key === "Escape") closePicker(); }} />
      </div>
      {adding && !!selected.length && <button type="button" onClick={closePicker}>Done</button>}
    </div>
    {picking ? <>
      <div className={s.title}>
        <h3>{query.trim() ? "Search results" : selected.length ? "Add a requirement" : "Combine requirements"}</h3>
        <span>{selected.length ? "Matches with all" : "In your roster"}</span>
      </div>
      <div className={s.options}>
        {options.slice(0, limit).map(check => {
          const next = [...selected, check];
          const count = find(next).length;
          return <button key={check.key} type="button" onClick={() => choose(next)}
            aria-label={`Add ${check.label}, ${matchesLabel(count)}`}>
            <CheckIcon row={check} />
            <span>{check.label}</span>
            <b data-empty={!count}>{count}</b>
            <Plus size={16} aria-hidden />
          </button>;
        })}
      </div>
      {!options.length && <p className={shared.empty}>No more requirements match. Try another effect.</p>}
      {options.length > limit && <button className={shared.more} type="button" onClick={() => setLimit(limit + 16)}>
        More requirements <ChevronDown size={16} aria-hidden />
      </button>}
    </> : <>
      <div className={s.title}>
        <h3 role="status">{results.length ? matchesLabel(results.length) : "No exact matches"}</h3>
        <span>Solo attackers</span>
      </div>
      {results.length ? <>
        <div className={s.results}>
          {results.slice(0, resultsLimit).map(counter => <Result key={counter.entry.id} counter={counter} selected={selected} />)}
        </div>
        {results.length > resultsLimit && <button type="button" className={shared.more} onClick={() => setResultsLimit(resultsLimit + 10)}>
          More matches <ChevronDown size={16} aria-hidden />
        </button>}
      </> : <div className={s.none}>
        <p>No single build in your roster meets every requirement at these settings.</p>
        {!!unrestricted && <button type="button" onClick={resetScope}>Use all rarities and ranks <b>{matchesLabel(unrestricted)}</b></button>}
        {alternatives.map(({ check, count }) => <button key={check.key} type="button"
          onClick={() => choose(selected.filter(c => c !== check))}>
          Remove {check.label} <b>{matchesLabel(count)}</b>
        </button>)}
      </div>}
    </>}
    <p className={s.note}>One build must meet every requirement. Signature abilities need awakening. Synergies and defender-only effects are excluded. Check the champion’s abilities for fight conditions.</p>
  </section>;
}

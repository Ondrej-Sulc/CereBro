"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, CircleHelp, Search, X } from "lucide-react";
import { EffectGlyph } from "@/components/effect-glyph";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { rosterChampionPageParams } from "@/lib/champion-page-state";
import type { RosterFilterIndex } from "@/lib/roster-filtering";
import { indexCoverage, inScope, rosterCoverage, type CoverageRow, type CoveragePick } from "@/lib/roster-coverage";
import type { ProfileRosterEntry } from "../types";
import s from "./roster-coverage.module.css";

const sections = { category: "Counters & utility", immunity: "Immunities", resistance: "Resistances", ability: "Abilities" };
const filters = ["All", "Gaps", "One pick", "2+ picks"];
const tier = (row: CoverageRow) => Math.min(row.matches.length + 1, 3);

function Portrait({ entry, size }: { entry: ProfileRosterEntry; size: number }) {
  return <Image alt="" src={getChampionImageUrlOrPlaceholder(entry.champion.images, "64")}
    width={size} height={size} className={s.portrait} unoptimized
    style={{ borderColor: getChampionClassColors(entry.champion.class).color }} />;
}

function Champions({ picks, title, category }: { picks: CoveragePick[]; title: string; category: boolean }) {
  const [limit, setLimit] = useState(5);
  if (!picks.length) return null;
  return (
    <div className={s.champions}>
      <h4>{title} · {picks.length}</h4>
      {picks.slice(0, limit).map(({ entry, source, reason }) => {
        const { champion } = entry;
        const params = rosterChampionPageParams(entry.isUnowned ? undefined : entry, "abilities");
        const content = <>
          <Portrait entry={entry} size={34} />
          <span className={s.identity}>
            <strong>{champion.name}</strong>
            <span>{[!entry.isUnowned && `${entry.stars}★ R${entry.rank}`, category && source, reason].filter(Boolean).join(" · ")}</span>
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
  const category = row.kind === "category";
  const owned = open ? row.alternatives.filter(p => !p.entry.isUnowned) : [];
  const targets = open && count < 2 ? row.alternatives.filter(p => p.entry.isUnowned) : [];
  return (
    <details className={s.row} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span className={s.glyph}>
          <EffectGlyph name={row.name} kind={row.kind} iconUrl={row.iconUrl} color={row.color}
            size={category ? 21 : 29} variant={category ? "plain" : "badge"} />
        </span>
        <span className={s.name}>{category || row.kind === "immunity" ? row.name : row.label}</span>
        <span className={s.faces} aria-hidden="true">
          {row.matches.slice(0, 3).map(p => <Portrait key={p.entry.id} entry={p.entry} size={26} />)}
        </span>
        <span className={s.count} data-tier={tier(row)}>
          {count || "Gap"}<span className="sr-only">{count ? count === 1 ? " champion" : " champions" : ""}</span>
        </span>
        <ChevronDown className={s.chevron} size={16} aria-hidden="true" />
      </summary>
      {open && <div className={s.details}>
        <Champions picks={row.matches} title="In your roster" category={category} />
        {!count && <p>No matching champion at these settings.</p>}
        <Champions picks={owned} title="Other owned champions" category={category} />
        <Champions picks={targets} title="Champions to look for" category={category} />
      </div>}
    </details>
  );
}

export default function RosterCoverage({ index }: { index: RosterFilterIndex<ProfileRosterEntry> }) {
  const catalog = useMemo(() => indexCoverage(index), [index]);
  const [scope, setScope] = useCollectionState("coverageScope", { stars: 1, rank: 1 });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(0);
  const [limit, setLimit] = useState(24);
  const rows = useMemo(() => rosterCoverage(catalog, scope, query), [catalog, scope, query]);
  const total = new Set(catalog.owned.filter(entry => inScope(entry, scope)).map(entry => entry.championId)).size;
  const counts = [rows.length, 0, 0, 0];
  for (const row of rows) counts[tier(row)]++;
  const filtered = filter ? rows.filter(row => tier(row) === filter) : rows;
  const searching = Boolean(query.trim());
  const reset = () => { setLimit(24); setFilter(0); };

  if (!catalog.owned.length) return <p className={s.empty}>Add champions to My Roster to see your coverage.</p>;

  return (
    <section className={s.root} aria-label="Roster coverage">
      <div className={s.heading}>
        <h2>Roster coverage</h2>
        <span>{total} {total === 1 ? "champion" : "champions"}</span>
      </div>
      <div className={s.scope}>
        <label>Rarity
          <select value={scope.stars} onChange={event => { setScope({ ...scope, stars: Number(event.target.value) }); reset(); }}>
            <option value="1">All rarities</option>
            {[7, 6, 5, 4, 3, 2].map(n => <option key={n} value={n}>{n}★{n < 7 ? " and up" : " only"}</option>)}
          </select>
        </label>
        <label>Rank
          <select value={scope.rank} onChange={event => { setScope({ ...scope, rank: Number(event.target.value) }); reset(); }}>
            <option value="1">All ranks</option>
            {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>Rank {n}{n < 6 ? "+" : ""}</option>)}
          </select>
        </label>
      </div>
      <div className={s.search}>
        <Search size={18} aria-hidden="true" />
        <input aria-label="Search effects and categories" placeholder="Search effects and categories"
          value={query} onChange={event => { setQuery(event.target.value); reset(); }} />
        {query && <button aria-label="Clear search" type="button" onClick={() => { setQuery(""); reset(); }}><X size={17} /></button>}
      </div>
      <div className={s.filters} role="group" aria-label="Filter by coverage">
        {filters.map((label, i) => <button key={label} type="button" data-tier={i} aria-pressed={filter === i}
          onClick={() => { setFilter(i); setLimit(24); }}>
          <strong>{counts[i]}</strong>{label}
        </button>)}
      </div>
      <div className={s.summary} role="status">
        {searching ? `${filtered.length} matching ${filtered.length === 1 ? "check" : "checks"}` : "Key categories and common immunities"}
      </div>
      {!filtered.length && <div className={s.empty}>
        {!rows.length ? "No effects found. Try a different name." : "No checks in this group."}
        <button type="button" className={s.more} onClick={() => { setQuery(""); reset(); }}>Show overview</button>
      </div>}
      {Object.entries(sections).map(([kind, title]) => {
        const group = filtered.filter(row => row.kind === kind);
        if (!group.length) return null;
        return (
          <section className={s.section} key={kind}>
            <h3>{title}<span>{group.length}</span></h3>
            {group.slice(0, limit).map(row => <CheckRow key={row.key} row={row} />)}
            {group.length > limit && <button type="button" className={s.more} onClick={() => setLimit(limit + 24)}>
              More {title.toLowerCase()} <ChevronDown size={16} aria-hidden="true" />
            </button>}
          </section>
        );
      })}
      <details className={s.help}>
        <summary><CircleHelp size={15} aria-hidden="true" /> How coverage works</summary>
        <p>Each champion counts once per check, using the highest rarity that meets both filters. Signature-only effects require an awakened copy. Synergies and identified defender-only sources are excluded.</p>
        <p>A gap means no matching source is recorded. Some effects have fight conditions. Tap a champion to check their abilities. Search includes individual abilities, immunities and resistances.</p>
      </details>
    </section>
  );
}

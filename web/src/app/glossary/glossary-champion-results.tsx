'use client';

import Link from 'next/link';
import { ArrowRight, ChevronDown, Info, Search, SlidersHorizontal } from 'lucide-react';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { EFFECT_DIRECTION_LABELS, EFFECT_FORM_LABELS } from '@cerebro/core/domain/ability-source';
import type { GlossaryFilters } from '@/lib/effect-glossary';
import { glossaryHref, glossaryQuery } from '@/lib/glossary-navigation';
import { searchGlossaryCards } from '@/lib/glossary-card-search';
import type { GlossaryDetail } from '@/lib/data/effect-glossary';
import { EffectGlyph } from '@/components/effect-glyph';
import { GlossaryChampionGrid } from './glossary-champion-grid';
import styles from './glossary.module.css';

const kitEffectKinds = { ABILITY: 'ability', IMMUNITY: 'immunity', RESISTANCE: 'resistance' } as const;

export function ChampionResults({ data }: { data: GlossaryDetail }) {
  const { effect, availableGroups, groups } = data;
  // Guide links identify a single champion. Any edit restores regular champion and teammate search.
  const [search, setSearch] = useState({ query: data.filters.q, exact: data.filters.exact });
  const { query, exact } = search;
  const setQuery = (value: string) => setSearch({ query: value, exact: false });
  const term = useDeferredValue(search);
  const matches = useMemo(() => searchGlossaryCards(groups, term.query.trim(), term.exact), [groups, term]);
  const filters = { ...data.filters, q: query.trim(), exact };
  const rows = filters.group ? matches[filters.group] : [];
  if (!availableGroups.length) return <EmptyState title="No champion sources recorded" description="This effect has no recorded sources for playable champions." href={filters.returnTo || '/glossary'} label="Back to the glossary" />;
  const path = glossaryHref(effect.id);
  const singleGroup = availableGroups.length === 1;
  return <>
    <ChampionFilters path={path} filters={filters} query={query} setQuery={setQuery}>
      <div className={styles.groupPicker}>
        {singleGroup ? <div className={styles.groupHeading}>
          <h2>{availableGroups[0].label}</h2>
          <span role="status">{rows.length} {rows.length === 1 ? 'champion' : 'champions'}</span>
        </div> : <nav className={styles.groupTabs} aria-label="Champion effect groups">
          {availableGroups.map(item => <Link prefetch={false} key={item.id} href={glossaryQuery(path, filters, { group: item.id })}
            aria-current={filters.group === item.id ? 'page' : undefined} aria-label={`${item.label}, ${matches[item.id].length} ${matches[item.id].length === 1 ? 'champion' : 'champions'}`}>
            <EffectGlyph name={effect.name} iconUrl={effect.iconUrl} categories={effect.categories.map(category => category.name)} kind={kitEffectKinds[item.id]} color={effect.color} size={22} variant="badge" />
            {item.id === 'ABILITY'
              ? <><span className={styles.fullLabel}>{item.label}</span><span className={styles.shortLabel}>{availableGroups.length === 2 ? 'Has effect' : 'Ability'}</span></>
              : <span>{item.label}</span>}
            <strong>{matches[item.id].length}</strong>
          </Link>)}
        </nav>}
        {!singleGroup && <span className={styles.srOnly} role="status">{rows.length} {rows.length === 1 ? 'champion' : 'champions'}</span>}
        <details className={styles.groupInfo}>
          <summary><Info size={16} aria-hidden="true" /><span>{filters.group === 'ABILITY' ? 'About sources' : filters.group === 'IMMUNITY' ? 'About immunity' : 'About resistance'}</span></summary>
          <p>{filters.group === 'ABILITY' ? 'Form and direction match the same source application.' : filters.group === 'IMMUNITY' ? 'Immunity can be conditional or require a synergy. Read each source.' : 'Resistance reduces a recorded mechanism. Even 100% does not establish immunity.'}</p>
        </details>
      </div>
    </ChampionFilters>
    {rows.length ? <GlossaryChampionGrid cards={rows} effect={effect} filters={data.filters} /> : <EmptyState title={`No matching ${filters.group === 'ABILITY' ? 'champions' : filters.group === 'IMMUNITY' ? 'immunities' : 'resistances'}`} description="Try a different search or clear the champion filters." href={championResetHref(path, filters)} label="Clear champion filters" onClear={() => setQuery('')} />}
  </>;
}

function championResetHref(path: string, filters: GlossaryFilters) {
  return glossaryQuery(path, { ...filters, q: '', exact: false, category: null, stars: '', championClass: '', form: '', direction: '', access: '' });
}

function ChampionFilters({ path, filters, query, setQuery, children }: {
  path: string; filters: GlossaryFilters; query: string; setQuery: (value: string) => void; children: ReactNode;
}) {
  const ability = filters.group === 'ABILITY';
  const advanced = [filters.access && (filters.access === 'team' ? 'Needs a teammate' : 'In their kit'),
    filters.championClass && filters.championClass[0] + filters.championClass.slice(1).toLowerCase(),
    filters.stars && `${filters.stars}★`, filters.form && `${ability ? '' : 'Effect: '}${EFFECT_FORM_LABELS[filters.form as keyof typeof EFFECT_FORM_LABELS]}`,
    filters.direction && `${ability ? '' : 'Effect: '}${EFFECT_DIRECTION_LABELS[filters.direction as keyof typeof EFFECT_DIRECTION_LABELS]}`].filter(Boolean);
  const reset = championResetHref(path, filters);
  function search(input: HTMLInputElement) {
    // When the toolbar is pinned, start reading new matches directly below it.
    const form = input.form;
    const start = form?.nextElementSibling;
    if (form && start) {
      const offset = start.getBoundingClientRect().top - form.getBoundingClientRect().bottom;
      if (offset < -1) window.scrollBy(0, offset);
    }
    setQuery(input.value);
  }
  function clear() { setQuery(''); }
  return <form action={path} method="get" className={styles.detailControls} role="search" aria-label="Find champions">
    <input type="hidden" name="group" value={filters.group} />
    {filters.exact && <input type="hidden" name="exact" value="1" />}
    {filters.returnTo && <input type="hidden" name="returnTo" value={filters.returnTo} />}
    {!ability && <><input type="hidden" name="form" value={filters.form} /><input type="hidden" name="direction" value={filters.direction} /></>}
    {children}
    <div className={styles.filterControls}>
      <div className={styles.championSearchRow}>
        <label className={styles.championSearch}><Search size={16} aria-hidden /><span className={styles.srOnly}>Search champions or teammates</span><input type="search" name="q" value={query} onChange={event => search(event.currentTarget)} placeholder="Champion or teammate" maxLength={100} /></label>
        <button type="submit" className={styles.searchButton} aria-label="Search champions"><Search size={17} aria-hidden="true" /></button>
      </div>
      <details className={styles.advancedFilters}>
        <summary><SlidersHorizontal size={15} aria-hidden="true" />Filters{advanced.length > 0 && <span>{advanced.length}</span>}<ChevronDown size={13} aria-hidden="true" /></summary>
        <div className={styles.advancedPanel}>
          <label><span>Access</span><select name="access" defaultValue={filters.access}><option value="">All champions</option><option value="kit">In their kit</option><option value="team">Needs a teammate</option></select></label>
          <label><span>Class</span><select name="class" defaultValue={filters.championClass}><option value="">All classes</option>{['COSMIC', 'TECH', 'MUTANT', 'SKILL', 'SCIENCE', 'MYSTIC', 'SUPERIOR'].map(value => <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>)}</select></label>
          <label><span>Obtainable stars</span><select name="stars" defaultValue={filters.stars}><option value="">All stars</option>{[7, 6, 5, 4, 3, 2, 1].map(stars => <option value={stars} key={stars}>{stars}★</option>)}</select></label>
          {ability && <><label><span>Source form</span><select name="form" defaultValue={filters.form}><option value="">All forms</option>{Object.entries(EFFECT_FORM_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label><label><span>Direction</span><select name="direction" defaultValue={filters.direction}><option value="">All directions</option>{Object.entries(EFFECT_DIRECTION_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label></>}
          <div className={styles.filterActions}><button type="submit" className={styles.applyButton}>Apply filters<ArrowRight size={15} aria-hidden="true" /></button><Link href={reset} onClick={clear}>Reset filters</Link></div>
        </div>
      </details>
    </div>
    {advanced.length > 0 && <div className={styles.activeScope} aria-label="Active champion filters">{advanced.map(label => <span key={String(label)}>{label}</span>)}<Link href={reset} onClick={clear}>Reset</Link></div>}
  </form>;
}

export function EmptyState({ title, description, href, label, onClear }: {
  title: string; description: string; href: string; label: string; onClear?: () => void;
}) {
  return <div className={styles.empty}><Search size={25} aria-hidden="true" /><h2>{title}</h2><p>{description}</p><Link href={href} onClick={onClear}>{label}<ArrowRight size={15} aria-hidden="true" /></Link></div>;
}

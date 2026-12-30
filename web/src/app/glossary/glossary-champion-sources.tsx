import Link from 'next/link';
import { ArrowUpRight, BookOpen, ChevronUp, LoaderCircle, RotateCw, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resistanceLabel } from '@cerebro/core/domain/champion-resistance';
import { EffectFacts, ReviewedSummary } from '@/components/champions/effect-facts';
import { effectActivation } from '@/lib/effect-detail-copy';
import { EffectSourceMarks, SynergyDetails } from '@/components/champions/effect-sources';
import type { GlossaryFilters } from '@/lib/effect-glossary';
import type { GlossaryCard } from '@/lib/data/glossary-card';
import type { GlossarySources } from '@/lib/data/glossary-sources';
import styles from './glossary-champion-grid.module.css';

type Application = GlossarySources['applications'][number];

function SourceLink({ source, champion, effect }: { source: Application; champion: string; effect: string }) {
  return source.href ? <Link prefetch={false} href={source.href} aria-label={`${source.label} for ${champion} · ${effect}`}>
    <BookOpen size={15} aria-hidden />{source.label}<ArrowUpRight size={14} aria-hidden />
  </Link> : <span>{source.label}</span>;
}

export function GlossarySourceRows({ details, champion, card }: {
  details: GlossarySources; champion: string; card?: GlossaryCard;
}) {
  const single = card && details.applications.length === 1 && !details.synergies.length;
  return <div className={styles.sourceRows}>
    {details.applications.map(application => {
      const { id, label, resistance, effectForm, effectDirection, brief, reviewed, unlinkedCondition, facts } = application;
      const copy = reviewed && card ? effectActivation(brief, facts) : undefined;
      // Use a continuation only when its matching trigger is actually on this card.
      const body = copy && copy.trigger === card?.trigger ? copy.detail : brief;
      // Collapse a preview when its full sentence is already visible below, including in multi-source cards.
      const repeated = card && body?.toLowerCase().includes(card.trigger.replace(/(?:…| · Chance)$/, '').toLowerCase());
      return <section key={id} className={styles.application} data-source-id={id} data-replaces-hint={!!repeated}>
        {!single && <h4 className={styles.sourceMetadata}>
          <SourceLink source={application} champion={champion} effect={details.effectName} />
          {resistance && <span className={styles.resistance}>{resistanceLabel(resistance)}</span>}
          <EffectSourceMarks className="ms-auto" type={details.group} form={effectForm} direction={effectDirection} />
        </h4>}
        <EffectFacts facts={facts} />
        {body && (body !== label || single) && <p className={styles.brief}>{reviewed ? <ReviewedSummary text={body} /> : body}</p>}
        {unlinkedCondition && <p className={styles.brief}>{unlinkedCondition}</p>}
      </section>;
    })}
    {details.synergies.map(row => <SynergyDetails key={row.source.key} {...row} type={details.group}
      owner={card?.name} trigger={card?.team && details.synergies.length === 1 ? card.trigger : undefined}
      effectName={details.effectName} synergiesHref={details.synergiesHref} />)}
  </div>;
}

export function GlossaryChampionSources({ card, effectId, filters, close }: {
  card: GlossaryCard; effectId: number; filters: GlossaryFilters; close: () => void;
}) {
  const [attempt, retry] = useState(0);
  const [details, setDetails] = useState<GlossarySources | 'error' | null>(null);
  const { group, stars, form, direction } = filters;
  const query = new URLSearchParams({ group });
  if (stars) query.set('stars', stars);
  if (form && group === 'ABILITY') query.set('form', form);
  if (direction && group === 'ABILITY') query.set('direction', direction);
  const url = `/api/glossary/${effectId}/champions/${card.id}?${query}`;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error('Unavailable');
        const result: GlossarySources = await res.json();
        if (result.id !== card.id || result.group !== group || !(result.applications.length || result.synergies.length)) throw new Error('Missing sources');
        if (!signal.aborted) setDetails(result);
      } catch {
        if (!signal.aborted) setDetails('error');
      }
    }
    void read();
    return () => controller.abort();
  }, [url, card.id, group, attempt]);

  const href = card.slug && '/champions/' + card.slug + (stars ? '?rarity=' + stars : '');
  const source = details && details !== 'error' && !details.synergies.length && details.applications.length === 1
    ? details.applications[0] : null;
  return <section className={styles.panel} id={'sources-' + card.id} aria-labelledby={'champion-name-' + card.id}>
    {!details ? <p role="status" className={styles.message}><LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden />Loading sources…</p>
      : details === 'error' ? <div role="alert" className={styles.message}>Couldn’t load sources.
          <button type="button" onClick={() => { setDetails(null); retry(attempt + 1); }}><RotateCw size={15} aria-hidden />Try again</button>
        </div>
        : <GlossarySourceRows details={details} champion={card.name} card={card} />}
    <div className={styles.actions}>
      {source && <SourceLink source={source} champion={card.name} effect={details && details !== 'error' ? details.effectName : ''} />}
      {href && <Link href={href} prefetch={false} aria-label={'View ' + card.name} className={styles.profile}>
        <UserRound size={14} aria-hidden />Champion<ArrowUpRight size={14} aria-hidden />
      </Link>}
      <button type="button" aria-label="Close details" onClick={close}><ChevronUp size={17} aria-hidden /></button>
    </div>
  </section>;
}

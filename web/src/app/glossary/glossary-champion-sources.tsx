import Link from 'next/link';
import { ArrowUpRight, LoaderCircle, RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resistanceLabel } from '@cerebro/core/domain/champion-resistance';
import { EffectSourceMarks, SynergyDetails } from '@/components/champions/effect-sources';
import type { GlossaryFilters } from '@/lib/effect-glossary';
import type { GlossaryCard } from '@/lib/data/glossary-card';
import type { GlossarySources } from '@/lib/data/glossary-sources';
import styles from './glossary-champion-grid.module.css';

function ReviewedSummary({ text }: { text: string }) {
  // Preserve the reviewed wording. Attack numbers and unqualified digits are not effect values.
  return text.split(/(\b\d+(?:\.\d+)?(?:%|s\b| seconds?\b| stacks?\b))/gi)
    .map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part);
}

export function GlossarySourceRows({ details, champion }: { details: GlossarySources; champion: string }) {
  return <div className={styles.sourceRows}>
    {details.applications.map(({ id, href, label, resistance, effectForm, effectDirection, brief, reviewed, unlinkedCondition }) =>
      <section key={id} className={styles.application} data-source-id={id}>
        <h4 className={styles.sourceMetadata}>
          {href ? <Link prefetch={false} href={href} aria-label={`${label} for ${champion} · ${details.effectName}`}>
            {label}<ArrowUpRight size={14} aria-hidden />
          </Link> : <span>{label}</span>}
          {resistance && <span className={styles.resistance}>{resistanceLabel(resistance)}</span>}
          <EffectSourceMarks className="ms-auto" type={details.group} form={effectForm} direction={effectDirection} />
        </h4>
        {brief && brief !== label && <p className={styles.brief}>{reviewed ? <ReviewedSummary text={brief} /> : brief}</p>}
        {unlinkedCondition && <p className={styles.brief}>{unlinkedCondition}</p>}
      </section>)}
    {details.synergies.map(row => <SynergyDetails key={row.source.key} {...row} type={details.group}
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
  const titleId = 'sources-title-' + card.id;
  return <section className={styles.panel} id={'sources-' + card.id} aria-labelledby={titleId}>
    <div className={styles.panelHeading}>
      <h3 id={titleId}>{href ? <Link href={href} prefetch={false}>{card.name}<ArrowUpRight size={16} aria-hidden /></Link> : card.name}</h3>
      <button type="button" aria-label="Close details" onClick={close}><X size={18} aria-hidden /></button>
    </div>
    {!details ? <p role="status" className={styles.message}><LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden />Loading sources…</p>
      : details === 'error' ? <div role="alert" className={styles.message}>Couldn’t load sources.
          <button type="button" onClick={() => { setDetails(null); retry(attempt + 1); }}><RotateCw size={15} aria-hidden />Try again</button>
        </div>
        : <GlossarySourceRows details={details} champion={card.name} />}
  </section>;
}

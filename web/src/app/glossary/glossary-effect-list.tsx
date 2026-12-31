'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ChampionClass } from '@prisma/client';
import { EffectGlyph } from '@/components/effect-glyph';
import { getChampionClassColors } from '@/lib/championClassHelper';
import type { GlossaryPreview } from '@/lib/effect-glossary';
import { glossaryHref } from '@/lib/glossary-navigation';
import type { GlossarySearchOption } from '@/lib/glossary-search';
import styles from './glossary.module.css';

const batch = 48;

function ChampionPortrait({ champion }: { champion: GlossaryPreview['champions'][number] }) {
  const { name, championClass, portrait } = champion;
  const [failed, setFailed] = useState(false);
  const color = getChampionClassColors(championClass as ChampionClass)?.color ?? '#94a3b8';
  return <span className={styles.previewPortrait} title={name} style={{ '--champion-color': color } as CSSProperties}>
    {failed || portrait.startsWith('data:') ? name.charAt(0) :
      <Image src={portrait} width={36} height={36} alt="" loading="lazy" onError={() => setFailed(true)} />}
  </span>;
}

function ChampionPreview({ preview }: { preview: GlossaryPreview }) {
  const { champions, group, total } = preview;
  const qualifier = group === 'IMMUNITY' ? 'immune ' : group === 'RESISTANCE' ? 'resistant ' : '';
  return <div className={styles.championPreview}>
    <span className={styles.previewFaces} aria-hidden="true">
      {champions.map(champion => <ChampionPortrait key={champion.id} champion={champion} />)}
    </span>
    <span>{total} {qualifier}{total === 1 ? 'champion' : 'champions'}
      <span className={styles.srOnly}>{total > champions.length ? ', including ' : ', '}{champions.map(c => c.name).join(', ')}</span>
    </span>
  </div>;
}

const EffectCard = memo(function EffectCard({ effect, preview, returnTo }: {
  effect: GlossarySearchOption; preview?: GlossaryPreview; returnTo: string;
}) {
  const id = 'effect-' + effect.id;
  return <li id={id}>
    <Link prefetch={false} href={glossaryHref(effect.id, returnTo + '#' + id)} className={styles.effectCard}
      style={{ '--effect-color': effect.color } as CSSProperties}
      onNavigate={() => window.history.replaceState(window.history.state, '', '#' + id)}>
      <span className={styles.effectMedal}>
        <EffectGlyph name={effect.name} iconUrl={effect.iconUrl} categories={effect.categories.map(category => category.name)}
          color={effect.color} size={46} variant="badge" />
      </span>
      <div className={styles.effectCopy}>
        <h3>{effect.name}</h3>
        <p>{effect.description || <em>Definition not recorded</em>}</p>
      </div>
      {preview && <ChampionPreview preview={preview} />}
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
  </li>;
});

function restoreEffect(id: string) {
  const target = document.getElementById(id);
  if (!target) return false;
  target.scrollIntoView({ block: 'center' });
  target.querySelector('a')?.focus({ preventScroll: true });
  return true;
}

/** The complete ranked index already powers search. Mount more rows just before the reader reaches them. */
export function GlossaryEffectList({ effects, previews, returnTo }: {
  effects: GlossarySearchOption[]; previews: Record<number, GlossaryPreview>; returnTo: string;
}) {
  const [limit, setLimit] = useState(batch);
  const end = useRef<HTMLDivElement>(null);
  const pending = useRef('');

  useEffect(() => {
    const restore = () => {
      const match = /^#effect-(\d+)$/.exec(window.location.hash);
      if (!match) return;
      const index = effects.findIndex(effect => effect.id === Number(match[1]));
      if (index < 0 || restoreEffect(match[0].slice(1))) return;
      pending.current = match[0].slice(1);
      setLimit(current => Math.max(current, index + batch));
    };
    restore();
    window.addEventListener('hashchange', restore);
    return () => window.removeEventListener('hashchange', restore);
  }, [effects]);

  useEffect(() => {
    if (!end.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      // Defer the full fallback render until after the first paint.
      const frame = requestAnimationFrame(() => setLimit(effects.length));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setLimit(current => current + batch);
    }, { rootMargin: '900px 0px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [effects.length, limit]);

  useEffect(() => {
    if (pending.current && restoreEffect(pending.current)) pending.current = '';
  }, [limit]);

  return <>
    <ul className={styles.effectList} onFocus={event => {
      if (limit < effects.length && event.target.closest('li') === event.currentTarget.lastElementChild) setLimit(limit + batch);
    }}>
      {effects.slice(0, limit).map(effect => <EffectCard key={effect.id} effect={effect} preview={previews[effect.id]} returnTo={returnTo} />)}
    </ul>
    {limit < effects.length && <div ref={end} aria-hidden="true" />}
  </>;
}

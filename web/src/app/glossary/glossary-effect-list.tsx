'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { EffectGlyph } from '@/components/effect-glyph';
import { glossaryHref } from '@/lib/glossary-navigation';
import type { GlossarySearchOption } from '@/lib/glossary-search';
import styles from './glossary.module.css';

const batch = 48;

const EffectRow = memo(function EffectRow({ effect, returnTo }: { effect: GlossarySearchOption; returnTo: string }) {
  const id = 'effect-' + effect.id;
  return <li id={id}>
    <Link prefetch={false} href={glossaryHref(effect.id, returnTo + '#' + id)} className={styles.effectRow}
      onNavigate={() => window.history.replaceState(window.history.state, '', '#' + id)}>
      <EffectGlyph name={effect.name} iconUrl={effect.iconUrl} categories={effect.categories.map(category => category.name)}
        color={effect.color} size={36} variant="badge" />
      <div>
        <h3>{effect.name}</h3>
        <p>{effect.description || 'Definition not recorded'}</p>
      </div>
      <ChevronRight size={17} aria-hidden="true" />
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
export function GlossaryEffectList({ effects, returnTo }: { effects: GlossarySearchOption[]; returnTo: string }) {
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
      {effects.slice(0, limit).map(effect => <EffectRow key={effect.id} effect={effect} returnTo={returnTo} />)}
    </ul>
    {limit < effects.length && <div ref={end} aria-hidden="true" />}
  </>;
}

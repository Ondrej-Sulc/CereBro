'use client';

import { ArrowDown, ArrowUp, Link2, Sparkles } from 'lucide-react';
import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { GlossaryEffect } from '@/lib/data/effect-glossary';
import type { GlossaryCard } from '@/lib/data/glossary-card';
import type { GlossaryFilters } from '@/lib/effect-glossary';
import { GlossaryChampionCard } from './glossary-champion-card';
import { GlossaryChampionSources } from './glossary-champion-sources';
import styles from './glossary-champion-grid.module.css';

export function GlossaryChampionGrid({ cards, effect, filters }: {
  cards: GlossaryCard[]; effect: GlossaryEffect; filters: GlossaryFilters;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  if (selected !== null && !cards.some(card => card.id === selected)) setSelected(null);
  const anchor = useRef<{ button: HTMLButtonElement; top: number } | null>(null);
  const toggle = useCallback((id: number, button: HTMLButtonElement) => {
    anchor.current = { button, top: button.getBoundingClientRect().top };
    setSelected(previous => previous === id ? null : id);
  }, []);
  const close = () => {
    const button = anchor.current?.button;
    button?.focus({ preventScroll: true });
    anchor.current = null;
    setSelected(null);
    button?.scrollIntoView({ block: 'nearest' });
  };

  useLayoutEffect(() => {
    // Removing an earlier disclosure can move the tapped row by several hundred pixels.
    const target = anchor.current;
    if (!target?.button.isConnected) return;
    const rect = target.button.getBoundingClientRect();
    const delta = rect.top - target.top;
    if (delta) window.scrollBy(0, delta);
    if (selected !== null && target.top + rect.height + 160 > window.innerHeight) {
      target.button.scrollIntoView({ block: 'center' });
    }
  }, [selected]);

  const kit = cards.filter(card => !card.team);
  const team = cards.filter(card => card.team);
  // Very uneven groups use the full screen so a long kit list doesn't leave half the page empty.
  const stacked = Math.min(kit.length, team.length) * 3 < cards.length;
  return <div className={styles.results} onKeyDown={event => {
    if (event.key === 'Escape' && selected !== null) { event.preventDefault(); close(); }
  }}>
    <div className={styles.lanes} data-stacked={stacked}>
      {[kit, team].map((rows, index) => {
        if (!rows.length) return null;
        const needsTeam = index === 1;
        const id = needsTeam ? 'glossary-team' : 'glossary-kit';
        return <section key={id} className={styles.lane} data-team={needsTeam} aria-labelledby={id}>
          <div className={styles.laneTitle}>
            <h2 id={id} tabIndex={-1}>
              {needsTeam ? <Link2 aria-hidden size={17} /> : <Sparkles aria-hidden size={17} />}
              {needsTeam ? 'Needs a teammate' : 'In their kit'} <small>{rows.length}</small>
            </h2>
            {!!kit.length && !!team.length && (needsTeam
              ? <a href="#glossary-kit">Kit ({kit.length}) <ArrowUp aria-hidden size={14} /></a>
              : <a href="#glossary-team">Synergy ({team.length}) <ArrowDown aria-hidden size={14} /></a>)}
          </div>
          <div className={styles.grid}>
            {rows.map(card => <Fragment key={card.id}>
              <GlossaryChampionCard card={card} effect={effect} expanded={selected === card.id} onToggle={toggle} />
              {selected === card.id && <GlossaryChampionSources card={card} effectId={effect.id} filters={filters} close={close} />}
            </Fragment>)}
          </div>
        </section>;
      })}
    </div>
  </div>;
}

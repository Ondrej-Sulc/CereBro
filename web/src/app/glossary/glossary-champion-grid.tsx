'use client';

import { ArrowDown, ArrowUp, Link2, Sparkles } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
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
  const container = useRef<HTMLDivElement>(null);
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
    if (selected === null || typeof ResizeObserver === 'undefined') return;
    const panel = container.current?.querySelector<HTMLElement>('#sources-' + selected);
    const item = panel?.parentElement;
    const grid = item?.parentElement;
    if (!panel || !item || !grid) return;

    // Keep row-major DOM and keyboard order. Only the open disclosure needs measuring.
    // Let a standard grid handle one column, the final row and older browsers.
    const items = Array.from(grid.children) as HTMLElement[];
    const start = items.indexOf(item);
    const reset = () => {
      grid.style.removeProperty('--shift');
      grid.style.removeProperty('--tail');
      for (const sibling of items) sibling.removeAttribute('data-shifted');
    };
    let across = 0;
    const layout = () => {
      const columns = Number.parseInt(getComputedStyle(grid).getPropertyValue('--across'), 10) || 1;
      if (columns !== across) {
        reset();
        across = columns;
        if (across > 1) {
          for (let i = start + across; i < items.length; i += across) items[i].setAttribute('data-shifted', '');
        }
      }
      // The last row may be partial, with no sibling directly below this card.
      if (across === 1 || Math.floor(start / across) === Math.floor((items.length - 1) / across)) return;
      const height = panel.offsetHeight;
      // A partial final row may already have room for some or all of the extra height.
      const last = items[items.length - 1];
      const short = start % across > (items.length - 1) % across;
      const gap = Number.parseFloat(getComputedStyle(grid).rowGap) || 0;
      const tail = short ? Math.max(0, height - last.offsetHeight - gap) : height;
      grid.style.setProperty('--shift', height + 'px');
      grid.style.setProperty('--tail', tail + 'px');
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(panel);
    observer.observe(grid);
    return () => { observer.disconnect(); reset(); };
  }, [selected, cards]);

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
  return <div ref={container} className={styles.results} onKeyDown={event => {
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
            {rows.map(card => <article key={card.id} className={styles.entry} data-expanded={selected === card.id}>
              <GlossaryChampionCard card={card} effect={effect} expanded={selected === card.id} onToggle={toggle} />
              {selected === card.id && <GlossaryChampionSources card={card} effectId={effect.id} filters={filters} close={close} />}
            </article>)}
          </div>
        </section>;
      })}
    </div>
  </div>;
}

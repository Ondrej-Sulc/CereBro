'use client';

import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { Check, ChevronDown, Funnel, X } from 'lucide-react';
import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { EffectGlyph } from '@/components/effect-glyph';
import type { GlossaryFilters } from '@/lib/effect-glossary';
import { glossaryQuery } from '@/lib/glossary-navigation';
import type { CategoryChoice } from './glossary-categories';
import styles from './glossary-category-picker.module.css';

const Draft = createContext<{ query?: string; setQuery: (query: string) => void }>({ setQuery: () => {} });
export const useGlossaryDraft = () => useContext(Draft);

// Keep real link destinations in sync with edits, including open-in-new-tab and copy link.
export function GlossaryQueryProvider({ initialQuery, children }: { initialQuery: string; children: ReactNode }) {
  const [query, setQuery] = useState(initialQuery);
  return <Draft.Provider value={{ query, setQuery }}>{children}</Draft.Provider>;
}

const filterLabel = 'Filter by category';
const countLabel = (count: number) => `${count} ${count === 1 ? 'effect' : 'effects'}`;
const opensHere = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export function GlossaryCategoryPicker({ filters, pinned, sections }: {
  filters: GlossaryFilters;
  pinned: CategoryChoice[];
  sections: { group: string; items: CategoryChoice[] }[];
}) {
  const { query = filters.q } = useGlossaryDraft();
  const href = (category: number | null) => `${glossaryQuery('/glossary', filters, { category, q: query.trim() })}#effects-results`;
  const current = (item: CategoryChoice) => item.id === filters.category;
  const section = sections.find(({ items }) => items.some(current));
  const selected = section?.items.find(current) ?? pinned.find(current);
  const title = selected?.title ?? 'Unknown category';
  const count = selected?.count ?? 0;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState({ category: filters.category, group: section?.group ?? sections[0]?.group });
  const activeGroup = sections.some(({ group }) => group === last.group) ? last.group : sections[0]?.group;
  // Enter deep links on the corresponding tab. Pinned choices and dismissals retain the last tab.
  if (last.category !== filters.category) setLast({ category: filters.category, group: section?.group ?? last.group });

  useEffect(() => {
    if (!open || !window.matchMedia) return;
    const desktop = window.matchMedia('(min-width: 960px)');
    const onResize = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [open]);

  function choose(event: MouseEvent<HTMLAnchorElement>) {
    if (opensHere(event)) setOpen(false);
  }

  function choice(item: CategoryChoice) {
    return <Link key={item.id ?? 'all'} href={href(item.id)} prefetch={false} onClick={choose}
      className={styles.choice} data-category-choice aria-current={current(item) ? 'page' : undefined}
      aria-label={`${item.title}, ${countLabel(item.count)}`}>
      {current(item) && <Check size={17} strokeWidth={3} className={styles.check} aria-hidden="true"/>}
      <span>{item.label}</span>
      <span className={styles.samples} aria-hidden="true">
        {item.examples.map(example => <span key={example.id} title={example.name}>
          <EffectGlyph name={example.name} iconUrl={example.iconUrl} color={example.color} size={27} variant="badge"/>
        </span>)}
      </span>
      <span className={styles.count}>{item.count}</span>
    </Link>;
  }

  return <section id="effect-categories" className={styles.browser} aria-label={filterLabel}>
    <nav className={styles.sidebar} aria-label="Effect categories">
      <h2>Categories</h2>
      <div>{pinned.map(choice)}</div>
      {sections.map(({ group, items }) => <div key={group} data-group={group}>
        <h3>{group}</h3>
        {items.map(choice)}
      </div>)}
    </nav>
    <div className={styles.filters}>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger ref={trigger} data-category-picker data-selected={filters.category !== null} className={styles.pick}
          aria-label={`${filterLabel}, ${title}, ${countLabel(count)}`}>
          <Funnel size={18} aria-hidden="true"/>
          <span className={styles.pickText}>
            <span>{filterLabel}</span>
            <span className={styles.value}>{title}</span>
          </span>
          <span className={styles.count}>{count}</span>
          <ChevronDown size={18} aria-hidden="true"/>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay}/>
          <Dialog.Content className={styles.sheet} aria-describedby={undefined}>
            <div className={styles.sheetHead}>
              <Dialog.Title>Choose category</Dialog.Title>
              <Dialog.Close className={styles.close} aria-label="Close"><X size={17} aria-hidden="true"/></Dialog.Close>
            </div>
            <div className={styles.pinned}>{pinned.map(choice)}</div>
            {!!sections.length && <Tabs.Root value={activeGroup} onValueChange={group => setLast({ category: filters.category, group })}>
              <Tabs.List aria-label="Category groups" className={styles.tabs}>
                {sections.map(({ group }) => <Tabs.Trigger key={group} value={group}>{group}</Tabs.Trigger>)}
              </Tabs.List>
              <div className={styles.options}>
                {sections.map(({ group, items }) => <Tabs.Content key={group} value={group} tabIndex={-1}>
                  {items.map(choice)}
                </Tabs.Content>)}
              </div>
            </Tabs.Root>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {filters.category !== null && <Link prefetch={false} className={styles.reset} href={href(null)} aria-label="Clear category"
        onClick={event => {
          if (opensHere(event)) trigger.current?.focus({ preventScroll: true });
        }}><X size={18} aria-hidden="true"/></Link>}
    </div>
  </section>;
}

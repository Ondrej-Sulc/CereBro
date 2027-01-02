import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Guide } from '@/lib/data/effect-guides';
import { guideChampionLabel } from '@/lib/effect-guide-ui';
import styles from './guides.module.css';

type Entry = Guide['entries'][number];

// Guide hit boxes include the teammate strip. As in the poster renderer, the main
// portrait is centered at the top and no wider than the smallest box on that row.
// Reuse the downloaded poster instead of requesting up to 200 portrait files.
function thumbnails(guide: Guide) {
  const widths = new Map<number, number>();
  for (const { rect: [, y, w] } of guide.entries) widths.set(y, Math.min(w, widths.get(y) ?? w));
  return new Map(guide.entries.map(({ name, conditions, portraitSize, rect: [x, y, w, h] }) => {
    // The small partner heads overlap the bottom edge of synergy portraits.
    const inset = conditions[0].needs.length ? (guide.entries.length > 65 ? 32 : 39) : 0;
    const side = portraitSize ?? Math.min(widths.get(y) ?? w, h - inset);
    const left = x + (w - side) / 2;
    return [name, {
      backgroundImage: 'url("/effect-guides/' + guide.slug + '.webp")',
      backgroundSize: (1080 / side) * 100 + '% auto',
      backgroundPosition: (left / (1080 - side)) * 100 + '% ' + (y / (1920 - side)) * 100 + '%',
    }];
  }));
}

export function GuideChampionRail({ guide, entries, entry, onChoose }: {
  guide: Guide; entries: Entry[]; entry: Entry; onChoose: (choice: Entry) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const pictures = useMemo(() => thumbnails(guide), [guide]);
  const index = entries.indexOf(entry);

  useLayoutEffect(() => {
    const container = list.current;
    const active = container?.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    if (!active || !container) return;
    // Do not scroll the poster, the page, or the document behind the sheet.
    const reveal = () => {
      const area = container.getBoundingClientRect();
      const bounds = active.getBoundingClientRect();
      if (bounds.left < area.left || bounds.right > area.right) {
        container.scrollLeft += bounds.left - area.left - (area.width - bounds.width) / 2;
      }
      if (bounds.top < area.top || bounds.bottom > area.bottom) {
        container.scrollTop += bounds.top - area.top - (area.height - bounds.height) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [entry, entries]);

  if (entries.length < 2) return null;
  const select = (i: number, focus = false) => {
    const next = (i + entries.length) % entries.length;
    onChoose(entries[next]);
    if (focus) list.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
  };

  return <nav className={styles.rail} aria-label="Guide champions">
    <button type="button" aria-label="Previous champion" onClick={() => select(index - 1)}>
      <ChevronLeft size={18} aria-hidden />
    </button>
    <span className={styles.position}>{index + 1} / {entries.length}</span>
    <div ref={list} className={styles.choices} onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const keys: Record<string, number> = {
        ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1,
        Home: 0, End: entries.length - 1,
      };
      if (keys[event.key] === undefined) return;
      event.preventDefault();
      select(keys[event.key], true);
    }}>
      {entries.map(choice => <button key={choice.name} type="button" tabIndex={choice === entry ? 0 : -1}
        title={guideChampionLabel(choice.name)} aria-label={'Show ' + guideChampionLabel(choice.name)} aria-pressed={choice === entry} onClick={() => onChoose(choice)}>
        <span aria-hidden className={styles.thumbnail} style={pictures.get(choice.name)} />
        <span className={styles.choiceName}>{guideChampionLabel(choice.name)}</span>
      </button>)}
    </div>
    <button className={styles.forward} type="button" aria-label="Next champion" onClick={() => select(index + 1)}>
      <ChevronRight size={18} aria-hidden />
    </button>
  </nav>;
}

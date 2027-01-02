import { useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import type { Guide } from "@/lib/data/effect-guides";
import { posterCrop } from "@/lib/effect-guide-ui";
import styles from "./guides.module.css";

export type Counter = { id: number; name: string };

export function CounterIcon({ guide, id }: { guide: Guide; id: number }) {
  const sample = guide.mechanics?.icons[id];
  if (!sample) return null;
  const [x, y, side] = sample;
  return <span aria-hidden="true" data-counter-icon={id} className={styles.counterIcon}
    style={posterCrop(guide.slug, x, y, side)}/>;
}

function countersFor(guide: Guide) {
  const counts = new Map<number, Counter & { count: number }>();
  for (const { conditions } of guide.entries) {
    const seen = new Set<number>();
    for (const { source } of conditions) {
      if (!source || seen.has(source.id)) continue;
      seen.add(source.id);
      const { id, name } = source;
      counts.set(id, { id, name, count: (counts.get(id)?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"));
}

export function CounterKey({ guide, active, onSelect }: {
  guide: Guide; active?: Counter; onSelect: (counter: Counter) => void;
}) {
  const counters = useMemo(() => countersFor(guide), [guide]);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    trigger.current?.scrollIntoView?.({ block: "nearest" });
  }
  function select(counter: Counter) {
    onSelect(counter);
    close();
  }
  return <div className={styles.counterKey} onKeyDown={e => { if (e.key === "Escape" && open) close(); }}>
    <div className={styles.keyBar}>
      <button ref={trigger} aria-controls="counter-effects" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={styles.samples}>
          {(active ? [active] : counters.slice(0, 3)).map(({ id }) => <CounterIcon key={id} guide={guide} id={id}/>)}
        </span>
        {active ? active.name : "Counter icons"}
        <ChevronDown size={16} aria-hidden/>
      </button>
      {active && <button aria-label={"Clear " + active.name + " highlight"} onClick={() => select(active)}>
        <X size={17} aria-hidden/>
      </button>}
    </div>
    <div id="counter-effects" hidden={!open}>
      <p>Pick an effect to highlight its champions. A gold ring means the effect needs a synergy.</p>
      <div role="group" aria-label="Highlight champions by counter effect" className={styles.counterList}>
        {counters.map(counter => <button key={counter.id} aria-pressed={counter.id === active?.id}
          onClick={() => select(counter)}>
          <CounterIcon guide={guide} id={counter.id}/>
          {counter.name} <span className={styles.count}>{counter.count}</span>
        </button>)}
      </div>
    </div>
  </div>;
}

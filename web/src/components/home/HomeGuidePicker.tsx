"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronRight, Search, ShieldCheck, Sparkles, Swords, X } from "lucide-react";
import { guideSearch } from "@/lib/effect-guide-ui";
import styles from "./home-effects.module.css";

const icons = { Counter: ShieldCheck, Inflict: Swords, Gain: Sparkles };
export type GuideLink = { effect: string; slug: string; action: keyof typeof icons; count: number };
const filters = ["All", "Counter", "Inflict", "Gain"] as const;
const libraryModes = { All: "all", Counter: "counters", Inflict: "inflicts", Gain: "gains" } as const;

function GuideList({ guides }: { guides: GuideLink[] }) {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const q = query.trim().toLowerCase();
  const matches = guides.filter(guide =>
    (filter === "All" || guide.action === filter) && guide.effect.toLowerCase().includes(q)
  );
  // Keep Shock above Neuroshock, preserving alphabetical order within each group.
  if (q) matches.sort((a, b) => Number(b.effect.toLowerCase().startsWith(q)) - Number(a.effect.toLowerCase().startsWith(q)));

  return (
    <>
      <label className={styles.search}>
        <Search size={19} aria-hidden="true" />
        <input ref={search} type="search" aria-label="Find a guide by effect" placeholder="Find a guide by effect"
          value={query} maxLength={100} onChange={event => setQuery(event.target.value)} />
      </label>
      <div role="group" aria-label="Guide type" className={styles.filters}>
        {filters.map(type => (
          <button key={type} type="button" aria-pressed={filter === type} onClick={() => setFilter(type)}>
            {type === "All" ? type : type + "s"}
          </button>
        ))}
      </div>
      <div className={styles.total}>
        <Dialog.Description aria-live="polite">
          {matches.length ? `${matches.length} ${matches.length === 1 ? "guide" : "guides"}` : "No matching guides"}
        </Dialog.Description>
        <Link prefetch={false} href={"/effect-guides" + guideSearch({ query: query.trim(), mode: libraryModes[filter] })}>
          Open library <ChevronRight size={16} aria-hidden />
        </Link>
      </div>
      {matches.length === 0 ? (
        <button type="button" className={styles.clear} onClick={() => {
          setQuery("");
          setFilter("All");
          search.current?.focus();
        }}>Clear filters</button>
      ) : <ul key={filter + ":" + q} className={styles.results} aria-label="Matching guides">
        {matches.map(({ effect, slug, action, count }) => {
          const Icon = icons[action];
          return (
            <li key={slug}>
              <Link href={`/glossary/guides/${slug}`} prefetch={false}>
                <span data-action={action}><Icon size={16} aria-hidden="true" />{action}</span>
                <strong>{effect}</strong>
                <small>{count} {count === 1 ? "champion" : "champions"}</small>
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>}
    </>
  );
}

export function HomeGuidePicker({ guides, className, children }: { guides: GuideLink[]; className: string; children: ReactNode }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className={className}>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.picker} onOpenAutoFocus={event => {
          // Leave the keyboard closed on touchscreens so players can browse first.
          if (window.matchMedia?.("(pointer: fine)").matches && event.target instanceof HTMLElement) {
            event.preventDefault();
            event.target.querySelector("input")?.focus();
          }
        }}>
          <div className={styles.pickerHeader}>
            <Dialog.Title>Effect Guides</Dialog.Title>
            <Dialog.Close aria-label="Close guides"><X size={20} aria-hidden="true" /></Dialog.Close>
          </div>
          <GuideList guides={guides} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

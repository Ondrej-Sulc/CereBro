"use client";

import { useOptimistic, useTransition, type ReactElement, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { LoaderCircle, Search, SlidersHorizontal, Video, X } from "lucide-react";
import { archiveQuery, defaultAdvanced, type ArchiveFilters } from "@/lib/war-archive-filters";
import { ActiveFilterChips } from "./search-filters/ActiveFilterChips";
import { AdvancedFilters } from "./search-filters/AdvancedFilters";
import { FightSearch, type SearchChampion } from "./search-filters/FightSearch";
import styles from "./search-filters/filters.module.css";

interface SearchFiltersProps {
  champions: SearchChampion[];
  availableSeasons: number[];
  playerName?: string;
  allianceName?: string;
  filters: ArchiveFilters;
  resultCount: number;
}

function FilterSheet({ title, trigger, children }: { title: string; trigger: ReactElement; children: ReactNode }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.sheet} aria-describedby={undefined}
          onOpenAutoFocus={event => {
            const input = (event.target as HTMLElement).querySelector("input");
            if (input) {
              event.preventDefault();
              input.focus();
            }
          }}>
          <header className={styles.header}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close"><X size={20} /></Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SearchFilters({ champions, filters, resultCount, ...options }: SearchFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [active, setActive] = useOptimistic(filters);
  const advancedCount = (Object.keys(defaultAdvanced) as (keyof typeof defaultAdvanced)[])
    .filter(key => key === "season" ? active.season.length : active[key] !== defaultAdvanced[key]).length;

  function apply(next: ArchiveFilters) {
    const query = archiveQuery(next);
    startTransition(() => {
      setActive(next);
      router.push(query ? `/war-videos?${query}` : "/war-videos", { scroll: false });
    });
  }

  return (
    <div className={styles.toolbar} role="search" aria-label="War Archive" aria-busy={pending}>
      <FilterSheet title="Find a fight" trigger={
        <button type="button" className={styles.search}>
          {pending ? <LoaderCircle size={18} className="animate-spin" /> : <Search size={18} />}
          Champion or node
        </button>
      }>
        <FightSearch champions={champions} filters={active} onApply={apply} />
      </FilterSheet>
      <FilterSheet title="Filters" trigger={
        <button type="button" className={styles.filters} aria-label="Filters">
          <SlidersHorizontal size={16} />Filters
          {advancedCount > 0 && <span>{advancedCount}</span>}
        </button>
      }>
        <AdvancedFilters {...options} filters={active} resultCount={pending ? undefined : resultCount} onApply={apply} />
      </FilterSheet>
      <div className={styles.chips}>
        <button type="button" aria-pressed={active.hasVideo} onClick={() => apply({ ...active, hasVideo: !active.hasVideo })}>
          <Video size={15} />Videos only
        </button>
        <ActiveFilterChips filters={active} onApply={apply} />
      </div>
    </div>
  );
}

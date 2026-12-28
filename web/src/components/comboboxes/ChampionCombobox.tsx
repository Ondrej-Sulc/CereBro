"use client";
import * as React from "react";
import { ChevronsUpDown, X } from "lucide-react";
import Image from "next/image";
import { PickerGroup, PickerOption, SearchPanel, type PickerHeading } from "./picker-panel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";

import { Popover, PopoverTrigger } from "@/components/ui/popover";

import type { RosterInfo } from "@/lib/war-briefing";
import type { ChampionClass } from "@prisma/client";
import type { ChampionImages } from "@/types/champion";
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { GroupedVirtuoso } from "react-virtuoso";
import { getChampionClassColors } from "@/lib/championClassHelper";
import Fuse from "fuse.js";

export interface ChampionComboboxOption {
  id: string | number;
  name: string;
  class?: ChampionClass;
  images?: Partial<ChampionImages> | null;
  portraitUrl?: string | null;
  group?: string;
  indicator?: React.ReactNode;
  rankData?: RosterInfo;
}

interface ChampionComboboxProps {
  champions: ChampionComboboxOption[];
  value: string;
  onSelect: (value: string) => void;
  panel?: PickerHeading;
  placeholder?: string;
  className?: string;
  id?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  activeChampionIds?: Set<string>;
  disabled?: boolean;
  /** Use a custom button for compact pickers while keeping the full search panel. */
  trigger?: React.ReactElement;
  /** Hide only the closed trigger's portrait; dropdown options retain theirs. */
  showSelectedPortrait?: boolean;
}

export const ChampionCombobox = React.memo(function ChampionCombobox({
  champions,
  value,
  onSelect,
  panel,
  placeholder = "Select a champion...",
  className,
  id,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  activeChampionIds,
  disabled,
  trigger,
  showSelectedPortrait = true,
}: ChampionComboboxProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? controlledOnOpenChange! : setInternalOpen;
  const [search, setSearch] = React.useState("");
  const [showOnlyActive, setShowOnlyActive] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!open) {
      setSearch("");
    }
  }, [open]);

  const handleSelect = React.useCallback(
    (championId: string) => {
      onSelect(championId);
      setSearch(""); // Clear search on select
      setOpen(false);
    },
    [onSelect, setOpen]
  );

  const handleClear = React.useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect("");
    },
    [onSelect]
  );

  const fuse = React.useMemo(() => {
    return new Fuse(champions, {
      keys: ["name"],
      threshold: 0.3,
      distance: 100,
      ignoreLocation: true,
    });
  }, [champions]);

  const { flatItems, groupCounts, groupNames } = React.useMemo(() => {
    let filtered = champions;

    if (showOnlyActive && activeChampionIds) {
      filtered = filtered.filter((c) => activeChampionIds.has(String(c.id)));
    }

    if (search) {
      filtered = fuse.search(search).map(result => result.item);
      // Re-filter by active if needed after fuzzy search
      if (showOnlyActive && activeChampionIds) {
        filtered = filtered.filter((c) => activeChampionIds.has(String(c.id)));
      }
    }

    const groups: Record<string, typeof champions> = {};

    const groupOrder: string[] = [];

    filtered.forEach((c) => {
      const g = c.group || "Champions";

      if (!groups[g]) {
        groups[g] = [];
        groupOrder.push(g);
      }
      groups[g].push(c);
    });

    const flat: typeof champions = [];
    const counts: number[] = [];

    groupOrder.forEach((g) => {
      flat.push(...groups[g]);
      counts.push(groups[g].length);
    });

    return { flatItems: flat, groupCounts: counts, groupNames: groupOrder };
  }, [champions, search, showOnlyActive, activeChampionIds, fuse]);

  const selectedChampion = React.useMemo(
    () => (value ? champions.find((c) => String(c.id) === value) : null),
    [value, champions]
  );

  const listHeight = Math.min(flatItems.length * (panel ? 56 : 52) + groupNames.length * 28, panel ? 332 : 300);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        {trigger ?? (
        <Button
          id={id}
          variant="outline"
          role="combobox"
          aria-label={panel && [panel.title, selectedChampion?.name].filter(Boolean).join(", ")}
          aria-expanded={open}
          className={cn(
            "w-full justify-between pr-2 pl-0 rounded-full h-auto min-h-[44px] py-1",
            className
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2 w-full overflow-hidden">
            {selectedChampion ? (
              <>
                {showSelectedPortrait && <div
                  className={cn(
                    "relative h-9 w-9 rounded-full overflow-hidden flex-shrink-0 bg-slate-800",
                    getChampionClassColors(selectedChampion.class).border
                  )}
                >
                  <Image
                    src={selectedChampion.portraitUrl ?? getChampionImageUrlOrPlaceholder(
                      selectedChampion.images,
                      "128"
                    )}
                    alt={selectedChampion.name}
                    fill
                    className="object-cover"
                  />
                </div>}

                <span
                  className={cn(
                    "font-bold text-sm text-left whitespace-normal leading-tight line-clamp-2",
                    !showSelectedPortrait && "pl-3",
                    getChampionClassColors(selectedChampion.class).text
                  )}
                >
                  {selectedChampion.name}
                </span>
                {selectedChampion.indicator}
              </>
            ) : (
              <span className="text-slate-500 text-sm pl-3 truncate">
                {placeholder}
              </span>
            )}
          </div>

          <div className="flex items-center ml-1 shrink-0">
            {value ? (
              <div
                role="button"
                aria-label="Clear champion"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    onSelect("");
                  }
                }}
                onClick={handleClear}
                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-300"
              >
                <X className="h-4 w-4" />
              </div>
            ) : (
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            )}
          </div>
        </Button>
        )}
      </PopoverTrigger>
      <SearchPanel
        panel={panel} placeholder={panel ? "Search champions" : "Search champion..."} search={search} onSearch={setSearch}
        defaultClassName={cn("p-0", trigger ? "w-[min(21rem,calc(100vw-2rem))]" : "w-[--radix-popover-trigger-width]")}
        empty={flatItems.length === 0} emptyLabel={search ? "No matching champions" : "No champions available"}
      >
        {activeChampionIds && activeChampionIds.size > 0 && (
          <div className="px-2 py-2 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
            <span className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
              Filter
            </span>

            <Button
              variant={showOnlyActive ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setShowOnlyActive(!showOnlyActive)}
              className="h-6 text-[10px] px-2"
            >
              {showOnlyActive ? "All Champions" : "Active Only"}
            </Button>
          </div>
        )}

        {flatItems.length === 0 && (
          <CommandEmpty>No champion found.</CommandEmpty>
        )}

        <CommandGroup className="overflow-visible">
          <div style={{ height: listHeight }}>
            {!mounted ? (
              <div className="p-4 text-center text-xs text-muted-foreground">Loading...</div>
            ) : (
              <GroupedVirtuoso
                key={panel ? search : undefined}
                style={{ height: listHeight }}
                groupCounts={groupCounts}
                groupContent={(index: number) => panel ? (
                  <PickerGroup name={groupNames[index]} count={groupCounts[index]} />
                ) : (
                  <div className="bg-slate-950/95 backdrop-blur text-[10px] font-bold text-slate-500 uppercase tracking-wider px-3 py-1.5 border-b border-slate-800 sticky top-0 z-10">
                    {groupNames[index]}
                  </div>
                )}
                itemContent={(index: number) => {
                  const item = flatItems[index];

                  const colors = getChampionClassColors(item.class);
                  const portrait = item.portraitUrl ?? getChampionImageUrlOrPlaceholder(item.images, "64");

                  if (panel) return (
                    <PickerOption key={item.id} id={String(item.id)} name={item.name} color={colors.color}
                      image={portrait} picked={String(item.id) === value} onSelect={() => handleSelect(String(item.id))}
                      rank={item.rankData} indicator={item.indicator} />
                  );

                  return (
                    <CommandItem
                      key={item.id}
                      value={item.name}
                      onSelect={() => handleSelect(String(item.id))}
                      className="flex items-center gap-2 cursor-pointer h-auto py-2"
                    >
                      <div
                        className={cn(
                          "relative h-8 w-8 rounded-full overflow-hidden flex-shrink-0 bg-slate-800 border-2",
                          colors.border
                        )}
                      >
                        <Image
                          src={portrait}
                          alt={item.name}
                          fill
                          className="object-cover"
                        />
                      </div>

                      <span
                        className={cn(
                          "font-medium text-sm leading-tight whitespace-normal",
                          colors.text
                        )}
                      >
                        {item.name}
                      </span>
                      {item.indicator}
                    </CommandItem>
                  );
                }}
              />
            )}
          </div>
        </CommandGroup>
      </SearchPanel>
    </Popover>
  );
});

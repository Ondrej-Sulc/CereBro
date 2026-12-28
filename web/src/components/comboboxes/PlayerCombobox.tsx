"use client"

import * as React from "react"
import { ChevronsUpDown, X, Users } from "lucide-react"
import Image from "next/image";

import { PickerOption, SearchPanel, type PickerHeading } from "./picker-panel";
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command"
import {
  Popover,
  PopoverTrigger,
} from "@/components/ui/popover"
import { PlayerWithRoster } from "@cerebro/core/data/war-planning/types"; // Or import from @prisma/client if simpler, but we need the type with roster
import { Virtuoso } from "react-virtuoso";
import { AttackPreferenceBadge } from "@/components/war-planning/attack-preference-badge";

interface PlayerComboboxProps {
  players: (Pick<PlayerWithRoster, "id" | "ingameName" | "avatar" | "attackPreferences"> & Partial<Pick<PlayerWithRoster, "roster">>)[];
  value: PlayerWithRoster["id"] | undefined;
  onSelect: (value: PlayerWithRoster["id"] | undefined) => void;
  panel?: PickerHeading;
  placeholder?: string;
  label?: string;
  className?: string;
  attackerId?: number; // To show rank info
  compact?: boolean;
  disabled?: boolean;
  showAttackReservationMarker?: boolean;
  showAttackPreferenceMarker?: boolean;
  playerIndicator?: (id: string) => React.ReactNode;
}

function compareRosterEntries(
  a: PlayerWithRoster["roster"][number],
  b: PlayerWithRoster["roster"][number]
) {
  if (a.stars !== b.stars) return b.stars - a.stars;
  if (a.rank !== b.rank) return b.rank - a.rank;
  if (a.isAscended !== b.isAscended) return a.isAscended ? -1 : 1;
  if (a.isAwakened !== b.isAwakened) return a.isAwakened ? -1 : 1;
  return b.sigLevel - a.sigLevel;
}

export const PlayerCombobox = React.memo(function PlayerCombobox({
  players,
  value,
  onSelect,
  panel,
  placeholder = "Select player...",
  label,
  className,
  attackerId,
  compact,
  disabled,
  showAttackReservationMarker = false,
  showAttackPreferenceMarker = false,
  playerIndicator,
}: PlayerComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    if (!open) {
      setSearch("");
    }
  }, [open]);

  const handleSelect = React.useCallback((playerId: PlayerWithRoster["id"]) => {
    onSelect(playerId);
    setOpen(false);
  }, [onSelect]);

  const handleClear = React.useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect(undefined);
  }, [onSelect]);

  const filteredPlayers = React.useMemo(() => {
    const searchLower = search.toLowerCase();
    return players.filter(player => player.ingameName.toLowerCase().includes(searchLower));
  }, [players, search]);

  const selectedPlayer = React.useMemo(
    () => value != null ? players.find(p => p.id === value) : null,
    [value, players]
  );
  const listHeight = Math.min(filteredPlayers.length * (panel ? 56 : 46), panel ? 332 : 300);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-label={label || panel ? [label ?? panel?.title, selectedPlayer?.ingameName].filter(Boolean).join(", ") : undefined}
          aria-expanded={open}
          className={cn(
              "w-full justify-between pr-2 pl-0 rounded-full",
              compact ? "h-8 text-xs" : "",
              className
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2 truncate ">
             {selectedPlayer ? (
                <>
                    {selectedPlayer.avatar ? (
                        <div className={cn("relative rounded-full overflow-hidden flex-shrink-0 bg-slate-800 ml-1", compact ? "h-5 w-5" : "h-6 w-6")}>
                            <Image
                                src={selectedPlayer.avatar}
                                alt={selectedPlayer.ingameName}
                                fill
                                unoptimized
                                sizes="24px"
                                className="object-cover"
                            />
                        </div>
                    ) : (
                        <Users className={cn("text-slate-400 ml-2", compact ? "h-4 w-4" : "h-5 w-5")} />
                    )}
                    <span className="truncate">{selectedPlayer.ingameName}</span>
                </>
             ) : (
                <span className="pl-3 text-slate-500">{placeholder}</span>
             )}
          </div>

          {!disabled && <div className="flex items-center ml-2">
            {value ? (
              <div
                role="button"
                aria-label="Clear player"
                tabIndex={0}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    onSelect(undefined);
                  }
                }}
                onClick={handleClear}
                className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </div>
            ) : (
                <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            )}
          </div>}
        </Button>
      </PopoverTrigger>
      <SearchPanel
        panel={panel} placeholder={panel ? "Search players" : "Search player..."} search={search} onSearch={setSearch}
        defaultClassName="w-[--radix-popover-trigger-width] p-0"
        empty={filteredPlayers.length === 0} emptyLabel={search ? "No matching players" : "No players available"}
      >
        {filteredPlayers.length === 0 && <CommandEmpty>No players found.</CommandEmpty>}
        <CommandGroup className="overflow-visible">
          <Virtuoso
            key={panel ? search : undefined}
            style={{ height: listHeight }}
            totalCount={filteredPlayers.length}
            itemContent={(index) => {
              const p = filteredPlayers[index];
              const rank = attackerId == null ? undefined
                : p.roster?.filter(r => r.championId === attackerId).sort(compareRosterEntries)[0];
              const markers = <>
                {playerIndicator?.(p.id)}
                {showAttackReservationMarker && rank?.reservedForAttack && (
                  <span className="text-xs text-amber-400 ml-1" aria-label="Reserved for attack">⚔️</span>
                )}
                {showAttackPreferenceMarker && p.attackPreferences?.some(pref => pref.championId === attackerId) && (
                  <AttackPreferenceBadge />
                )}
              </>;

              if (panel) return (
                <PickerOption key={p.id} id={p.id} name={p.ingameName} image={p.avatar}
                  rank={rank} picked={p.id === value} onSelect={() => handleSelect(p.id)} indicator={markers} />
              );

              return (
                <CommandItem key={p.id} value={p.ingameName} onSelect={() => handleSelect(p.id)}
                  className="flex items-center gap-2 cursor-pointer">
                  <div className="relative h-6 w-6 rounded-full overflow-hidden flex-shrink-0 bg-slate-800">
                    {p.avatar ? (
                      <Image src={p.avatar} alt={p.ingameName} fill unoptimized sizes="24px" className="object-cover" />
                    ) : (
                      <Users className="h-4 w-4 m-1 text-slate-400" />
                    )}
                  </div>
                  <span className="truncate">
                    {p.ingameName}
                    {rank && (
                      <span className="text-xs text-muted-foreground ml-1">
                        ({rank.stars}* R{rank.rank}{rank.isAscended && rank.ascensionLevel > 0 && ` A${rank.ascensionLevel}`}{rank.isAwakened && rank.sigLevel > 0 && ` S${rank.sigLevel}`})
                      </span>
                    )}
                  </span>
                  {markers}
                </CommandItem>
              );
            }}
          />
        </CommandGroup>
      </SearchPanel>
    </Popover>
  );
});

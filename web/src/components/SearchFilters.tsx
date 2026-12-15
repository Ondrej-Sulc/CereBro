"use client";

import { ChevronDown, ChevronUp, Filter, Video, X } from "lucide-react";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { Champion } from "@/types/champion";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Player, Alliance } from "@prisma/client";
import { useSearchFilters } from "@/hooks/use-search-filters";
import { ActiveFilterChips } from "@/components/search-filters/ActiveFilterChips";
import { AdvancedFilters } from "@/components/search-filters/AdvancedFilters";

interface SearchFiltersProps {
  champions: Pick<Champion, "id" | "name" | "class" | "images">[];
  availableSeasons: number[];
  currentUser?: (Player & { alliance: Alliance | null }) | null;
}

export function SearchFilters({
  champions,
  availableSeasons,
  currentUser,
}: SearchFiltersProps) {
  const { state, setters, computed } = useSearchFilters({
    champions,
  });

  const {
    mapType,
    attackerId,
    defenderId,
    node,
    hasVideo,
    outcome,
    showAdvanced,
    selectedSeasons,
    war,
    tier,
    player,
    alliance,
    battlegroup,
  } = state;

  const {
    setMapType,
    setAttackerId,
    setDefenderId,
    setNode,
    setHasVideo,
    setOutcome,
    setShowAdvanced,
    clearAll,
    setSelectedSeasons,
    setWar,
    setTier,
    setPlayer,
    setAlliance,
    setBattlegroup,
  } = setters;

  const {
    isPending,
    activeAdvancedCount,
    activeFilters,
    warOptions,
    tierOptions,
  } = computed;

  const hasAnyMainFilter = attackerId || defenderId || node || hasVideo || outcome || activeAdvancedCount > 0;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 w-full max-w-[1600px] mx-auto transition-opacity duration-200",
        isPending && "opacity-70 pointer-events-none"
      )}
    >
      <div className="flex flex-col gap-2 rounded-2xl border border-[#304665] bg-[#0e192e] p-3 lg:flex-row lg:items-center">
        <div className="flex gap-2">
          <div className="flex min-h-11 flex-1 items-stretch rounded-lg border border-[#39506e] bg-[#071123] p-1 lg:flex-none">
            {(["STANDARD", "BIG_THING"] as const).map(map => (
              <button
                key={map}
                onClick={() => setMapType(map)}
                aria-pressed={mapType === map}
                className="flex-1 whitespace-nowrap rounded-md px-2 text-sm font-semibold text-slate-300 hover:text-white aria-pressed:bg-[#1a4263] aria-pressed:text-sky-200"
              >
                {map === "STANDARD" ? "Standard" : "Big Thing"}
              </button>
            ))}
          </div>
          <label className="flex w-[88px] shrink-0 items-center whitespace-nowrap gap-1 rounded-lg border border-[#39506e] bg-[#071123] pl-2 text-sm font-semibold text-slate-300 focus-within:ring-2 focus-within:ring-sky-300">
            Node
            <input inputMode="numeric" placeholder="#" value={node} onChange={(e) => setNode(e.target.value)}
              className="min-h-10 w-0 flex-1 min-w-0 bg-transparent text-center text-base text-white outline-none placeholder:text-slate-400" />
          </label>
        </div>

        <div className={cn("flex w-full min-w-0 flex-1 items-center gap-2",
          (attackerId || defenderId) && "max-sm:flex-col")}>
          <div className="w-full min-w-0 flex-1">
            <ChampionCombobox champions={champions} value={attackerId} onSelect={setAttackerId}
              placeholder="Attacker" className="w-full rounded-lg border-[#39506e] bg-[#071123] [&_.text-slate-500]:text-slate-300" />
          </div>
          <span className={cn("text-xs font-bold text-slate-400", (attackerId || defenderId) && "max-sm:hidden")}>VS</span>
          <div className="w-full min-w-0 flex-1">
            <ChampionCombobox champions={champions} value={defenderId} onSelect={setDefenderId}
              placeholder="Defender" className="w-full rounded-lg border-[#39506e] bg-[#071123] [&_.text-slate-500]:text-slate-300" />
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button variant="outline" aria-pressed={hasVideo} onClick={() => setHasVideo(!hasVideo)}
            className="h-11 flex-1 gap-1.5 border-[#39506e] bg-[#071123] px-2 text-slate-200 aria-pressed:border-sky-400 aria-pressed:bg-sky-950 aria-pressed:text-sky-200">
            <Video className={cn("h-4 w-4", hasVideo && "fill-current")} />Videos only
          </Button>
          <Button variant="ghost" aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}
            className={cn("h-11 flex-1 gap-1 px-2", showAdvanced || activeAdvancedCount ? "bg-sky-950 text-sky-200" : "text-slate-200")}>
            <Filter className="h-4 w-4" />Filters
            {activeAdvancedCount > 0 && <Badge className="bg-sky-900 px-1.5 text-sky-100">{activeAdvancedCount}</Badge>}
            {showAdvanced ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </Button>
          {hasAnyMainFilter && (
            <Button variant="ghost" aria-label="Clear all filters" title="Clear all filters" onClick={clearAll}
              className="h-11 w-10 p-0 text-slate-300 hover:text-red-300"><X className="h-4 w-4" /></Button>
          )}
        </div>
      </div>

      {/* Active Filters List */}
      <ActiveFilterChips activeFilters={activeFilters} />

      {/* Secondary / Advanced Filters */}
      {showAdvanced && (
        <AdvancedFilters
          selectedSeasons={selectedSeasons}
          war={war}
          tier={tier}
          player={player}
          alliance={alliance}
          battlegroup={battlegroup}
          outcome={outcome}
          setSelectedSeasons={setSelectedSeasons}
          setWar={setWar}
          setTier={setTier}
          setPlayer={setPlayer}
          setAlliance={setAlliance}
          setBattlegroup={setBattlegroup}
          setOutcome={setOutcome}
          availableSeasons={availableSeasons}
          warOptions={warOptions}
          tierOptions={tierOptions}
          currentUser={currentUser}
        />
      )}
    </div>
  );
}

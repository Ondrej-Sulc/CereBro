import { useState, useEffect, memo } from "react";
import { War } from "@prisma/client";
import type { WarMapType } from "@prisma/client";
import {
  HistoricalFightStat,
  HistoricalNodeDefenseStat,
  getHistoricalCounters,
  getHistoricalNodeDefenseStats,
} from "@/app/planning/history-actions";
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronRight, History, PlayCircle, Settings2, Users } from "lucide-react";
import Image from "next/image";
import { cn } from "@/lib/utils";

interface NodeHistoryProps {
  revision?: number;
  nodeId: number | null;
  defenderId?: number;
  currentWar?: War;
  historyContext?: {
    warTier?: number | null;
    allianceId?: string | null;
    mapType?: WarMapType | null;
  };
  filters: {
    onlyCurrentTier: boolean;
    onlyAlliance: boolean;
    minSeason: number | undefined;
  };
  onFiltersChange: React.Dispatch<React.SetStateAction<{
    onlyCurrentTier: boolean;
    onlyAlliance: boolean;
    minSeason: number | undefined;
  }>>;
  cache: React.MutableRefObject<Map<string, HistoricalFightStat[]>>;
  tierFilterLabel?: string;
}

interface NodeDefenseHistoryProps {
  nodeId: number | null;
  historyContext?: {
    warTier?: number | null;
    allianceId?: string | null;
    mapType?: WarMapType | null;
  };
  filters: {
    onlyCurrentTier: boolean;
    onlyAlliance: boolean;
    minSeason: number | undefined;
  };
  onFiltersChange: React.Dispatch<React.SetStateAction<{
    onlyCurrentTier: boolean;
    onlyAlliance: boolean;
    minSeason: number | undefined;
  }>>;
  cache: React.MutableRefObject<Map<string, HistoricalNodeDefenseStat[]>>;
  tierFilterLabel?: string;
}

export function NodeHistory({
  nodeId,
  defenderId,
  currentWar,
  historyContext,
  filters,
  onFiltersChange,
  cache,
  revision,
  tierFilterLabel = "Current Tier Only",
}: NodeHistoryProps) {
  const [history, setHistory] = useState<HistoricalFightStat[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const warTier = historyContext?.warTier ?? currentWar?.warTier;
  const allianceId = historyContext?.allianceId ?? currentWar?.allianceId;
  const mapType = historyContext?.mapType ?? currentWar?.mapType;

  // Fetch history when defender changes (with debounce and cache)
  useEffect(() => {
    if (!nodeId || !defenderId) {
      setHistory([]);
      return;
    }

    const filtersKey = JSON.stringify(filters);
    const contextKey = JSON.stringify({ warTier, allianceId, mapType, revision });
    const cacheKey = `${nodeId}-${defenderId}-${filtersKey}`;
    const scopedCacheKey = `${cacheKey}-${contextKey}`;

    if (cache.current.has(scopedCacheKey)) {
      setHistory(cache.current.get(scopedCacheKey)!);
      return;
    }

    setIsLoading(true);
    const timer = setTimeout(async () => {
      try {
        const stats = await getHistoricalCounters(nodeId, defenderId, {
          minTier: filters.onlyCurrentTier && warTier ? warTier : undefined,
          maxTier: filters.onlyCurrentTier && warTier ? warTier : undefined,
          allianceId: filters.onlyAlliance && allianceId ? allianceId : undefined,
          minSeason: filters.minSeason,
          mapType: mapType ?? undefined,
        });
        cache.current.set(scopedCacheKey, stats);
        setHistory(stats);
      } catch (error) {
        console.error("Failed to fetch history:", error);
      } finally {
        setIsLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [nodeId, defenderId, filters, cache, warTier, allianceId, mapType, revision]);

  if (!defenderId) return null;

  return (
    <div className="border-t border-slate-700/70 pt-2">
      <div className="flex items-center justify-between mb-1">
        <h4 className="flex items-center gap-2 text-sm font-semibold"><History size={16} className="text-sky-300"/>Historical matchups</h4>
        <div className="flex items-center gap-2">
          {isLoading && <span className="text-xs text-muted-foreground font-normal">Loading...</span>}

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Filter historical matchups" className="h-9 w-9">
                <Settings2 className="h-4 w-4 text-slate-300" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 bg-slate-950 border-slate-800 p-4" align="end">
              <h5 className="font-semibold mb-3 text-sm">History Filters</h5>
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="tier-filter"
                    checked={filters.onlyCurrentTier}
                    onCheckedChange={(c) => onFiltersChange(prev => ({ ...prev, onlyCurrentTier: !!c }))}
                  />
                  <Label htmlFor="tier-filter" className="text-sm font-normal cursor-pointer">
                    {tierFilterLabel} {warTier ? `(T${warTier})` : ''}
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="alliance-filter"
                    checked={filters.onlyAlliance}
                    onCheckedChange={(c) => onFiltersChange(prev => ({ ...prev, onlyAlliance: !!c }))}
                  />
                  <Label htmlFor="alliance-filter" className="text-sm font-normal cursor-pointer">
                    My Alliance Only
                  </Label>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="min-season" className="text-xs text-muted-foreground">Min Season</Label>
                  <Input
                    id="min-season"
                    type="number"
                    placeholder="All time"
                    className="h-8 bg-slate-900 border-slate-800 text-xs no-spin-buttons"
                    value={filters.minSeason || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      onFiltersChange(prev => ({ ...prev, minSeason: val }));
                    }}
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {history.length === 0 && !isLoading ? (
        <p className="text-[13px] leading-5 text-slate-400">No history for this defender on this node.</p>
      ) : (
        <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
          {history.map((stat) => (
            <HistoricalRow key={stat.attackerId} stat={stat} />
          ))}
        </div>
      )}
    </div>
  );
}

export function NodeDefenseHistory({
  nodeId,
  historyContext,
  filters,
  onFiltersChange,
  cache,
  tierFilterLabel = "Plan Tier Only",
}: NodeDefenseHistoryProps) {
  const [history, setHistory] = useState<HistoricalNodeDefenseStat[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const warTier = historyContext?.warTier;
  const allianceId = historyContext?.allianceId;
  const mapType = historyContext?.mapType;

  useEffect(() => {
    if (!nodeId) {
      setHistory([]);
      return;
    }

    const filtersKey = JSON.stringify(filters);
    const contextKey = JSON.stringify({ warTier, allianceId, mapType });
    const cacheKey = `${nodeId}-${filtersKey}-${contextKey}`;

    if (cache.current.has(cacheKey)) {
      setHistory(cache.current.get(cacheKey)!);
      return;
    }

    setIsLoading(true);
    const timer = setTimeout(async () => {
      try {
        const stats = await getHistoricalNodeDefenseStats(nodeId, {
          minTier: filters.onlyCurrentTier && warTier ? warTier : undefined,
          maxTier: filters.onlyCurrentTier && warTier ? warTier : undefined,
          allianceId: filters.onlyAlliance && allianceId ? allianceId : undefined,
          minSeason: filters.minSeason,
          mapType: mapType ?? undefined,
        });
        cache.current.set(cacheKey, stats);
        setHistory(stats);
      } catch (error) {
        console.error("Failed to fetch node defense history:", error);
      } finally {
        setIsLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [nodeId, filters, cache, warTier, allianceId, mapType]);

  if (!nodeId) return null;

  return (
    <div className="mt-4 border-t border-slate-800 pt-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold">Historical Node Results</h4>
        <div className="flex items-center gap-2">
          {isLoading && <span className="text-xs text-muted-foreground font-normal">Loading...</span>}

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="h-6 w-6">
                <Settings2 className="h-4 w-4 text-slate-400" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 bg-slate-950 border-slate-800 p-4" align="end">
              <h5 className="font-semibold mb-3 text-sm">History Filters</h5>
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="node-tier-filter"
                    checked={filters.onlyCurrentTier}
                    onCheckedChange={(c) => onFiltersChange(prev => ({ ...prev, onlyCurrentTier: !!c }))}
                  />
                  <Label htmlFor="node-tier-filter" className="text-sm font-normal cursor-pointer">
                    {tierFilterLabel} {warTier ? `(T${warTier})` : ''}
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="node-alliance-filter"
                    checked={filters.onlyAlliance}
                    onCheckedChange={(c) => onFiltersChange(prev => ({ ...prev, onlyAlliance: !!c }))}
                  />
                  <Label htmlFor="node-alliance-filter" className="text-sm font-normal cursor-pointer">
                    My Alliance Only
                  </Label>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="node-min-season" className="text-xs text-muted-foreground">Min Season</Label>
                  <Input
                    id="node-min-season"
                    type="number"
                    placeholder="All time"
                    className="h-8 bg-slate-900 border-slate-800 text-xs no-spin-buttons"
                    value={filters.minSeason || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      onFiltersChange(prev => ({ ...prev, minSeason: val }));
                    }}
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {history.length === 0 && !isLoading ? (
        <p className="text-xs text-muted-foreground">No defender history found for this node.</p>
      ) : (
        <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
          {history.map((stat) => (
            <NodeDefenseHistoryRow key={stat.defenderId} stat={stat} />
          ))}
        </div>
      )}
    </div>
  );
}

const NodeDefenseHistoryRow = memo(function NodeDefenseHistoryRow({ stat }: { stat: HistoricalNodeDefenseStat }) {
  const deathsPerFight = stat.fights > 0 ? stat.deaths / stat.fights : 0;

  return (
    <div className="bg-slate-900/50 border border-slate-800 rounded-md p-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative h-9 w-9 rounded-full overflow-hidden bg-slate-800 flex-shrink-0">
            <Image
              src={getChampionImageUrlOrPlaceholder(stat.defenderImages, '64')}
              alt={stat.defenderName}
              fill
              unoptimized
              className="object-cover"
            />
          </div>
          <div className="truncate">
            <div className="font-bold truncate text-xs">{stat.defenderName}</div>
            <div className="text-[10px] text-muted-foreground">{stat.fights} Fights</div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex flex-col items-center w-10">
            <span className="font-bold text-red-400 text-xs">{stat.deaths}</span>
            <span className="text-[8px] text-muted-foreground uppercase">Deaths</span>
          </div>
          <div className="flex flex-col items-center w-12">
            <span className="font-bold text-amber-400 text-xs">{deathsPerFight.toFixed(1)}</span>
            <span className="text-[8px] text-muted-foreground uppercase">D/F</span>
          </div>
        </div>
      </div>
    </div>
  );
});

const HistoricalRow = memo(function HistoricalRow({ stat }: { stat: HistoricalFightStat }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-slate-900/50 border border-slate-800 rounded-md overflow-hidden">
      <div
        className="flex items-center justify-between p-2 cursor-pointer hover:bg-slate-800/50 transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <ChevronRight className={cn("h-3 w-3 text-slate-500 transition-transform", expanded && "rotate-90")} />
          <div className="relative h-8 w-8 rounded-full overflow-hidden bg-slate-800 flex-shrink-0">
            <Image
              src={getChampionImageUrlOrPlaceholder(stat.attackerImages, '64')}
              alt={stat.attackerName}
              fill
              unoptimized
              className="object-cover"
            />
          </div>
          <div className="truncate">
            <div className="font-bold truncate text-xs">{stat.attackerName}</div>
            <div className="text-[10px] text-muted-foreground">{stat.totalFights} {stat.totalFights === 1 ? "Fight" : "Fights"}</div>
            {/* Display Prefights */}
            {stat.prefightChampions && stat.prefightChampions.length > 0 && (
              <div className="flex -space-x-1 mt-1">
                {stat.prefightChampions.map((pf, idx) => (
                  <div key={idx} className="relative h-3 w-3 rounded-full ring-1 ring-slate-900 overflow-hidden bg-slate-800" title={pf.name}>
                    <Image
                      src={getChampionImageUrlOrPlaceholder(pf.images, '64')}
                      alt={pf.name}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex flex-col items-center w-8">
            <span className="font-bold text-emerald-400 text-xs">{stat.solos}</span>
            <span className="text-[8px] text-muted-foreground uppercase">Solos</span>
          </div>
          <div className="flex flex-col items-center w-8">
            <span className="font-bold text-red-400 text-xs">{stat.deaths}</span>
            <span className="text-[8px] text-muted-foreground uppercase">Deaths</span>
          </div>
          {(stat.sampleVideoInternalId || stat.sampleVideoUrl) && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                if (stat.sampleVideoInternalId) {
                  window.open(`/war-videos/${stat.sampleVideoInternalId}`, '_blank');
                } else if (stat.sampleVideoUrl) {
                  window.open(stat.sampleVideoUrl, '_blank');
                }
              }}
              className="ml-1 p-1 hover:bg-slate-700 rounded-full transition-colors text-amber-400 cursor-pointer"
              title="Watch Sample Video"
            >
              <PlayCircle className="h-4 w-4" />
            </div>
          )}
        </div>
      </div>

      {expanded && stat.players && stat.players.length > 0 && (
        <div className="border-t border-slate-800/50 bg-slate-950/30">
          {stat.players.map((player, idx) => (
            <div key={idx} className="flex items-center justify-between px-8 py-1.5 text-xs hover:bg-slate-800/30">
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative w-4 h-4 rounded-full overflow-hidden bg-slate-800 shrink-0">
                  {player.avatar ? (
                    <Image
                      src={player.avatar}
                      alt={player.name}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    <Users className="w-2.5 h-2.5 text-slate-400 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                  )}
                </div>
                <span className="text-slate-300 truncate">{player.name}</span>
                {(player.battlegroup ?? 0) > 0 && (
                  <span className={cn(
                    "px-1 py-0.5 rounded text-[9px] font-mono leading-none",
                    player.battlegroup === 1 ? "bg-red-900/30 text-red-400 border border-red-900/50" :
                      player.battlegroup === 2 ? "bg-green-900/30 text-green-400 border border-green-900/50" :
                        "bg-blue-900/30 text-blue-400 border border-blue-900/50"
                  )}>
                    BG{player.battlegroup}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {player.prefightChampions && player.prefightChampions.length > 0 && (
                  <div className="flex -space-x-1">
                    {player.prefightChampions.map((pf, i) => (
                      <div key={i} className="relative h-4 w-4 rounded-full ring-1 ring-slate-900 overflow-hidden bg-slate-800" title={pf.name}>
                        <Image
                          src={getChampionImageUrlOrPlaceholder(pf.images, '64')}
                          alt={pf.name}
                          fill
                          unoptimized
                          className="object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex min-w-12 flex-col items-end font-medium">
                  {player.attempt && <span className="text-sky-300">{player.attempt}</span>}
                  {player.death > 0
                    ? <span className="text-red-400">{player.death} {player.death === 1 ? "Death" : "Deaths"}</span>
                    : !player.attempt && <span className="text-emerald-500">Solo</span>}
                </div>
                {(player.videoIds || (player.videoId ? [player.videoId] : [])).map((id, index, videos) => (
                  <a
                    key={id} href={`/war-videos/${id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-500/70 hover:text-amber-400"
                    aria-label={`Watch video ${index + 1}`}
                  >
                    <PlayCircle className="h-3 w-3" />{videos.length > 1 && <span>{index + 1}</span>}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

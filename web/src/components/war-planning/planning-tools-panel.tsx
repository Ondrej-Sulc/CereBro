"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import type { Player, Roster, ChampionClass, Tag } from "@prisma/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Shield, Star, X, CircleOff, Check, Swords, TriangleAlert } from "lucide-react";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { getPlayerRoster, getOwnersOfChampion } from "@/app/planning/actions";
import Image from "next/image";
import { getChampionImageUrl, getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { usePlayerColor } from "./player-color-context";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { Champion, ChampionImages } from "@/types/champion";
import { AttackPreferenceBadge } from "./attack-preference-badge";

interface PlanningToolsPanelProps {
  players: Player[];
  champions: Champion[];
  allianceId: string;
  onClose?: () => void;
  currentBattlegroup?: number;
  onAddExtra?: (playerId: string, championId: number, starLevel?: number) => void;
  initialPlayerId?: string | null;
  assignedChampions: { playerId: string; championId: number }[];
  activeTag?: Tag | null;
  activeDefensePlan?: ActiveDefensePlan | null;
  planningSide?: "attack" | "defense";
  isReadOnly?: boolean;
}

type ChampionWithTags = Champion & { tags?: { name: string }[] };
type PlanningRosterEntry = Roster & { preferAvoidOnAttack: boolean };
type RosterWithChampion = PlanningRosterEntry & { champion: ChampionWithTags };
type RosterWithPlayer = PlanningRosterEntry & { player: Player };

function DefensePlacementBadge({ plan, playerId, championId, stars }: {
  plan?: ActiveDefensePlan | null;
  playerId: string;
  championId: number;
  stars: number;
}) {
  const isOnDefense = plan?.placements.some(placement =>
    placement.playerId === playerId && placement.defenderId === championId &&
    (placement.starLevel === null || placement.starLevel === stars)
  );
  if (!isOnDefense) return null;
  return (
    <span role="img" aria-label="Placed on Defense" title="Placed on Defense" className="shrink-0 text-amber-500">
      <TriangleAlert className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

const CLASS_ICONS: Record<ChampionClass, string> = {
  SCIENCE: "/assets/icons/Science.png",
  SKILL: "/assets/icons/Skill.png",
  MYSTIC: "/assets/icons/Mystic.png",
  COSMIC: "/assets/icons/Cosmic.png",
  TECH: "/assets/icons/Tech.png",
  MUTANT: "/assets/icons/Mutant.png",
  SUPERIOR: "/assets/icons/Superior.png" // Fallback if needed, though likely not in filter list
};

const CLASSES: ChampionClass[] = ["SCIENCE", "SKILL", "MYSTIC", "COSMIC", "TECH", "MUTANT"];

export default function PlanningToolsPanel({
  players,
  champions,
  allianceId,
  onClose,
  currentBattlegroup,
  onAddExtra,
  initialPlayerId,
  assignedChampions,
  activeTag,
  activeDefensePlan,
  planningSide = "attack",
  isReadOnly = false
}: PlanningToolsPanelProps) {
  const { toast } = useToast();
  const { getPlayerColor } = usePlayerColor(); // Initialize usePlayerColor
  const [rosterResults, setRosterResults] = useState<RosterWithChampion[]>([]);
  const [ownerResults, setOwnerResults] = useState<RosterWithPlayer[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedChampionId, setSelectedChampionId] = useState<string>("");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(initialPlayerId || "");
  const [selectedClass, setSelectedClass] = useState<ChampionClass | null>(null);

  const rosterReqSeq = useRef(0);

  const assignedSet = useMemo(() => {
    const s = new Set<string>();
    for (const a of assignedChampions) s.add(`${a.playerId}:${a.championId}`);
    return s;
  }, [assignedChampions]);

  const selectedPlayer = players.find(p => p.id === selectedPlayerId);

  const filteredPlayers = currentBattlegroup
    ? players.filter(p => p.battlegroup === currentBattlegroup)
    : players;

  const filteredRoster = rosterResults.filter(item =>
    !selectedClass || item.champion.class === selectedClass
  );

  const fetchRosterForPlayer = useCallback(async (playerId: string) => {
    setIsLoading(true);
    setSelectedClass(null); // Reset filter on member change
    const reqId = ++rosterReqSeq.current;

    try {
      const results = await getPlayerRoster(playerId);
      if (reqId === rosterReqSeq.current) {
        setRosterResults(results as unknown as RosterWithChampion[]);
      }
    } catch (error) {
      console.error("Failed to fetch roster", error);
    } finally {
      if (reqId === rosterReqSeq.current) setIsLoading(false);
    }
  }, []);

  const handlePlayerSelect = useCallback(async (playerId: string) => {
    setSelectedPlayerId(playerId);
    await fetchRosterForPlayer(playerId);
  }, [fetchRosterForPlayer]);

  // Render-time state synchronization for prop updates
  const [prevInitialId, setPrevInitialId] = useState(initialPlayerId);
  if (initialPlayerId !== prevInitialId) {
    setPrevInitialId(initialPlayerId);
    setSelectedPlayerId(initialPlayerId || "");
  }

  // Effect to perform data fetch when initialPlayerId prop changes
  useEffect(() => {
    if (initialPlayerId) {
      fetchRosterForPlayer(initialPlayerId);
    } else {
      setRosterResults([]);
    }
  }, [initialPlayerId, fetchRosterForPlayer]);

  const handleChampionSelect = async (championId: string) => {
    setSelectedChampionId(championId);
    if (!championId) {
      setOwnerResults([]);
      return;
    }

    const parsedChampionId = Number.parseInt(championId, 10);
    if (!Number.isFinite(parsedChampionId)) {
      setOwnerResults([]);
      return;
    }

    setIsLoading(true);
    try {
      const results = await getOwnersOfChampion(parsedChampionId, allianceId, currentBattlegroup);
      setOwnerResults(results as RosterWithPlayer[]);
    } catch (error) {
      console.error("Failed to fetch owners", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddChampion = (item: RosterWithChampion) => {
    if (onAddExtra && selectedPlayerId) {
      onAddExtra(selectedPlayerId, item.champion.id, item.stars);
      if (planningSide === "defense" && item.reservedForAttack) {
        toast({
          title: "Reserved for attack",
          description: `${item.champion.name} is marked as attack-reserved for this player.`,
          variant: "destructive",
        });
      }
    }
  };

  const handleAddOwner = (item: RosterWithPlayer) => {
    const parsedId = Number.parseInt(selectedChampionId, 10);
    if (!Number.isFinite(parsedId)) return;

    const champion = champions.find(c => c.id === parsedId);

    if (onAddExtra && champion) {
      onAddExtra(item.player.id, champion.id, item.stars);
      if (planningSide === "defense" && item.reservedForAttack) {
        toast({
          title: "Reserved for attack",
          description: `${champion.name} is marked as attack-reserved for ${item.player.ingameName}.`,
          variant: "destructive",
        });
      }
    }
  };


  return (
    <div className="h-full flex flex-col bg-slate-950 border-l border-slate-800">
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-lg">Planning Tools</h3>
          <p className="text-xs text-muted-foreground">Search rosters & owners</p>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <Tabs defaultValue="roster" className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-4">
            <TabsTrigger value="roster">Player Roster</TabsTrigger>
            <TabsTrigger value="owners">Find Champion</TabsTrigger>
          </TabsList>

          <TabsContent value="roster" className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Select Player</label>
              <Select value={selectedPlayerId} onValueChange={handlePlayerSelect}>
                <SelectTrigger className="rounded-full">
                  {selectedPlayer ? (
                    <div className="flex items-center gap-2">
                      {selectedPlayer.avatar ? (
                        <div
                          className="relative w-10 h-10 rounded-full overflow-hidden bg-slate-800 border ml-[-10px]"
                          style={{ borderColor: getPlayerColor(selectedPlayer.id) }}
                        >
                          <Image
                            src={selectedPlayer.avatar}
                            alt={selectedPlayer.ingameName}
                            fill
                            unoptimized
                            sizes="32px"
                            className="object-cover"
                          />
                        </div>
                      ) : (
                        <div
                          className="relative w-8 h-8 rounded-full flex items-center justify-center border"
                          style={{ borderColor: getPlayerColor(selectedPlayer.id) }}
                        >
                          <Users className="w-5 h-5 text-slate-400" />
                        </div>
                      )}
                      <span className="truncate font-bold">{selectedPlayer.ingameName}</span>
                    </div>
                  ) : (
                    <SelectValue placeholder="Choose a player..." />
                  )}
                </SelectTrigger>
                <SelectContent>
                  {filteredPlayers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <div className="flex items-center gap-2">
                        {p.avatar ? (
                          <div
                            className="relative w-6 h-6 rounded-full overflow-hidden bg-slate-800 border"
                            style={{ borderColor: getPlayerColor(p.id) }}
                          >
                            <Image
                              src={p.avatar}
                              alt={p.ingameName}
                              fill
                              unoptimized
                              sizes="32px"
                              className="object-cover"
                            />
                          </div>
                        ) : (
                          <div
                            className="relative w-6 h-6 rounded-full flex items-center justify-center border"
                            style={{ borderColor: getPlayerColor(p.id) }}
                          >
                            <Users className="w-4 h-4 text-slate-400" />
                          </div>
                        )}
                        <span className="truncate">{p.ingameName}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Class Filter Bar */}
            {rosterResults.length > 0 && (
              <div className="flex items-center gap-1.5 justify-between bg-slate-900/50 p-1.5 rounded-lg border border-slate-800">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-7 w-7 rounded-full transition-all",
                    !selectedClass ? "bg-slate-700 text-white" : "text-slate-500 hover:text-slate-300"
                  )}
                  onClick={() => setSelectedClass(null)}
                  title="All Classes"
                >
                  <CircleOff className="h-4 w-4" />
                </Button>
                <div className="h-4 w-px bg-slate-800" />
                {CLASSES.map(c => {
                  const colors = getChampionClassColors(c);
                  const isSelected = selectedClass === c;

                  return (
                    <Button
                      key={c}
                      variant="ghost"
                      size="sm"
                      className={cn(
                        "h-7 w-7 p-1 rounded-full transition-all border",
                        isSelected
                          ? cn(colors.bg, colors.border)
                          : "bg-transparent border-transparent hover:bg-slate-800"
                      )}
                      onClick={() => setSelectedClass(isSelected ? null : c)}
                      title={c}
                    >
                      <div className="relative w-full h-full">
                        <Image
                          src={CLASS_ICONS[c]}
                          alt={c}
                          fill
                          sizes="20px"
                          className="object-contain"
                        />
                      </div>
                    </Button>
                  );
                })}
              </div>
            )}

            <div className="space-y-2 mt-2">
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading roster...</p>
              ) : filteredRoster.length > 0 ? (
                <div className="grid grid-cols-1 gap-2">
                  {filteredRoster.map((item) => {
                    const classColors = getChampionClassColors(item.champion.class);
                    const isAssigned = assignedSet.has(`${selectedPlayerId}:${item.champion.id}`);
                    const isTacticChampion =
                      activeTag &&
                      item.champion.tags?.some(t => t.name === activeTag.name);
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex items-center gap-3 p-2 rounded-md border bg-slate-900/50 transition-colors",
                          (onAddExtra && !isReadOnly) && "cursor-pointer hover:bg-slate-800 hover:border-slate-700",
                          isAssigned && "border-transparent", // Border is handled by gradient now
                          isTacticChampion && "border-teal-500"
                        )}
                        style={{
                          backgroundImage: isAssigned ? `linear-gradient(to right, ${classColors.color}20, transparent)` : undefined,
                          borderWidth: isTacticChampion ? '1px' : undefined, // Explicit 1px border for tactic champion
                        }}
                        onClick={(onAddExtra && !isReadOnly) ? () => handleAddChampion(item) : undefined}
                      >
                        <div className={cn("relative h-10 w-10 rounded-full overflow-hidden flex-shrink-0 bg-slate-800 border", classColors.border)}>
                          <Image
                            src={getChampionImageUrlOrPlaceholder(item.champion.images as unknown as ChampionImages, '64')}
                            alt={item.champion.name}
                            fill
                            className="object-cover"
                          />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className={cn("font-bold text-sm", classColors.text)}>{item.champion.name}</p>
                            {isTacticChampion && <Shield className="h-3 w-3 text-teal-400 flex-shrink-0" />}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span className={cn("flex items-center font-bold", item.isAwakened ? "text-slate-300" : "text-yellow-500")}>
                              {item.stars}<Star className="h-3 w-3 fill-current ml-0.5" />
                            </span>
                            <span>R{item.rank}</span>
                            {item.isAwakened && item.sigLevel > 0 && (
                                <span className="text-sky-400 font-bold">S{item.sigLevel}</span>
                            )}
                            {item.isAscended && <span className="text-amber-400 font-bold">{item.ascensionLevel > 0 ? `A${item.ascensionLevel}` : 'ASC'}</span>}
                          </div>
                        </div>
                        {isAssigned && (
                          <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
                        )}
                        <DefensePlacementBadge plan={activeDefensePlan} playerId={item.playerId} championId={item.championId} stars={item.stars} />
                        {planningSide === "attack" && item.preferAvoidOnAttack && <AttackPreferenceBadge />}
                        {item.reservedForAttack && (
                          <span role="img" aria-label="Reserved for attack" title="Reserved for attack" className="shrink-0 text-amber-400">
                            <Swords className="size-4" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-8">
                  Select a player to view their top champions.
                </p>
              )}
            </div>
          </TabsContent>

          <TabsContent value="owners" className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Select Champion</label>
              <ChampionCombobox
                champions={champions}
                value={selectedChampionId}
                onSelect={handleChampionSelect}
                placeholder="Search for a champion..."
              />
            </div>

            <div className="space-y-2 mt-4">
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Searching owners...</p>
              ) : ownerResults.length > 0 ? (
                <div className="grid grid-cols-1 gap-2">
                  {ownerResults.map((item) => (
                    <div
                      key={item.id}
                      className={cn(
                        "flex items-center justify-between p-2 rounded-md border border-slate-800/50 bg-slate-900/50 border-l-[2px] transition-colors",
                        (onAddExtra && !isReadOnly) && "cursor-pointer hover:bg-slate-800 hover:border-slate-700"
                      )}
                      style={{ borderLeftColor: getPlayerColor(item.player.id) }}
                      onClick={(onAddExtra && !isReadOnly) ? () => handleAddOwner(item) : undefined}
                    >
                      <div className="flex items-center gap-3">
                        {item.player.avatar ? (
                          <Image
                            src={item.player.avatar}
                            alt={item.player.ingameName ?? "Player Avatar"}
                            width={32}
                            height={32}
                            unoptimized
                            className="rounded-full border"
                            style={{ borderColor: getPlayerColor(item.player.id) }}
                          />
                        ) : (
                          <div
                            className="relative h-6 w-6 rounded-full flex items-center justify-center border"
                            style={{ borderColor: getPlayerColor(item.player.id) }}
                          >
                            <Users className="h-5 w-5 text-slate-400" />
                          </div>
                        )}
                        <p className="font-bold text-sm">{item.player.ingameName}</p>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className={cn("flex items-center font-bold", item.isAwakened ? "text-slate-300" : "text-yellow-500")}>
                          {item.stars}<Star className="h-3 w-3 fill-current ml-0.5" />
                        </span>
                        <span className="font-mono bg-slate-800 px-1.5 py-0.5 rounded">R{item.rank}</span>
                        {item.isAwakened && item.sigLevel > 0 && (
                            <span className="text-sky-400 font-bold">S{item.sigLevel}</span>
                        )}
                        {item.isAscended && <span className="text-amber-400 font-bold">{item.ascensionLevel > 0 ? `A${item.ascensionLevel}` : 'ASC'}</span>}
                        <DefensePlacementBadge plan={activeDefensePlan} playerId={item.player.id} championId={item.championId} stars={item.stars} />
                        {planningSide === "attack" && item.preferAvoidOnAttack && <AttackPreferenceBadge />}
                        {item.reservedForAttack && (
                          <span role="img" aria-label="Reserved for attack" title="Reserved for attack" className="shrink-0 text-amber-400">
                            <Swords className="size-4" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-8">
                  Select a champion to see who owns it in your alliance.
                </p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

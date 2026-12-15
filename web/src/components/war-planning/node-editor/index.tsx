"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { WarFight, War } from "@prisma/client";
import { Champion } from "@/types/champion";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import { AttemptEditor } from "./attempt-editor";
import { PrefightSelector } from "./prefight-selector";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { X, TriangleAlert } from "lucide-react";
import { AttackPreferenceBadge } from "../attack-preference-badge";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { ActiveModifiers } from "./active-modifiers";
import { NodeHistory } from "./node-history";
import { ExtraChampion, WarTacticWithTags } from "../hooks/use-war-planning";
import { getActiveModifiers } from "@/lib/node-modifier-utils";

interface NodeEditorProps {
  onClose: () => void;
  onAttemptsSaved?: () => void;
  warId: string;
  battlegroup: number;
  nodeId: number | null;
  currentFight: FightWithNode | null;
  onSave: (updatedFight: Partial<WarFight> & { 
      prefightUpdates?: { championId: number; playerId?: string | null }[] 
  }) => void;
  champions: Champion[];
  players: PlayerWithRoster[];
  onNavigate?: (direction: 'up' | 'down' | 'left' | 'right') => void;
  currentWar?: War;
  historyFilters: {
      onlyCurrentTier: boolean;
      onlyAlliance: boolean;
      minSeason: number | undefined;
  };
  onHistoryFiltersChange: React.Dispatch<React.SetStateAction<{
      onlyCurrentTier: boolean;
      onlyAlliance: boolean;
      minSeason: number | undefined;
  }>>;
  historyCache: React.MutableRefObject<Map<string, HistoricalFightStat[]>>;
  activeTactic?: WarTacticWithTags | null;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  currentFights: FightWithNode[];
  extraChampions: ExtraChampion[];
  isReadOnly?: boolean;
  activeDefensePlan?: { placements: { defenderId: number | null; playerId: string | null }[] } | null;
  error?: string | null;
}

type FightDraft = {
  notes?: { initial: string; value: string };
  death?: { initial: number; value: number | "" };
};

export default function NodeEditor(props: NodeEditorProps) {
  // Resolving a fight ID for this node must not flush an ID-less create.
  return <FightEditor key={`${props.warId}-${props.battlegroup}-${props.nodeId}`} {...props} />;
}

function FightEditor({
  onClose,
  warId,
  battlegroup,
  nodeId,
  currentFight,
  onSave,
  onAttemptsSaved,
  champions,
  players,
  onNavigate,
  currentWar,
  historyFilters,
  onHistoryFiltersChange,
  historyCache,
  activeTactic,
  seasonBans,
  warBans,
  currentFights,
  extraChampions,
  isReadOnly = false,
  activeDefensePlan,
  error,
}: NodeEditorProps) {
  const [defenderId, setDefenderId] = useState<number | undefined>(currentFight?.defenderId || undefined);
  const [attackerId, setAttackerId] = useState<number | undefined>(currentFight?.attackerId || undefined);
  const [prefights, setPrefights] = useState<{ championId: number; playerId: string | null }[]>(
    currentFight?.prefightChampions?.map(c => ({
        championId: c.id,
        playerId: c.player?.id || null
    })) || []
  );
  const [playerId, setPlayerId] = useState<string | undefined>(currentFight?.playerId || undefined);
  const [draft, setDraft] = useState<FightDraft | null>(null);
  const pendingSave = useRef<(() => void) | null>(null);
  
  const [isDefenderOpen, setIsDefenderOpen] = useState(false);

  // Check if attacker is placed on defense in active plan
  const isAttackerOnDefense = useMemo(() => {
    if (!attackerId || !activeDefensePlan?.placements || !playerId) return false;
    return activeDefensePlan.placements.some(p => p.defenderId === attackerId && p.playerId === playerId);
  }, [attackerId, activeDefensePlan, playerId]);

  // Check for tactic matches
  const defenderTacticMatch = useMemo(() => {
      if (!defenderId || !activeTactic?.defenseTag?.name) return false;
      const def = champions.find(c => c.id === defenderId);
      return def?.tags?.some(t => t.name === activeTactic.defenseTag!.name) ?? false;
  }, [defenderId, activeTactic, champions]);

  const attackerTacticMatch = useMemo(() => {
      if (!attackerId || !activeTactic?.attackTag?.name) return false;
      const atk = champions.find(c => c.id === attackerId);
      return atk?.tags?.some(t => t.name === activeTactic.attackTag!.name) ?? false;
  }, [attackerId, activeTactic, champions]);

  // Filter active modifiers
  const activeModifiers = useMemo(() => {
    if (!currentFight?.node?.allocations || !currentWar) return [];
    return getActiveModifiers(currentFight.node.allocations, currentWar);
  }, [currentFight, currentWar]);

  // Sync state with props during render
  const [prevFight, setPrevFight] = useState(currentFight);
  if (currentFight !== prevFight) {
    setPrevFight(currentFight);
    
    const newDefenderId = currentFight?.defenderId || undefined;
    if (newDefenderId !== defenderId) setDefenderId(newDefenderId);

    const newAttackerId = currentFight?.attackerId || undefined;
    if (newAttackerId !== attackerId) setAttackerId(newAttackerId);

    const newPlayerId = currentFight?.playerId || undefined;
    if (newPlayerId !== playerId) setPlayerId(newPlayerId);

    const newPrefights = currentFight?.prefightChampions?.map(c => ({
        championId: c.id,
        playerId: c.player?.id || null
    })) || [];
    
    const prefightsEqual = (a: typeof newPrefights, b: typeof newPrefights) => 
        a.length === b.length && a.every((val, index) => 
            val.championId === b[index].championId && val.playerId === b[index].playerId
        );
    
    if (!prefightsEqual(newPrefights, prefights)) {
        setPrefights(newPrefights);
    }
    
    if (currentFight && !currentFight.defenderId) {
        setIsDefenderOpen(true);
    } else {
        setIsDefenderOpen(false);
    }
  }

  // Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
        if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('[data-attempt-editor], [role="listbox"]'))) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
            return;
        }

        if (e.key === 'ArrowRight') {
            onNavigate?.('right');
        } else if (e.key === 'ArrowLeft') {
            onNavigate?.('left');
        } else if (e.key === 'ArrowUp') {
            onNavigate?.('up');
        } else if (e.key === 'ArrowDown') {
            onNavigate?.('down');
        }

    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onNavigate]);

  // --- DERIVED STATE FOR "SMART INPUTS" ---

  // 1. Available Players (Filtered by BG + Attacker)
  const bgPlayers = useMemo(() => {
      return players.filter(p => p.battlegroup === battlegroup);
  }, [players, battlegroup]);

  const availablePlayers = useMemo(() => {
    // Filter by BG first
    const filtered = [...bgPlayers]; // Clone to avoid mutating memoized array if we push

    // Ensure currently assigned player is in the list (if any), even if moved BG
    if (currentFight?.playerId) {
        const assigned = players.find(p => p.id === currentFight.playerId);
        if (assigned && !filtered.some(p => p.id === assigned.id)) {
            filtered.push(assigned);
        }
    }

    // Ensure currently SELECTED player is in the list
    if (playerId) {
        const selected = players.find(p => p.id === playerId);
        if (selected && !filtered.some(p => p.id === selected.id)) {
            filtered.push(selected);
        }
    }

    if (!attackerId) {
         return filtered.sort((a, b) => a.ingameName.localeCompare(b.ingameName));
    }
    
    // Sort all available players by rank/ascension/stars of the selected champion
    return filtered.sort((a, b) => {
        const rosterA = a.roster.find(r => r.championId === attackerId);
        const rosterB = b.roster.find(r => r.championId === attackerId);
        
        // Handle non-owners (put them at bottom)
        if (!rosterA && !rosterB) return a.ingameName.localeCompare(b.ingameName);
        if (!rosterA) return 1;
        if (!rosterB) return -1;
        
        // Priority: Stars > Rank > Ascended
        if (rosterA.stars !== rosterB.stars) return rosterB.stars - rosterA.stars;
        if (rosterA.rank !== rosterB.rank) return rosterB.rank - rosterA.rank;
        if (rosterA.isAscended !== rosterB.isAscended) return (rosterA.isAscended ? 1 : 0) - (rosterB.isAscended ? 1 : 0);
        return a.ingameName.localeCompare(b.ingameName);
    });
  }, [bgPlayers, players, attackerId, currentFight, playerId]);

  const prefightAvailablePlayers = useMemo(() => {
    const filtered = [...bgPlayers];
    prefights.forEach(pf => {
      if (pf.playerId) {
        const assigned = players.find(p => p.id === pf.playerId);
        if (assigned && !filtered.some(p => p.id === assigned.id)) {
            filtered.push(assigned);
        }
      }
    });
    return filtered;
  }, [bgPlayers, players, prefights]);

  // 2. Display Champions (Filtered by Player + Rank Info + BANS)
  const displayChampions = useMemo(() => {
    // Filter out BANS first
    const allowedChampions = champions.filter(c => 
        !seasonBans.some(b => b.championId === c.id) &&
        !warBans.some(b => b.championId === c.id)
    );

    if (!playerId) return allowedChampions;
    const player = players.find(p => p.id === playerId);
    if (!player) return allowedChampions;

    // Create a map of the "Best" version of each champion in the player's roster
    type RosterEntry = PlayerWithRoster['roster'][number];
    const rosterMap = new Map<number, RosterEntry>();
    player.roster.forEach(r => {
        const existing = rosterMap.get(r.championId);
        if (!existing) {
            rosterMap.set(r.championId, r);
        } else {
             // Priority: Stars > Rank > Ascended > Awakened > SigLevel
            const isBetter = 
                (r.stars > existing.stars) ||
                (r.stars === existing.stars && r.rank > existing.rank) ||
                (r.stars === existing.stars && r.rank === existing.rank && r.isAscended && !existing.isAscended) ||
                (r.stars === existing.stars && r.rank === existing.rank && r.isAscended === existing.isAscended && r.isAwakened && !existing.isAwakened) ||
                (r.stars === existing.stars && r.rank === existing.rank && r.isAscended === existing.isAscended && r.isAwakened === existing.isAwakened && r.sigLevel > existing.sigLevel);
            
            if (isBetter) {
                rosterMap.set(r.championId, r);
            }
        }
    });
    
    // Identify War Team (Assigned or Extra for this player in this war)
    const warTeamIds = new Set<number>();
    currentFights.forEach(f => {
        if (f.player?.id === playerId && f.attacker?.id) warTeamIds.add(f.attacker.id);
        // We could include prefights too but usually attacker selection focuses on main attackers
    });
    extraChampions.forEach(ex => {
        if (ex.playerId === playerId && ex.battlegroup === battlegroup) warTeamIds.add(ex.championId);
    });

    type AttackerOption = Champion & { group: string; originalName: string; rankData?: RosterEntry; indicator?: React.ReactNode };
    const warTeam: AttackerOption[] = [];
    const roster: AttackerOption[] = [];
    const others: AttackerOption[] = [];
    const avoidedChampions = new Set(player.attackPreferences?.map(preference => preference.championId));

    allowedChampions.forEach(c => {
        const r = rosterMap.get(c.id);
        const rankStr = r ? `(${r.stars}* R${r.rank}${r.isAscended ? '+' : ''}${r.isAwakened && r.sigLevel > 0 ? ` S${r.sigLevel}` : ''})` : "";
        const displayName = `${c.name} ${rankStr}`.trim();
        
        const indicator = avoidedChampions.has(c.id) ? <AttackPreferenceBadge /> : undefined;
        const item = { ...c, name: displayName, originalName: c.name, rankData: r, indicator };

        if (warTeamIds.has(c.id)) {
            warTeam.push({ ...item, group: "War Team" });
        } else if (r) {
            roster.push({ ...item, group: "Player Roster" });
        } else {
            others.push({ ...item, group: "All Champions" });
        }
    });

    // Sort Roster by Rank Desc
    roster.sort((a, b) => {
        if (!a.rankData || !b.rankData) return a.originalName.localeCompare(b.originalName);
        if (a.rankData.stars !== b.rankData.stars) return b.rankData.stars - a.rankData.stars;
        if (a.rankData.rank !== b.rankData.rank) return b.rankData.rank - a.rankData.rank;
        return a.originalName.localeCompare(b.originalName);
    });

    // Sort Others A-Z
    others.sort((a, b) => a.originalName.localeCompare(b.originalName));

    // War Team should ideally be sorted by rank too or just kept at top
    warTeam.sort((a, b) => a.originalName.localeCompare(b.originalName));

    return [...warTeam, ...roster, ...others];
  }, [champions, players, playerId, seasonBans, warBans, currentFights, extraChampions, battlegroup]);

  // 3. Optimized Prefight List
  const prefightChampionsList = useMemo(() => {
    const champs = champions.filter((champ) =>
      champ.abilities?.some((link) => link.ability.name === "Pre-Fight Ability")
    );
    return champs.sort((a, b) => {
      const priorityNames = ["Magneto (House Of X)", "Odin"];
      const aPriority = priorityNames.indexOf(a.name);
      const bPriority = priorityNames.indexOf(b.name);

      if (aPriority !== -1 && bPriority !== -1) return aPriority - bPriority;
      if (aPriority !== -1) return -1;
      if (bPriority !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [champions]);

  // Helper to trigger save
  const triggerSave = useCallback((updates: Partial<WarFight> & { prefightUpdates?: { championId: number; playerId?: string | null }[] }) => {
    if (nodeId === null) return;
    
    const payload = {
      id: currentFight?.id,
      warId,
      battlegroup,
      nodeId,
      ...updates
    };

    onSave(payload);
  }, [currentFight?.id, warId, battlegroup, nodeId, onSave]);

  const handleDefenderChange = useCallback((idStr: string) => {
    const val = idStr ? parseInt(idStr) : undefined;
    setDefenderId(val);
    triggerSave({ defenderId: val === undefined ? null : val });
  }, [triggerSave]);

  const handleAttackerChange = useCallback((idStr: string) => {
    const val = idStr ? parseInt(idStr) : undefined;
    setAttackerId(val);
    triggerSave({ attackerId: val === undefined ? null : val });
  }, [triggerSave]);

  const handlePlayerChange = useCallback((val: string | undefined) => {
    setPlayerId(val);
    triggerSave({ playerId: val === undefined ? null : val });
  }, [triggerSave]);

  const handlePrefightsChange = useCallback((newPrefights: { championId: number; playerId: string | null }[]) => {
    setPrefights(newPrefights);
    triggerSave({ prefightUpdates: newPrefights });
  }, [triggerSave]);

  // Polls replace fight objects and callbacks. Refresh the pending payload without
  // overwriting typed text, restarting the timer, or sending untouched fields.
  useLayoutEffect(() => {
    pendingSave.current = null;
    if (!draft || isReadOnly) return;
    const updates: Partial<WarFight> = {};
    if (draft.notes && draft.notes.value !== (currentFight?.notes ?? "")) updates.notes = draft.notes.value;
    if (draft.death) {
      const death = draft.death.value === "" ? 0 : draft.death.value;
      if (death !== draft.death.initial && death !== (currentFight?.death ?? 0)) updates.death = death;
    }
    if (Object.keys(updates).length) pendingSave.current = () => triggerSave(updates);
  }, [draft, currentFight, triggerSave, isReadOnly]);

  const flushDraft = useCallback(() => {
    const save = pendingSave.current;
    pendingSave.current = null;
    save?.();
  }, []);

  // Flush to the original node before closing or switching.
  useLayoutEffect(() => flushDraft, [flushDraft]);
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => {
      flushDraft();
      setDraft(null);
    }, 1000);
    return () => clearTimeout(timer);
  }, [draft, flushDraft]);


  if (nodeId === null) return null;
  const shared = !!currentFight?.attempts?.length;

  return (
    <div className="flex flex-col h-full bg-slate-950 border-l border-slate-800">
      <div className="p-4 border-b border-slate-800">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold text-lg">Node {nodeId}</h3>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="-mt-1 -mr-2">
              <X className="h-4 w-4" />
          </Button>
        </div>
        <ActiveModifiers modifiers={activeModifiers} />
      </div>

      {error && (
          <div className="mx-4 mt-4 p-3 rounded-md bg-red-500/10 border border-red-500/20 flex items-start gap-2.5 animate-in fade-in slide-in-from-top-2">
              <TriangleAlert className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
              <div className="text-xs text-red-200 leading-relaxed">
                  {error}
              </div>
          </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        <div className="grid gap-4">
          
          {/* Defender */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="defender" className="text-right">Defender</Label>
            <div className="col-span-3">
              <div className="flex flex-col gap-1">
                  <ChampionCombobox
                    champions={champions}
                    value={defenderId !== undefined ? String(defenderId) : ""}
                    onSelect={handleDefenderChange}
                    open={!isReadOnly && !shared && isDefenderOpen}
                    onOpenChange={(val) => !isReadOnly && setIsDefenderOpen(val)}
                    disabled={isReadOnly || shared}
                  />
                  {defenderTacticMatch && (
                      <div className="flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1">
                          <Badge variant="outline" className="border-red-500 text-red-400 bg-red-500/10 text-[10px] px-1.5 py-0 h-5">
                              Tactic: {activeTactic?.defenseTag?.name}
                          </Badge>
                      </div>
                  )}
              </div>
            </div>
          </div>

          {!shared && <>
          {/* Player (Reordered) */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="player" className="text-right">Player</Label>
            <div className="col-span-3">
              <PlayerCombobox
                players={availablePlayers}
                value={playerId}
                onSelect={handlePlayerChange}
                attackerId={attackerId}
                showAttackPreferenceMarker
                disabled={isReadOnly || shared}
              />
            </div>
          </div>

          {/* Attacker (Reordered & Smart) */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="attacker" className="text-right">Attacker</Label>
            <div className="col-span-3">
              <div className="flex flex-col gap-1">
                  <ChampionCombobox
                    champions={displayChampions}
                    value={attackerId !== undefined ? String(attackerId) : ""}
                    onSelect={handleAttackerChange}
                    placeholder={playerId ? "Select from roster..." : "Select counter..."}
                    disabled={isReadOnly || shared}
                  />
                  {attackerTacticMatch && (
                      <div className="flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1">
                          <Badge variant="outline" className="border-emerald-500 text-emerald-400 bg-emerald-500/10 text-[10px] px-1.5 py-0 h-5">
                              Tactic: {activeTactic?.attackTag?.name}
                          </Badge>
                      </div>
                  )}
                  {isAttackerOnDefense && (
                      <div className="flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1 text-amber-500 text-xs font-medium">
                          <TriangleAlert className="h-3.5 w-3.5" />
                          <span>Placed on Defense</span>
                      </div>
                  )}
              </div>
            </div>
          </div>

          </>}
          {/* Prefights */}
          <div className="grid grid-cols-4 items-start gap-4">
            <Label htmlFor="prefight" className="text-right pt-2">Prefights</Label>
            <div className="col-span-3">
              <PrefightSelector
                prefights={prefights}
                onChange={handlePrefightsChange}
                availableChampions={prefightChampionsList}
                allChampions={champions}
                players={prefightAvailablePlayers}
                disabled={isReadOnly}
              />
            </div>
          </div>
          
          {/* Deaths */}
          {!shared && <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="deaths" className="text-right">Deaths</Label>
            <Input
              id="deaths"
              type="number"
              value={draft?.death?.value ?? currentFight?.death ?? 0}
              onChange={(e) => {
                  const value = e.target.value === "" ? "" : parseInt(e.target.value, 10);
                  setDraft(prev => {
                    const initial = prev?.death?.initial ?? currentFight?.death ?? 0;
                    if (value === initial) return prev?.notes ? { notes: prev.notes } : null;
                    return { ...prev, death: { initial, value } };
                  });
              }}
              onFocus={(e) => e.target.select()}
              className="col-span-3 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              readOnly={isReadOnly}
              disabled={isReadOnly}
            />
          </div>}
          {currentFight && <AttemptEditor onSaved={onAttemptsSaved} fight={currentFight} players={players} champions={champions} readOnly={isReadOnly} pendingDeath={!!draft?.death} />}

          {/* Notes */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="notes" className="text-right">Notes</Label>
            <Textarea
              id="notes"
              value={draft?.notes?.value ?? currentFight?.notes ?? ""}
              onChange={(e) => {
                  const value = e.target.value;
                  setDraft(prev => {
                    const initial = prev?.notes?.initial ?? currentFight?.notes ?? "";
                    if (value === initial) return prev?.death ? { death: prev.death } : null;
                    return { ...prev, notes: { initial, value } };
                  });
              }}
              className="col-span-3"
              readOnly={isReadOnly}
              disabled={isReadOnly}
            />
          </div>

          {/* Historical Matchups Section */}
          <NodeHistory
            revision={currentFight?.attemptRevision}
            nodeId={nodeId}
            defenderId={defenderId}
            currentWar={currentWar}
            filters={historyFilters}
            onFiltersChange={onHistoryFiltersChange}
            cache={historyCache}
          />
        </div>
      </div>
    </div>
  );
}

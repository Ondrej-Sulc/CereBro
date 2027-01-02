"use client";

import { useNodeNavigation } from "./use-node-navigation";
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { WarFight, War } from "@prisma/client";
import type { WarPlannerChampion } from "@/types/champion";
import { Textarea } from "@/components/ui/textarea";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import { AttemptEditor, DeathCounter } from "./attempt-editor";
import { PrefightSelector } from "./prefight-selector";
import { MasteryRequirements } from "./mastery-requirements";
import { MasteryAdvice, MasteryBadge } from "../mastery-check";
import { useWarMasteries } from "../mastery-context";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { Route, Skull, Star, StickyNote, TriangleAlert, UserRound, X } from "lucide-react";
import { AttackPreferenceBadge } from "../attack-preference-badge";
import { PlayerWithRoster, FightWithNode, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { ActiveModifiers } from "./active-modifiers";
import { NodeHistory } from "./node-history";
import { ExtraChampion, WarTacticWithTags } from "../hooks/use-war-planning";
import { getActiveModifiers } from "@/lib/node-modifier-utils";
import { fightRoute, bestRosterEntry } from "@/lib/war-briefing";
import { WarRouteArt } from "../my-war/summary";
import { MatchupPicker } from "./matchup-picker";
import styles from "./node-editor.module.css";

interface NodeEditorProps {
  onClose: () => void;
  onAttemptsSaved?: () => void;
  warId: string;
  battlegroup: number;
  nodeId: number | null;
  currentFight: FightWithNode | null;
  onSave: (updatedFight: Partial<WarFight> & { 
      prefightUpdates?: { championId: number; playerId?: string | null }[] 
  }) => void | Promise<void>;
  champions: WarPlannerChampion[];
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
  // Each save replaces the full list. Earlier saves and polls must not remove
  // a provider from the list used to construct the next replacement.
  const [pendingPrefights, setPendingPrefights] = useState<{ championId: number; playerId: string | null }[] | null>(null);
  const prefights = useMemo(() => pendingPrefights ?? currentFight?.prefightChampions?.map(c => ({
    championId: c.id, playerId: c.player?.id ?? null,
  })) ?? [], [pendingPrefights, currentFight?.prefightChampions]);
  const [playerId, setPlayerId] = useState<string | undefined>(currentFight?.playerId || undefined);
  const checkMasteries = useWarMasteries();
  const [creatingRules, setCreatingRules] = useState(false);
  if (creatingRules && (currentFight || error)) setCreatingRules(false);
  const masteryRequirements = currentFight?.masteryRequirements ?? [];
  const [draft, setDraft] = useState<FightDraft | null>(null);
  const pendingSave = useRef<(() => void) | null>(null);
  const draftFightId = useRef<string | undefined>(undefined);
  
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

    // A BG load or poll should never steal focus from the planner or an open picker.
    if (newDefenderId !== prevFight?.defenderId && newDefenderId) setIsDefenderOpen(false);
  }

  useNodeNavigation(onNavigate);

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

    type AttackerOption = WarPlannerChampion & { group: string; rankData?: RosterEntry; indicator?: React.ReactNode };
    const warTeam: AttackerOption[] = [];
    const roster: AttackerOption[] = [];
    const others: AttackerOption[] = [];
    const avoidedChampions = new Set(player.attackPreferences?.map(preference => preference.championId));

    allowedChampions.forEach(c => {
        const r = rosterMap.get(c.id);
        const indicator = avoidedChampions.has(c.id) ? <AttackPreferenceBadge /> : undefined;
        const item = { ...c, rankData: r, indicator };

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
        if (!a.rankData || !b.rankData) return a.name.localeCompare(b.name);
        if (a.rankData.stars !== b.rankData.stars) return b.rankData.stars - a.rankData.stars;
        if (a.rankData.rank !== b.rankData.rank) return b.rankData.rank - a.rankData.rank;
        return a.name.localeCompare(b.name);
    });

    // Sort Others A-Z
    others.sort((a, b) => a.name.localeCompare(b.name));

    // War Team should ideally be sorted by rank too or just kept at top
    warTeam.sort((a, b) => a.name.localeCompare(b.name));

    return [...warTeam, ...roster, ...others];
  }, [champions, players, playerId, seasonBans, warBans, currentFights, extraChampions, battlegroup]);

  // 3. Optimized Prefight List
  const prefightChampionsList = useMemo(() => {
    const champs = champions.filter(champ => champ.hasPrefight);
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

    return onSave(payload);
  }, [currentFight?.id, warId, battlegroup, nodeId, onSave]);

  const handleDefenderChange = useCallback((idStr: string) => {
    const val = idStr ? parseInt(idStr) : undefined;
    setDefenderId(val);
    setIsDefenderOpen(val === undefined);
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

  const handlePrefightsChange = useCallback(async (newPrefights: { championId: number; playerId: string | null }[]) => {
    setPendingPrefights(newPrefights);
    try {
      await triggerSave({ prefightUpdates: newPrefights });
    } finally {
      setPendingPrefights(latest => latest === newPrefights ? null : latest);
    }
  }, [triggerSave]);

  // An ID-less draft may adopt its first fight. Once bound, a poll that
  // reorders siblings must never redirect notes or deaths to a different ID.
  useLayoutEffect(() => {
    pendingSave.current = null;
    if (!draft) draftFightId.current = undefined;
    if (!draft || isReadOnly) return;
    const id = draftFightId.current ??= currentFight?.id;
    const target = currentFight?.id === id ? currentFight : currentFights.find(f => f.id === id);
    const updates: Partial<WarFight> = {};
    if (draft.notes && draft.notes.value !== (target?.notes ?? "")) updates.notes = draft.notes.value;
    if (draft.death) {
      const death = draft.death.value === "" ? 0 : draft.death.value;
      if (death !== draft.death.initial && death !== (target?.death ?? 0)) updates.death = death;
    }
    if (Object.keys(updates).length) pendingSave.current = () => triggerSave({ ...updates, id });
  }, [draft, currentFight, currentFights, triggerSave, isReadOnly]);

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

  const defender = champions.find(c => c.id === defenderId) ?? (defenderId ? currentFight?.defender : null);
  const attacker = champions.find(c => c.id === attackerId) ?? (attackerId ? currentFight?.attacker : null);
  const player = availablePlayers.find(p => p.id === playerId);
  const rank = player && attackerId ? bestRosterEntry(player.roster, attackerId) : undefined;
  const avoidsAttacker = player?.attackPreferences?.some(p => p.championId === attackerId);
  const deaths = draft?.death?.value ?? currentFight?.death ?? 0;
  const attempts = currentFight && <AttemptEditor onSaved={onAttemptsSaved} fight={currentFight}
    players={players} champions={champions} readOnly={isReadOnly} pendingDeath={!!draft?.death} />;

  function changeDeaths(count: number) {
    const value = Number.isNaN(count) ? "" : Math.min(999, Math.max(0, Math.trunc(count)));
    setDraft(prev => {
      const initial = prev?.death?.initial ?? currentFight?.death ?? 0;
      if (value === initial) return prev?.notes ? { notes: prev.notes } : null;
      return { ...prev, death: { initial, value } };
    });
  }

  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <WarRouteArt />
        <div className={styles.route}>
          <Route size={14} />BG {battlegroup} · {fightRoute(nodeId, currentWar?.mapType ?? "STANDARD")}
        </div>
        <h3>Node {nodeId}</h3>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close node"><X size={18}/></button>
      </header>

      <div className={styles.body}>
        {activeModifiers.length > 0 && <div className={styles.modifiers}><ActiveModifiers modifiers={activeModifiers} /></div>}
        {error && <div role="alert" className={styles.error}><TriangleAlert size={16}/>{error}</div>}

        <section className={styles.assignment} aria-label="Matchup">
          <div className={shared ? styles.single : styles.duel}>
            {!shared && <>
              <MatchupPicker role="Attacker" options={displayChampions} selected={attacker} value={attackerId}
                playerName={player?.ingameName} disabled={isReadOnly} onSelect={handleAttackerChange}>
                {rank && <span className={styles.rank}>
                  <span>{rank.stars}<Star size={11} fill="currentColor"/></span>
                  R{rank.rank}{rank.isAscended ? "+" : ""}
                  {rank.isAwakened && rank.sigLevel > 0 && <b>S{rank.sigLevel}</b>}
                </span>}
                {attackerTacticMatch && <span className={styles.tactic}>Tactic · {activeTactic?.attackTag?.name}</span>}
              </MatchupPicker>
              <span className={styles.versus} aria-hidden>VS</span>
            </>}
            <MatchupPicker role="Defender" options={champions} selected={defender} value={defenderId}
              disabled={isReadOnly || shared} onSelect={handleDefenderChange}
              open={!isReadOnly && !shared && isDefenderOpen} onOpenChange={setIsDefenderOpen}>
              {defenderTacticMatch && <span className={styles.tactic}>Tactic · {activeTactic?.defenseTag?.name}</span>}
            </MatchupPicker>
          </div>
          {!shared && <>
            <div className={styles.player}>
              <span>Player</span>
              <PlayerCombobox players={availablePlayers} value={playerId} onSelect={handlePlayerChange} label="Player"
                playerIndicator={masteryRequirements.length ? id =>
                  <MasteryBadge check={checkMasteries(id, { node: nodeId, battlegroup, masteryRequirements })} /> : undefined}
                panel={{ title: "Choose player", icon: <UserRound size={17}/>, detail: attacker?.name }}
                attackerId={attackerId} showAttackPreferenceMarker disabled={isReadOnly}
                placeholder={isReadOnly ? "Unassigned" : "Select player"} className={styles.playerPicker}/>
            </div>
            {avoidsAttacker && <p className={styles.warning}><AttackPreferenceBadge/>Prefers to avoid this attacker</p>}
            {isAttackerOnDefense && <p className={styles.warning}><TriangleAlert size={15}/>Placed on Defense</p>}
          </>}
        </section>

        {shared && attempts}
        <PrefightSelector prefights={prefights} onChange={handlePrefightsChange}
          availableChampions={prefightChampionsList} allChampions={champions}
          players={prefightAvailablePlayers} disabled={isReadOnly} />

        {creatingRules ? <p role="status">Saving mastery requirements…</p> :
          <MasteryRequirements value={masteryRequirements} disabled={isReadOnly}
            onChange={next => {
              if (!currentFight) setCreatingRules(true);
              triggerSave({ masteryRequirements: next });
            }} />}
        {playerId && masteryRequirements.length > 0 && <MasteryAdvice
          check={checkMasteries(playerId, { node: nodeId, battlegroup, masteryRequirements })} />}

        <div className={styles.notes}>
          <label htmlFor="notes"><StickyNote size={16}/>Notes</label>
          <Textarea
            id="notes" rows={2}
            placeholder={isReadOnly ? "No notes" : "Add a note for this fight…"}
            value={draft?.notes?.value ?? currentFight?.notes ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              setDraft(prev => {
                const initial = prev?.notes?.initial ?? currentFight?.notes ?? "";
                if (value === initial) return prev?.death ? { death: prev.death } : null;
                return { ...prev, notes: { initial, value } };
              });
            }}
            readOnly={isReadOnly}
          />
        </div>

        {!shared && <section className={styles.result} aria-label="Fight result">
          <label htmlFor="deaths"><Skull size={17}/>Deaths</label>
          {isReadOnly ? <output id="deaths">{deaths}</output> :
            <DeathCounter death={deaths === "" ? NaN : deaths} onChange={changeDeaths}/>}
          {attempts}
        </section>}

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
  );
}

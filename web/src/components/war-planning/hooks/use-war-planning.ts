import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { War, WarFight, WarStatus, WarResult, WarTactic, WarMapType, WarNode, WarNodeAllocation, NodeModifier, Tag } from "@prisma/client";
import type { WarPlannerChampion } from "@/types/champion";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { getActiveTactic, addExtraChampion, removeExtraChampion, getExtraChampions, addWarBan, removeWarBan, getWarProgress, type WarProgress, type ExtraChampion, type WarMutationResult } from "@/app/planning/actions";

export type { WarProgress };
import { FightWithNode, PlayerWithRoster, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { warNodesData, warNodesDataBig } from "@cerebro/core/data/war-planning/nodes-data";

import { validateNodeAssignment } from "@cerebro/core/data/war-planning/path-logic";
import { reportClientError } from "@/lib/observability/client";
import { isTransientPollingError } from "@/lib/transient-client-errors";
import { useHistoryFilters } from "./use-history-filters";
import { readMasteryRequirements } from "@/lib/masteries/war";

export type RightPanelState = 'closed' | 'tools' | 'editor' | 'roster' | 'stats';

export type { ExtraChampion };

export type WarTacticWithTags = WarTactic & {
    attackTag?: Tag | null;
    defenseTag?: Tag | null;
};

interface FightSaves {
  baseline: FightWithNode;
  edits: { patch: Partial<FightWithNode>; pending: boolean }[];
  lastFinished: number;
}

function visibleFight(save: FightSaves) {
  return save.edits.reduce((fight, edit) => ({ ...fight, ...edit.patch }), save.baseline);
}

interface WarNodeWithAllocations extends WarNode {
    allocations: (WarNodeAllocation & { nodeModifier: NodeModifier })[];
}

interface UseWarPlanningProps {
  war: War;
  warId: string;
  champions: WarPlannerChampion[];
  players: PlayerWithRoster[];
  updateWarFight: (updatedFight: Partial<WarFight> & {
    prefightUpdates?: { championId: number; playerId?: string | null }[]
  }) => Promise<{ success: boolean; error?: string }>;
  updateWarStatus: (warId: string, status: WarStatus) => Promise<WarMutationResult>;
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  userBattlegroup?: number | null;
  initialBattlegroup?: number;
  initialNodeNumber?: number;
  latestHistorySeason: number | null;
}

export function useWarPlanning({
  war,
  warId,
  champions,
  players,
  updateWarFight,
  updateWarStatus,
  seasonBans,
  warBans: initialWarBans,
  userBattlegroup,
  initialBattlegroup,
  initialNodeNumber,
  latestHistorySeason,
}: UseWarPlanningProps) {
  const router = useRouter();

  // UI State
  const initialNode = (war.mapType === WarMapType.BIG_THING ? warNodesDataBig : warNodesData).some(node => node.id === initialNodeNumber) ? initialNodeNumber! : null;
  const [rightPanelState, setRightPanelState] = useState<RightPanelState>(initialNode ? 'editor' : 'closed');
  const [activeTab, setActiveTab] = useState(initialBattlegroup && [1, 2, 3].includes(initialBattlegroup) ? `bg${initialBattlegroup}` : userBattlegroup != null ? `bg${userBattlegroup}` : "bg1");
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Selection State
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(initialNode);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  // Data State
  const [fightRows, setCurrentFights] = useState<FightWithNode[]>([]);
  // Bind death-summary availability to the response, including a successfully loaded empty BG.
  const [loadedFightsContext, setLoadedFightsContext] = useState<{ warId: string; battlegroup: number } | null>(null);
  const [nodesMap, setNodesMap] = useState<Map<number, WarNodeWithAllocations>>(new Map());
  // Fight IDs are unique across wars and battlegroups. Multiple saves may overlap.
  const fightSaves = useRef(new Map<string, FightSaves>());
  const saveRevision = useRef(0);
  
  // Derived Selection
  const currentBattlegroup = parseInt(activeTab.replace("bg", ""));
  // A snapshot can outlive its BG while the next request or an optimistic save is in flight.
  const currentFights = useMemo(
    () => fightRows.filter(f => f.warId === warId && f.battlegroup === currentBattlegroup),
    [fightRows, warId, currentBattlegroup]
  );
  const selectedFight = useMemo(() => {
    if (!selectedNodeId) return null;
    return currentFights.find(f => f.node.nodeNumber === selectedNodeId) || null;
  }, [currentFights, selectedNodeId]);

  const [extras, setExtraChampions] = useState<ExtraChampion[]>([]);
  const extraChampions = useMemo(
    () => extras.filter(e => e.battlegroup === currentBattlegroup && e.warId === warId),
    [extras, currentBattlegroup, warId]
  );
  const [warBans, setWarBans] = useState<WarBanWithChampion[]>(initialWarBans);
  const [status, setStatus] = useState<WarStatus>(war.status);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isCloseDialogOpen, setIsCloseDialogOpen] = useState(false);
  const [loadingFights, setLoadingFights] = useState(true);
  const [fightsRefresh, setFightsRefresh] = useState(0);
  const refreshFights = useCallback(() => setFightsRefresh(value => value + 1), []);
  const pollAfterCreate = useRef<(() => void) | null>(null);
  const [fightsError, setFightsError] = useState<string | null>(null);
  const [fightsLoadError, setFightsLoadError] = useState<{ warId: string; battlegroup: number; message: string } | null>(null);
  const [activeTactic, setActiveTactic] = useState<WarTacticWithTags | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [warProgress, setWarProgress] = useState<WarProgress | null>(null);

  // History State
  const [historyFilters, setHistoryFilters] = useHistoryFilters("attack", latestHistorySeason);
  const historyCache = useRef(new Map<string, HistoricalFightStat[]>());

  const deathSummaryError = fightsLoadError?.warId === warId && fightsLoadError.battlegroup === currentBattlegroup ? fightsLoadError.message : null;
  const fightsReady = !loadingFights && loadedFightsContext?.warId === warId && loadedFightsContext.battlegroup === currentBattlegroup;
  const deathSummaryLoading = !deathSummaryError && !fightsReady;

  // Fetch Active Tactic
  useEffect(() => {
    async function fetchTactic() {
      if (!war.season || !war.warTier) return;
      const tactic = await getActiveTactic(war.season, war.warTier);
      setActiveTactic(tactic);
    }
    fetchTactic();
  }, [war.season, war.warTier]);

  // Fetch Static Node Data ONCE
  useEffect(() => {
    async function fetchNodes() {
        try {
            const res = await fetch(`/api/war-planning/nodes?warId=${warId}`);
            if (res.ok) {
                const nodes: WarNodeWithAllocations[] = await res.json();
                const map = new Map(nodes.map(n => [n.nodeNumber, n]));
                setNodesMap(map);
            }
        } catch (e) {
            reportClientError("war_planning_fetch_nodes", e, { war_id: warId });
        }
    }
    fetchNodes();
  }, [warId]);

  // Fetch and poll within one effect lifetime: a BG can be revisited while an
  // older request for that same BG is still in flight.
  useEffect(() => {
    if (nodesMap.size === 0) return;

    let active = true;
    let requestSequence = 0;
    let latestSuccessfulRequest = 0;
    // Keep only the last accepted server snapshot for this war and battlegroup.
    // currentFights can contain optimistic edits that the server hasn't accepted.
    let snapshot: { etag: string; fights: FightWithNode[] } | null = null;
    setLoadingFights(true);
    setLoadedFightsContext(null);
    setFightsLoadError(null);
    setFightsError(null);

    async function fetchData(initial: boolean) {
      const request = ++requestSequence;
      const revisionAtStart = saveRevision.current;
      const baseline = snapshot;
      const canApply = () => active && request >= latestSuccessfulRequest;
      try {
        const [fightsRes, extrasData, progressData] = await Promise.all([
            fetch(`/api/war-planning/fights?warId=${warId}&battlegroup=${currentBattlegroup}`, {
              cache: 'no-store',
              headers: baseline ? { 'If-None-Match': baseline.etag } : undefined,
            }),
            getExtraChampions(warId, currentBattlegroup),
            getWarProgress(warId, currentBattlegroup)
        ]);

        if (!canApply()) return;
        const unchanged = fightsRes.status === 304 && baseline;
        if (!fightsRes.ok && !unchanged) {
          if (initial) throw new Error(`HTTP error! status: ${fightsRes.status}`);
        } else {
          let newFights: FightWithNode[];
          if (unchanged) {
            // A concurrent request might have replaced snapshot in the meantime.
            newFights = unchanged.fights;
            snapshot = unchanged;
          } else {
            const rawFights: FightWithNode[] = await fightsRes.json();
            if (!canApply()) return;
            newFights = rawFights.filter(f => f.node).map(f => ({
              ...f,
              node: nodesMap.get(f.node.nodeNumber) || { ...f.node, allocations: [] },
            }));
            const etag = fightsRes.headers.get('etag');
            snapshot = etag ? { etag, fights: newFights } : null;
          }
          latestSuccessfulRequest = request;

          // A poll can read the old note before a save and deliver it after that save finishes.
          // Reuse the same array on unchanged polls when there are no edits to reconcile.
          const mergedFights = fightSaves.current.size === 0 ? newFights : newFights.map(fight => {
            const save = fightSaves.current.get(fight.id);
            if (!save) return fight;
            if (save.edits.length || save.lastFinished > revisionAtStart) return visibleFight(save);
            fightSaves.current.delete(fight.id);
            return fight;
          });
          setCurrentFights(mergedFights);
          setLoadedFightsContext(previous => previous?.warId === warId && previous.battlegroup === currentBattlegroup ? previous : { warId, battlegroup: currentBattlegroup });
          // Poll recovery only clears load failures; save/status errors remain.
          setFightsLoadError(null);
          setLoadingFights(false);
        }

        // Extras and progress belong to the same accepted request context.
        setExtraChampions(prev => JSON.stringify(prev) !== JSON.stringify(extrasData) ? extrasData : prev);
        if (progressData) {
          setWarProgress(prev => JSON.stringify(prev) !== JSON.stringify(progressData) ? progressData : prev);
        }
      } catch (error) {
        if (!canApply()) return;
        if (!initial && isTransientPollingError(error)) return;
        reportClientError(initial ? "war_planning_fetch_data" : "war_planning_poll", error, {
          war_id: warId,
          battlegroup: currentBattlegroup,
        });
        if (initial) {
          const message = error instanceof Error ? error.message : String(error);
          setFightsLoadError({ warId, battlegroup: currentBattlegroup, message: message || "Failed to load war data." });
        }
      } finally {
        if (initial && canApply()) setLoadingFights(false);
      }
    }

    void fetchData(true);
    const poll = () => { if (!document.hidden) void fetchData(false); };
    pollAfterCreate.current = poll;
    let pollInterval = setInterval(poll, 5000);
    const onVisibilityChange = () => {
      if (document.hidden) return;
      clearInterval(pollInterval);
      poll();
      pollInterval = setInterval(poll, 5000);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      pollAfterCreate.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearInterval(pollInterval);
    };
  }, [warId, currentBattlegroup, nodesMap, fightsRefresh]);

  const validatePlayerAssignment = useCallback((playerId: string, newChampionId: number, nodeId: number) => {
    // 1. Check Bans
    const isSeasonBanned = seasonBans.some((b: SeasonBanWithChampion) => b.championId === newChampionId);
    if (isSeasonBanned) {
      return { isValid: false, error: "This champion is globally banned for this season." };
    }

    const isWarBanned = warBans.some((b: WarBanWithChampion) => b.championId === newChampionId);
    if (isWarBanned) {
      return { isValid: false, error: "This champion is banned for this war." };
    }

    // 2. Check Champion Limit (2 for Big Thing, 3 for Standard)
    const limit = war.mapType === WarMapType.BIG_THING ? 2 : 3;

    const playerFights = currentFights.filter((f: FightWithNode) => f.player?.id === playerId && f.node.nodeNumber !== nodeId);
    const usedChampionIds = new Set(playerFights.map((f: FightWithNode) => f.attacker?.id).filter((id: number | undefined | null) => id !== undefined && id !== null));

    // Also include prefight and extra champions for the limit
    currentFights.forEach((f: FightWithNode) => f.prefightChampions?.forEach((pf: NonNullable<FightWithNode['prefightChampions']>[number]) => {
      if (pf.player?.id === playerId) usedChampionIds.add(pf.id);
    }));
    extraChampions.forEach((ex: ExtraChampion) => {
      if (ex.playerId === playerId && ex.battlegroup === currentBattlegroup) usedChampionIds.add(ex.championId);
    });

    if (usedChampionIds.size >= limit && !usedChampionIds.has(newChampionId)) {
      return { isValid: false, error: `Player already has ${limit} unique champions assigned.` };
    }

    // 3. Map Restrictions (Path/Island/Final Side)
    if (war.mapType === WarMapType.STANDARD) {
      const existingNodes = playerFights.map(f => f.node.nodeNumber);
      const pathValidation = validateNodeAssignment(nodeId, existingNodes);
      if (!pathValidation.valid) {
        return { isValid: false, error: pathValidation.message };
      }
    }

    return { isValid: true };
  }, [currentFights, extraChampions, currentBattlegroup, seasonBans, warBans, war.mapType]);

  // Handlers
  const handleToggleStatus = useCallback(async () => {
    setFightsError(null);
    // Check if moving to FINISHED and result is not set
    if (status === WarStatus.PLANNING && (war.result === WarResult.UNKNOWN || war.enemyDeaths === null)) {
        setIsCloseDialogOpen(true);
        return;
    }

    try {
      setIsUpdatingStatus(true);
      const newStatus = status === WarStatus.PLANNING ? WarStatus.FINISHED : WarStatus.PLANNING;
      const result = await updateWarStatus(warId, newStatus);
      if (!result.success) {
        setFightsError(result.error);
        return;
      }
      setStatus(newStatus);
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportClientError("war_planning_update_status", err, { war_id: warId });
      setFightsError(message || "Failed to update war status.");
    } finally {
      setIsUpdatingStatus(false);
    }
  }, [status, warId, updateWarStatus, router, war.result, war.enemyDeaths]);

  const handleCloseSuccess = useCallback(() => {
    setFightsError(null);
    // CloseWarDialog already updated the server state; synchronize locally
    setStatus(WarStatus.FINISHED);
    setIsCloseDialogOpen(false);
    router.refresh();
  }, [router, setStatus, setIsCloseDialogOpen]);

  const handleNodeClick = useCallback((nodeId: number) => {
    setValidationError(null);
    setFightsError(null);
    setSelectedNodeId(nodeId);
    setRightPanelState('editor');
  }, []);

  const handleNavigateNode = useCallback((direction: 'up' | 'down' | 'left' | 'right') => {
    if (!selectedNodeId) return;

    const currentNodesData = war.mapType === WarMapType.BIG_THING ? warNodesDataBig : warNodesData;
    const currentNode = currentNodesData.find(n => n.id === selectedNodeId);
    
    if (!currentNode) return;

    // Filter nodes in the general direction
    const candidates = currentNodesData.filter(n => {
      // Only navigate to actual nodes (numeric IDs), not portals
      if (typeof n.id !== 'number') return false;
      if (n.id === selectedNodeId) return false;

      switch (direction) {
        case 'up':
          return n.y < currentNode.y;
        case 'down':
          return n.y > currentNode.y;
        case 'left':
          return n.x < currentNode.x;
        case 'right':
          return n.x > currentNode.x;
        default:
          return false;
      }
    });

    if (candidates.length === 0) return;

    // Find the one with the smallest weighted distance
    const bestNode = candidates.reduce((best, current) => {
      const dx = current.x - currentNode.x;
      const dy = current.y - currentNode.y;
      
      let score;
      if (direction === 'up' || direction === 'down') {
        // Vertical movement: dy is primary, dx is secondary
        // We prefer nodes that are more vertically aligned (smaller dx)
        score = Math.abs(dy) + Math.abs(dx) * 2; 
      } else {
        // Horizontal movement: dx is primary, dy is secondary
        // We prefer nodes that are more horizontally aligned (smaller dy)
        score = Math.abs(dx) + Math.abs(dy) * 2;
      }

      if (!best || score < best.score) {
        return { node: current, score };
      }
      return best;
    }, null as { node: (typeof currentNodesData)[0], score: number } | null);

    if (bestNode) {
      handleNodeClick(bestNode.node.id as number);
    }
  }, [selectedNodeId, handleNodeClick, war.mapType]);

  const handleEditorClose = useCallback(() => {
    setValidationError(null);
    setFightsError(null);
    setRightPanelState('closed');
    setSelectedNodeId(null);
  }, []);

  const toggleTools = useCallback(() => {
    setRightPanelState((prev: RightPanelState) => prev === 'tools' ? 'closed' : 'tools');
  }, []);

  const handleAddExtra = useCallback(async (playerId: string, championId: number) => {
    setFightsError(null);
    const champ = champions.find(c => c.id === championId);
    if (!champ) return;

    const tempId = "temp-" + Date.now();
    const newExtra: ExtraChampion = {
      id: tempId,
      warId,
      battlegroup: currentBattlegroup,
      playerId,
      championId,
      champion: { id: champ.id, name: champ.name, images: champ.images }
    };

    setExtraChampions((prev: ExtraChampion[]) => [...prev, newExtra]);

    try {
      const created = await addExtraChampion(warId, currentBattlegroup, playerId, championId);
      setExtraChampions((prev: ExtraChampion[]) => prev.map((x: ExtraChampion) => x.id === tempId ? { ...x, id: created.id } : x));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportClientError("war_planning_add_extra_champion", err, {
        war_id: warId,
        battlegroup: currentBattlegroup,
      });
      setExtraChampions((prev: ExtraChampion[]) => prev.filter((x: ExtraChampion) => x.id !== tempId));
      setFightsError(message || "Failed to add extra champion.");
    }
  }, [warId, currentBattlegroup, champions]);

  const handleRemoveExtra = useCallback(async (extraId: string) => {
    setFightsError(null);
    const toRemove = extraChampions.find((x: ExtraChampion) => x.id === extraId);
    if (!toRemove) return;

    setExtraChampions((prev: ExtraChampion[]) => prev.filter((x: ExtraChampion) => x.id !== extraId));

    try {
      const result = await removeExtraChampion(extraId);
      if (!result.success) {
        setExtraChampions((prev: ExtraChampion[]) => [...prev, toRemove]);
        setFightsError(result.error);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportClientError("war_planning_remove_extra_champion", err, { extra_id: extraId });
      setExtraChampions((prev: ExtraChampion[]) => [...prev, toRemove]);
      setFightsError(message || "Failed to remove extra champion.");
    }
  }, [extraChampions]);

  const handleAddWarBan = useCallback(async (championId: number) => {
    setFightsError(null);
    const champ = champions.find(c => c.id === championId);
    if (!champ) return;

    // Optimistic
    const tempId = "temp-" + Date.now();
    const newBan: WarBanWithChampion = {
      id: tempId,
      warId,
      championId,
      createdAt: new Date(),
      champion: { id: champ.id, name: champ.name, images: champ.images }
    };

    setWarBans((prev: WarBanWithChampion[]) => [...prev, newBan]);

    try {
      const created = await addWarBan(warId, championId);
      setWarBans((prev: WarBanWithChampion[]) => prev.map((x: WarBanWithChampion) => x.id === tempId ? { ...x, id: created.id } : x));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportClientError("war_planning_add_war_ban", err, { war_id: warId });
      setWarBans((prev: WarBanWithChampion[]) => prev.filter((x: WarBanWithChampion) => x.id !== tempId));
      setFightsError(message || "Failed to add war ban.");
    }
  }, [warId, champions]);

  const handleRemoveWarBan = useCallback(async (banId: string) => {
    setFightsError(null);
    const toRemove = warBans.find((x: WarBanWithChampion) => x.id === banId);
    if (!toRemove) return;

    setWarBans((prev: WarBanWithChampion[]) => prev.filter((x: WarBanWithChampion) => x.id !== banId));

    try {
      const result = await removeWarBan(banId);
      if (!result.success) {
        setWarBans((prev: WarBanWithChampion[]) => [...prev, toRemove]);
        setFightsError(result.error);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportClientError("war_planning_remove_war_ban", err, { ban_id: banId });
      setWarBans((prev: WarBanWithChampion[]) => [...prev, toRemove]);
      setFightsError(message || "Failed to remove war ban.");
    }
  }, [warBans]);

  const handleSaveFight = useCallback(async (updatedFight: Partial<WarFight> & {
    prefightUpdates?: { championId: number; playerId?: string | null }[]
  }) => {
    setValidationError(null);
    setFightsError(null);

    // The editor identifies nodes by map number. The create action requires
    // the database ID and must never run for a still-loading battlegroup.
    const fightToUpdate = currentFights.find(f => updatedFight.id
      ? f.id === updatedFight.id
      : f.warId === updatedFight.warId && f.battlegroup === updatedFight.battlegroup && f.node.nodeNumber === updatedFight.nodeId
    );
    if (!updatedFight.id) {
      const node = updatedFight.nodeId && nodesMap.get(updatedFight.nodeId);
      if (!node || !fightsReady || updatedFight.warId !== warId || updatedFight.battlegroup !== currentBattlegroup) {
        setFightsError("Wait for this battlegroup to load before saving.");
        return;
      }
      updatedFight = { ...updatedFight, nodeId: node.id, id: fightToUpdate?.id };
    }

    if (fightToUpdate) {
      const targetPlayerId = updatedFight.playerId !== undefined ? updatedFight.playerId : fightToUpdate.player?.id;
      const targetAttackerId = updatedFight.attackerId !== undefined ? updatedFight.attackerId : fightToUpdate.attacker?.id;

      if (targetPlayerId && targetAttackerId) {
        const validation = validatePlayerAssignment(targetPlayerId, targetAttackerId, fightToUpdate.node.nodeNumber);
        if (!validation.isValid) {
          setValidationError(validation.error || "Invalid assignment");
          return;
        }
      }
    }

    // Each patch contains only the edited fields. Never capture an earlier
    // optimistic value as the rollback baseline for a later request.
    const save: FightSaves | undefined = fightToUpdate && (fightSaves.current.get(fightToUpdate.id) ?? {
      baseline: fightToUpdate, edits: [], lastFinished: 0,
    });
    const patch: Partial<FightWithNode> = {};
    const edit = { patch, pending: true };
    if (save) {
      const championFor = (id: number | null) => {
        const champ = champions.find(c => c.id === id);
        return champ ? { id: champ.id, name: champ.name, images: champ.images, class: champ.class, tags: champ.tags ?? [] } : null;
      };
      const playerFor = (id?: string | null) => {
        const player = players.find(p => p.id === id);
        return player ? { id: player.id, ingameName: player.ingameName, avatar: player.avatar } : null;
      };
      const { notes, death, attackerId, defenderId, playerId, prefightUpdates } = updatedFight;
      if (notes !== undefined) patch.notes = notes;
      if (updatedFight.masteryRequirements !== undefined) {
        patch.masteryRequirements = readMasteryRequirements(updatedFight.masteryRequirements);
      }
      if (death !== undefined) patch.death = death;
      if (attackerId !== undefined) {
        patch.attackerId = attackerId;
        patch.attacker = championFor(attackerId);
      }
      if (defenderId !== undefined) {
        patch.defenderId = defenderId;
        patch.defender = championFor(defenderId);
      }
      if (playerId !== undefined) {
        patch.playerId = playerId;
        patch.player = playerFor(playerId);
      }
      if (prefightUpdates) {
        patch.prefightChampions = prefightUpdates.flatMap(update => {
          const champ = championFor(update.championId);
          return champ ? [{ ...champ, fightPrefightId: 'temp-' + champ.id, player: playerFor(update.playerId) }] : [];
        });
      }
      save.edits.push(edit);
      fightSaves.current.set(save.baseline.id, save);
      const visible = visibleFight(save);
      setCurrentFights(prev => prev.map(f => f.id === visible.id ? visible : f));
    }

    // Auto-convert Extra Assignment to Normal Assignment
    if (updatedFight.attackerId && fightToUpdate) {
        const targetPlayerId = updatedFight.playerId ?? fightToUpdate.player?.id;
        if (targetPlayerId) {
            const extra = extraChampions.find(e => e.playerId === targetPlayerId && e.championId === updatedFight.attackerId && e.battlegroup === currentBattlegroup);
            if (extra) {
                handleRemoveExtra(extra.id);
            }
        }
    }

    if (updatedFight.prefightUpdates && fightToUpdate) {
        updatedFight.prefightUpdates.forEach(update => {
            if (update.playerId) {
                const extra = extraChampions.find(e => e.playerId === update.playerId && e.championId === update.championId && e.battlegroup === currentBattlegroup);
                if (extra) {
                    handleRemoveExtra(extra.id);
                }
            }
        });
    }

    let succeeded = false;
    try {
      const result = await updateWarFight(updatedFight);
      succeeded = result?.success !== false;
      // Retrieve the new ID and first rule before the next addition replaces the list.
      if (succeeded && !fightToUpdate && updatedFight.masteryRequirements !== undefined) pollAfterCreate.current?.();
      if (!succeeded) setFightsError(result?.error || "Failed to save changes.");
    } catch (err: unknown) {
      reportClientError("war_planning_save_fight", err, {
        war_id: warId,
        fight_id: updatedFight.id,
        node_id: updatedFight.nodeId,
      });
      setFightsError("We couldn't confirm the save. Check the latest fight details before trying again.");
    } finally {
      if (save) {
        edit.pending = false;
        if (!succeeded) save.edits = save.edits.filter(entry => entry !== edit);
        // Commit only the settled prefix so out-of-order responses respect edit order.
        while (save.edits.length && !save.edits[0].pending) {
          save.baseline = { ...save.baseline, ...save.edits.shift()!.patch };
        }
        save.lastFinished = ++saveRevision.current;
        if (!succeeded) {
          const visible = visibleFight(save);
          setCurrentFights(prev => prev.map(f => f.id === visible.id ? visible : f));
        }
      }
    }
  }, [
    updateWarFight, 
    champions, 
    players, 
    validatePlayerAssignment, 
    currentFights,
    extraChampions,
    currentBattlegroup,
    handleRemoveExtra,
    nodesMap,
    fightsReady,
    warId,
  ]);

  return {
    // State
    rightPanelState,
    setRightPanelState,
    activeTab,
    setActiveTab,
    isFullscreen,
    setIsFullscreen,
    selectedNodeId,
    selectedFight,
    selectedPlayerId,
    setSelectedPlayerId,
    currentFights,
    extraChampions,
    status,
    isUpdatingStatus,
    isCloseDialogOpen,
    setIsCloseDialogOpen,
    loadingFights,
    fightsError: fightsError || deathSummaryError,
    loadedFightsContext,
    fightsReady,
    deathSummaryLoading,
    deathSummaryError,
    activeTactic,
    historyFilters,
    setHistoryFilters,
    historyCache,
    currentBattlegroup,
    validationError,
    setValidationError,
    warProgress,
    // Bans
    seasonBans,
    warBans,

    // Handlers
    handleToggleStatus,
    handleCloseSuccess,
    handleNodeClick,
    handleNavigateNode,
    handleEditorClose,
    toggleTools,
    handleSaveFight,
    refreshFights,
    handleAddExtra,
    handleRemoveExtra,
    handleAddWarBan,
    handleRemoveWarBan,
  };
}

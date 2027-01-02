import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { War, WarStatus, WarResult, WarTactic, WarMapType, WarNode, WarNodeAllocation, NodeModifier, Tag } from "@prisma/client";
import type { WarPlannerChampion } from "@/types/champion";
import { HistoricalFightStat } from "@/app/planning/history-actions";
import { getActiveTactic, addExtraChampion, removeExtraChampion, getExtraChampions, addWarBan, removeWarBan, getWarProgress, type WarProgress, type ExtraChampion, type WarMutationResult, type updateWarFight } from "@/app/planning/actions";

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
  created?: boolean;
}

type FightEdit = Parameters<typeof updateWarFight>[0];

interface CreateQueue {
  tail: Promise<FightWithNode | undefined>;
  fightId?: string;
  hasWaitingEdits: boolean;
}

function slotKey(warId: string, battlegroup: number, nodeId: number) {
  return JSON.stringify([warId, battlegroup, nodeId]);
}

// Match updateWarFight's offseason ID only to recognize a row in an authorized
// poll. The server still owns creation and derives the ID from the key.
async function expectedFightId(warId: string, battlegroup: number, nodeId: number, key: string) {
  const input = JSON.stringify([warId, battlegroup, nodeId, key.toLowerCase()]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return "wf_" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function editorFight(fights: FightWithNode[], nodeNumber: number, target: string | null | undefined) {
  // Only an unbound editor may use position. null reserves an unresolved create.
  return fights.find(f => f.node.nodeNumber === nodeNumber && (target === undefined || f.id === target));
}

function extraKey({ warId, battlegroup, playerId, championId }: Omit<ExtraChampion, "id" | "champion">) {
  return JSON.stringify([warId, battlegroup, playerId, championId]);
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
  updateWarFight: typeof updateWarFight;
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
  const [nodeData, setNodeData] = useState<{
    warId: string; nodes?: Map<number, WarNodeWithAllocations>; error?: string;
  } | null>(null);
  const nodesMap = nodeData?.warId === warId ? nodeData.nodes : undefined;
  const mapError = nodeData?.warId === warId ? nodeData.error : undefined;
  const [nodesRetry, setNodesRetry] = useState(0);
  // Fight IDs are unique across wars and battlegroups. Multiple saves may overlap.
  const fightSaves = useRef(new Map<string, FightSaves>());
  const saveRevision = useRef(0);
  const convertedExtras = useRef(new Map<string, number>());
  const creating = useRef(new Map<string, CreateQueue>());
  const unconfirmedCreates = useRef(new Map<string, {
    original: FightEdit;
    expectedId?: Promise<string | undefined>;
    waitForRead?: number;
  }>());
  // Offseason siblings share a map number, but each editor owns one fight ID.
  const [editorTargets, setEditorTargets] = useState(new Map<string, string | null>());
  
  // Derived Selection
  const currentBattlegroup = parseInt(activeTab.replace("bg", ""));
  // A snapshot can outlive its BG while the next request or an optimistic save is in flight.
  const currentFights = useMemo(
    () => fightRows.filter(f => f.warId === warId && f.battlegroup === currentBattlegroup),
    [fightRows, warId, currentBattlegroup]
  );
  const selectedNode = selectedNodeId && nodesMap?.get(selectedNodeId);
  const selectedSlot = selectedNode ? slotKey(warId, currentBattlegroup, selectedNode.id) : undefined;
  const selectedTarget = selectedSlot ? editorTargets.get(selectedSlot) : undefined;
  const selectedFight = selectedNodeId ? editorFight(currentFights, selectedNodeId, selectedTarget) ?? null : null;
  const selectedId = selectedFight?.id;
  useEffect(() => {
    if (war.warNumber !== null || !selectedSlot || !selectedId || selectedTarget !== undefined) return;
    setEditorTargets(prev => prev.has(selectedSlot) ? prev : new Map(prev).set(selectedSlot, selectedId));
  }, [war.warNumber, selectedSlot, selectedId, selectedTarget]);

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
  const refreshFights = useCallback(() => {
    if (nodesMap) setFightsRefresh(value => value + 1);
    else setNodesRetry(value => value + 1);
  }, [nodesMap]);
  const activePoll = useRef<{ warId: string; battlegroup: number; poll: () => void } | null>(null);
  const [fightsError, setFightsError] = useState<string | null>(null);
  const [fightsLoadError, setFightsLoadError] = useState<{ warId: string; battlegroup: number; message: string } | null>(null);
  const [activeTactic, setActiveTactic] = useState<WarTacticWithTags | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [warProgress, setWarProgress] = useState<WarProgress | null>(null);

  // History State
  const [historyFilters, setHistoryFilters] = useHistoryFilters("attack", latestHistorySeason);
  const historyCache = useRef(new Map<string, HistoricalFightStat[]>());

  const deathSummaryError = mapError ?? (fightsLoadError?.warId === warId && fightsLoadError.battlegroup === currentBattlegroup ? fightsLoadError.message : null);
  const fightsReady = !!nodesMap && !loadingFights && loadedFightsContext?.warId === warId && loadedFightsContext.battlegroup === currentBattlegroup;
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

  // A map failure affects all BGs. Retry the map before starting fight polling.
  useEffect(() => {
    let active = true;
    setNodeData(null);
    setLoadedFightsContext(null);
    setFightsLoadError(null);
    setFightsError(null);
    setLoadingFights(true);
    async function fetchNodes() {
      try {
        const res = await fetch(`/api/war-planning/nodes?warId=${warId}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`Map request failed (${res.status})`);
        const nodes: WarNodeWithAllocations[] = await res.json();
        if (!Array.isArray(nodes) || !nodes.length) throw new Error("Empty war map");
        if (active) setNodeData({ warId, nodes: new Map(nodes.map(n => [n.nodeNumber, n])) });
      } catch (e) {
        if (!active) return;
        reportClientError("war_planning_fetch_nodes", e, { war_id: warId });
        setNodeData({ warId, error: "Could not load the war map." });
        setLoadingFights(false);
      }
    }
    void fetchNodes();
    return () => { active = false; };
  }, [warId, nodesRetry]);

  // Fetch and poll within one effect lifetime: a BG can be revisited while an
  // older request for that same BG is still in flight.
  useEffect(() => {
    if (!nodesMap) return;
    const map = nodesMap;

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
              node: map.get(f.node.nodeNumber) || { ...f.node, allocations: [] },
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
          // A pre-create snapshot (including a 304) has no row to merge.
          for (const [id, save] of fightSaves.current) {
            const fight = save.baseline;
            if (!save.created || fight.warId !== warId || fight.battlegroup !== currentBattlegroup) continue;
            if (mergedFights.some(row => row.id === id)) continue;
            if (save.edits.length || save.lastFinished > revisionAtStart) mergedFights.push(visibleFight(save));
            else fightSaves.current.delete(id);
          }
          if (unconfirmedCreates.current.size) {
            for (const node of map.values()) {
              const slot = slotKey(warId, currentBattlegroup, node.id);
              const retry = unconfirmedCreates.current.get(slot);
              if (!retry || (retry.waitForRead ?? 0) > revisionAtStart) continue;
              // An empty read or a sibling alone can race a late commit.
              // Only the exact row can consume the pending key.
              if (!retry.original.createKey) {
                unconfirmedCreates.current.delete(slot);
              } else {
                retry.waitForRead = undefined;
                if (!newFights.some(f => f.nodeId === node.id)) continue;
                void retry.expectedId?.then(id => {
                  if (!canApply() || unconfirmedCreates.current.get(slot) !== retry) return;
                  if (!id || !newFights.some(f => f.nodeId === node.id && f.id === id)) return;
                  unconfirmedCreates.current.delete(slot);
                  setEditorTargets(prev => new Map(prev).set(slot, id));
                });
              }
            }
          }
          setCurrentFights(mergedFights);
          setLoadedFightsContext(previous => previous?.warId === warId && previous.battlegroup === currentBattlegroup ? previous : { warId, battlegroup: currentBattlegroup });
          // Poll recovery only clears load failures; save/status errors remain.
          setFightsLoadError(null);
          setLoadingFights(false);
        }

        // Extras and progress belong to the same accepted request context.
        const freshExtras = extrasData.filter(extra => (convertedExtras.current.get(extraKey(extra)) ?? 0) <= revisionAtStart);
        setExtraChampions(prev => JSON.stringify(prev) !== JSON.stringify(freshExtras) ? freshExtras : prev);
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
    activePoll.current = { warId, battlegroup: currentBattlegroup, poll };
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
      activePoll.current = null;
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

  const persistFight = useCallback(async (
    updatedFight: FightEdit,
    fightToUpdate?: FightWithNode,
    create?: { node: WarNodeWithAllocations; slot: string },
  ): Promise<FightWithNode | undefined> => {
    const isActive = () => activePoll.current?.warId === warId && activePoll.current.battlegroup === currentBattlegroup;
    if (fightToUpdate) {
      const targetPlayerId = updatedFight.playerId !== undefined ? updatedFight.playerId : fightToUpdate.playerId ?? fightToUpdate.player?.id;
      const targetAttackerId = updatedFight.attackerId !== undefined ? updatedFight.attackerId : fightToUpdate.attackerId ?? fightToUpdate.attacker?.id;

      if (targetPlayerId && targetAttackerId) {
        const validation = validatePlayerAssignment(targetPlayerId, targetAttackerId, fightToUpdate.node.nodeNumber);
        if (!validation.isValid) {
          if (isActive()) setValidationError(validation.error || "Invalid assignment");
          return fightToUpdate;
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
    if (save) {
      save.edits.push(edit);
      fightSaves.current.set(save.baseline.id, save);
      const visible = visibleFight(save);
      setCurrentFights(prev => prev.map(f => f.id === visible.id ? visible : f));
    }

    let succeeded = false;
    try {
      const result = await updateWarFight(updatedFight).catch(error => {
        // A later edit may already be waiting for this ID, even after the
        // planner left the BG. Retry the original keyed create once. A
        // server rejection resolves normally and is never retried here.
        if (create && updatedFight.createKey && creating.current.get(create.slot)?.hasWaitingEdits) {
          return updateWarFight(updatedFight);
        }
        throw error;
      });
      if (!result.success) {
        if (isActive()) setFightsError(result.error || "Failed to save changes.");
      } else {
        succeeded = true;
        const revision = ++saveRevision.current;
        if (create) {
          const queue = creating.current.get(create.slot);
          if (queue) queue.fightId = result.fightId;
          setEditorTargets(prev => new Map(prev).set(create.slot, result.fightId));
        }
        if (create && result.replayed && !result.committed) {
          // An ID-only replay can still drain the queue. Wait for a poll
          // before displaying values rather than trusting the retry payload.
          unconfirmedCreates.current.set(create.slot, {
            original: updatedFight, expectedId: Promise.resolve(result.fightId), waitForRead: revision,
          });
          if (isActive()) {
            setFightsError("The original fight was already saved. Check the latest details before editing again.");
            activePoll.current?.poll();
          }
          return;
        }
        if (result.convertedExtras.length) {
          const keys = new Set(result.convertedExtras.map(pair => extraKey({ ...pair, warId, battlegroup: currentBattlegroup })));
          for (const key of keys) convertedExtras.current.set(key, revision);
          setExtraChampions(prev => prev.filter(extra => !keys.has(extraKey(extra))));
        }
        if (create) {
          unconfirmedCreates.current.delete(create.slot);
          // A replay can be much older than the current assignment. Use the
          // committed fields as the rollback baseline for every queued edit.
          const row = result.committed;
          const initial = row ? {
            ...row,
            attacker: championFor(row.attackerId),
            defender: championFor(row.defenderId),
            player: playerFor(row.playerId),
            masteryRequirements: readMasteryRequirements(row.masteryRequirements),
            prefightChampions: row.prefightChampions.flatMap(pf => {
              const champ = championFor(pf.championId);
              return champ ? [{ ...champ, fightPrefightId: pf.id, player: playerFor(pf.playerId) }] : [];
            }),
          } : patch;
          const created: FightWithNode = {
            type: "attack", id: result.fightId, warId, battlegroup: currentBattlegroup,
            node: create.node, nodeId: create.node.id, createdAt: new Date(),
            defender: null, attacker: null, player: null, defenderId: null, attackerId: null, playerId: null,
            death: 0, notes: null, videoId: null, contribution: null, attemptOfId: null,
            attemptNumber: 1, attemptCount: 1, attemptRevision: 0, ...initial,
          };
          // A poll can already have exposed the committed row and enabled a later edit.
          const tracked = fightSaves.current.get(created.id) ?? { baseline: created, edits: [], lastFinished: revision };
          tracked.created = true;
          tracked.lastFinished = revision;
          fightSaves.current.set(created.id, tracked);
          const visible = visibleFight(tracked);
          if (isActive()) {
            setCurrentFights(prev => prev.some(f => f.id === visible.id) ? prev : [...prev, visible]);
            activePoll.current?.poll();
          }
          return visible;
        }
      }
    } catch (err: unknown) {
      reportClientError("war_planning_save_fight", err, {
        war_id: warId,
        fight_id: updatedFight.id,
        node_id: updatedFight.nodeId,
      });
      // A transport failure can occur after commit. Require a fresh read before another create.
      if (create) {
        const key = updatedFight.createKey;
        // If Web Crypto is unavailable, keep the slot reserved for a keyed
        // retry instead of guessing which of the polled rows was ours.
        const expectedId = key
          ? expectedFightId(warId, currentBattlegroup, create.node.id, key).catch(() => undefined)
          : undefined;
        unconfirmedCreates.current.set(create.slot, {
          original: updatedFight, expectedId, waitForRead: ++saveRevision.current,
        });
      }
      if (isActive()) {
        setFightsError("We couldn't confirm the save. Check the latest fight details before trying again.");
        if (create) activePoll.current?.poll();
      }
    } finally {
      if (create && !succeeded && !unconfirmedCreates.current.get(create.slot)?.original.createKey) {
        setEditorTargets(prev => {
          const next = new Map(prev);
          next.delete(create.slot);
          return next;
        });
      }
      if (save) {
        edit.pending = false;
        if (!succeeded) save.edits = save.edits.filter(entry => entry !== edit);
        // Commit only the settled prefix so out-of-order responses respect edit order.
        while (save.edits.length && !save.edits[0].pending) {
          save.baseline = { ...save.baseline, ...save.edits.shift()!.patch };
        }
        save.lastFinished = succeeded ? saveRevision.current : ++saveRevision.current;
        if (!succeeded) {
          const visible = visibleFight(save);
          setCurrentFights(prev => prev.map(f => f.id === visible.id ? visible : f));
        }
      }
    }
    return save && visibleFight(save);
  }, [updateWarFight, champions, players, validatePlayerAssignment, currentBattlegroup, warId]);

  const handleSaveFight = useCallback(async (edit: FightEdit) => {
    setValidationError(null);
    setFightsError(null);

    const track = async (slot: string, task: CreateQueue["tail"], pending?: CreateQueue) => {
      const queue = pending ?? { tail: task, hasWaitingEdits: false };
      queue.tail = task;
      queue.hasWaitingEdits = !!pending;
      creating.current.set(slot, queue);
      try {
        await task;
      } finally {
        if (queue.tail === task) creating.current.delete(slot);
      }
    };

    if (edit.id) {
      const existing = currentFights.find(f => f.id === edit.id);
      const slot = existing
        ? slotKey(warId, currentBattlegroup, existing.nodeId)
        : Array.from(creating.current).find(([, queue]) => queue.fightId === edit.id)?.[0];
      const pending = slot ? creating.current.get(slot) : undefined;
      // The create may have published its ID while earlier edits are still
      // draining. Never redirect an explicit sibling ID to the queue's fight.
      if (slot && pending?.hasWaitingEdits && (!pending.fightId || pending.fightId === edit.id)) {
        return track(slot, pending.tail.then(async latest => {
          if (latest?.id === edit.id) return persistFight(edit, latest);
          await persistFight(edit, existing);
          return latest;
        }), pending);
      }
      await persistFight(edit, existing);
      return;
    }

    // Only the editor's empty slot is serialized. Existing offseason fights
    // on the same node are independent and are always edited by ID.
    const node = edit.nodeId && nodesMap?.get(edit.nodeId);
    if (!node || !fightsReady || edit.warId !== warId || edit.battlegroup !== currentBattlegroup) {
      setFightsError("Wait for this battlegroup to load before saving.");
      return;
    }
    const slot = slotKey(warId, currentBattlegroup, node.id);
    const pending = creating.current.get(slot);
    const update = (fight?: FightWithNode) => {
      const id = fight?.id ?? creating.current.get(slot)?.fightId;
      if (id) return persistFight({ ...edit, nodeId: node.id, id }, fight);
    };
    if (pending) return track(slot, pending.tail.then(update), pending);
    const target = editorTargets.get(slot);
    const existing = editorFight(currentFights, node.nodeNumber, target);
    if (existing) {
      await update(existing);
      return;
    }
    const retry = unconfirmedCreates.current.get(slot);
    if (retry?.waitForRead !== undefined && !retry.original.createKey) {
      setFightsError("Wait for the latest fight details before trying again.");
      activePoll.current?.poll();
      return;
    }
    // A caller may still have the empty render between commit and React's next render.
    const adopted = Array.from(fightSaves.current.values()).find(save => save.created &&
      save.baseline.warId === warId && save.baseline.battlegroup === currentBattlegroup && save.baseline.nodeId === node.id);
    if (adopted) {
      await update(visibleFight(adopted));
      return;
    }
    setEditorTargets(prev => new Map(prev).set(slot, null));
    if (retry?.original.createKey) {
      // Reusing the key with a different payload could silently discard the
      // later edit on replay. Resolve the original intent, then edit by ID.
      const original = retry.original;
      const task = persistFight(original, undefined, { node, slot });
      const changed = (Object.keys(edit) as (keyof FightEdit)[]).some(key =>
        key !== "nodeId" && JSON.stringify(edit[key]) !== JSON.stringify(original[key]));
      if (!changed) return track(slot, task);
      return track(slot, task.then(update), { tail: task, hasWaitingEdits: true });
    }
    const payload = { ...edit, nodeId: node.id };
    if (war.warNumber === null) payload.createKey = crypto.randomUUID();
    return track(slot, persistFight(payload, undefined, { node, slot }));
  }, [currentFights, currentBattlegroup, fightsReady, nodesMap, persistFight, editorTargets, warId, war.warNumber]);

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

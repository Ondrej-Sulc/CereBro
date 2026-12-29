import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { WarDefensePlacement, WarNode, WarNodeAllocation, NodeModifier, WarMapType } from "@prisma/client";
import type { WarPlannerChampion } from "@/types/champion";
import { PlacementWithNode, PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import { RightPanelState } from "./use-war-planning";
import { warNodesData, warNodesDataBig } from "@cerebro/core/data/war-planning/nodes-data";
import { reportClientError } from "@/lib/observability/client";
import { isTransientPollingError } from "@/lib/transient-client-errors";
import { getWarMapNodeNumbers, filterWarMapPlacements } from '@cerebro/core/domain/war-map';

interface WarNodeWithAllocations extends WarNode {
    allocations: (WarNodeAllocation & { nodeModifier: NodeModifier })[];
}

interface UseDefensePlanningProps {
  planId: string;
  champions: WarPlannerChampion[];
  players: PlayerWithRoster[];
  updatePlacement: (updatedPlacement: Partial<WarDefensePlacement>, swapWith?: Partial<WarDefensePlacement>) => Promise<void>;
  userBattlegroup?: number | null;
  mapType: WarMapType;
}

function placementKey({ battlegroup, nodeId }: Pick<WarDefensePlacement, 'battlegroup' | 'nodeId'>) {
  return `${battlegroup}:${nodeId}`;
}

const DEFAULT_READ_TIMEOUT = 15_000;
const MAX_READ_TIMEOUT = 60_000;

// Identity changes on every plan visit and after loss of access, even for the same ID.
type PlanSession = { planId: string };

interface PlacementSync {
  session: PlanSession | null;
  etag: string | null;
  pending: Set<{ key: string }>;
  protectedKeys?: Set<string>;
  refresh: () => void;
}

export function useDefensePlanning({
  planId,
  champions,
  players,
  updatePlacement,
  userBattlegroup,
  mapType,
}: UseDefensePlanningProps) {
  // UI State
  const [rightPanelState, setRightPanelState] = useState<RightPanelState>('closed');
  const [activeTab, setActiveTab] = useState(userBattlegroup != null ? `bg${userBattlegroup}` : "bg1");
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Selection State
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  // Data State
  const [snapshot, setSnapshot] = useState<{ session: PlanSession; rows: PlacementWithNode[] } | null>(null);
  const [nodesMap, setNodesMap] = useState<Map<number, WarNodeWithAllocations>>(new Map());
  const placementSync = useRef<PlacementSync | null>(null);
  const mapNodeNumbers = useMemo(() => new Set(getWarMapNodeNumbers(mapType)), [mapType]);
  const activePlan = snapshot?.session.planId === planId ? snapshot : null;
  const mapPlacements = useMemo(() => activePlan ? filterWarMapPlacements(activePlan.rows, mapType) : [],
    [activePlan, mapType]);

  const currentBattlegroup = useMemo(() => {
      const match = activeTab.match(/^bg(\d+)$/);
      if (match && match[1]) {
          const num = parseInt(match[1], 10);
          if (Number.isFinite(num)) return num;
      }
      return 1; // Safe default
  }, [activeTab]);

  // Derived: Filtered Placements for current BG
  const filteredPlacements = useMemo(() => {
      return mapPlacements.filter(p => p.battlegroup === currentBattlegroup);
  }, [mapPlacements, currentBattlegroup]);

  // Derived Selection
  const selectedPlacement = useMemo(() => {
    if (!selectedNodeId) return null;
    return filteredPlacements.find(p => p.node.nodeNumber === selectedNodeId) || null;
  }, [filteredPlacements, selectedNodeId]);

  const [loadingPlacements, setLoadingPlacements] = useState(false);
  const [placementLoadError, setPlacementLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Fetch Static Node Data ONCE
  useEffect(() => {
    const controller = new AbortController();
    setNodesMap(previous => previous.size ? new Map() : previous);
    
    async function fetchNodes() {
        try {
            const res = await fetch(`/api/war-planning/nodes?planId=${planId}`, {
                signal: controller.signal
            });
            if (!res.ok) throw new Error("Failed to load map data");
            const data: WarNodeWithAllocations[] = await res.json();
            if (controller.signal.aborted) return;
            
            const map = new Map<number, WarNodeWithAllocations>();
            data.forEach(n => { if (mapNodeNumbers.has(n.nodeNumber)) map.set(n.nodeNumber, n); });
            setNodesMap(map);
        } catch (err) {
            if (controller.signal.aborted) return;
            reportClientError("defense_planning_fetch_nodes", err, { plan_id: planId });
            setError("Failed to load map configuration.");
        }
    }
    fetchNodes();
    
    return () => controller.abort();
  }, [planId, mapNodeNumbers]);

  // A validator is usable only while the UI represents the complete server response.
  useEffect(() => {
    let inFlight: AbortController | undefined;
    let readTimeout = DEFAULT_READ_TIMEOUT;
    const sync: PlacementSync = {
      session: null, etag: null, pending: new Set(),
      refresh: () => {
        inFlight?.abort();
        void load(true);
      },
    };
    placementSync.current = sync;
    clearPlan();
    setPlacementLoadError(null);
    setError(null);

    function clearPlan() {
      sync.session = null;
      sync.etag = null;
      sync.pending.clear();
      setSnapshot(null);
      setSelectedNodeId(null);
      setSelectedPlayerId(null);
      setRightPanelState('closed');
    }

    async function load(initial: boolean) {
      if (initial) setLoadingPlacements(true);
      const controller = new AbortController();
      inFlight = controller;
      const { signal } = controller;
      // Preserve every edit overlapping this read, even if the save finishes first.
      const protectedKeys = new Set(Array.from(sync.pending, save => save.key));
      sync.protectedKeys = protectedKeys;
      const timeout = setTimeout(() => {
        // Only a real timeout extends the next attempt, never navigation or a save refresh.
        readTimeout = Math.min(readTimeout * 2, MAX_READ_TIMEOUT);
        controller.abort();
        if (!sync.session) setPlacementLoadError("Loading defense placements timed out.");
        if (initial) setLoadingPlacements(false);
      }, readTimeout);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });

      try {
        const res = await fetch(`/api/war-planning/placements?planId=${planId}`, {
          signal, cache: 'no-store',
          headers: sync.etag ? { 'If-None-Match': sync.etag } : undefined,
        });
        if (signal.aborted) return;
        if (res.status === 304 && sync.session) {
          readTimeout = DEFAULT_READ_TIMEOUT;
          return;
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          if (sync.session) clearPlan();
          setPlacementLoadError("This defense plan is unavailable or you no longer have access.");
          return;
        }
        if (!res.ok) {
          if (initial) throw new Error("Failed to load placements");
          return;
        }
        const data: PlacementWithNode[] = await res.json();
        if (signal.aborted) return;
        readTimeout = DEFAULT_READ_TIMEOUT;
        if (!sync.session) {
          sync.session = { planId };
          setPlacementLoadError(null);
        }
        if (protectedKeys.size === 0) {
          sync.etag = res.headers.get('etag');
          setSnapshot({ session: sync.session, rows: data });
        } else {
          // A new local placement may not have a server row yet.
          const untouched = data.filter(row => !protectedKeys.has(placementKey(row)));
          setSnapshot(prev => prev && {
            session: prev.session,
            rows: [...untouched, ...prev.rows.filter(row => protectedKeys.has(placementKey(row)))],
          });
        }
      } catch (err) {
        if (signal.aborted || (!initial && isTransientPollingError(err))) return;
        reportClientError(initial ? "defense_planning_fetch_placements" : "defense_planning_poll", err, { plan_id: planId });
        if (!sync.session) setPlacementLoadError("Could not load defense placements.");
      } finally {
        clearTimeout(timeout);
        if (inFlight === controller) {
          inFlight = undefined;
          sync.protectedKeys = undefined;
          if (initial && !signal.aborted) setLoadingPlacements(false);
        }
      }
    }

    void load(true);
    const interval = setInterval(() => {
      if (!document.hidden && (!inFlight || inFlight.signal.aborted)) void load(false);
    }, 5000);
    return () => {
      clearInterval(interval);
      inFlight?.abort();
      placementSync.current = null;
    };
  }, [planId]);

  // Handlers
  const handleNodeClick = useCallback((nodeId: number) => {
    setSelectedNodeId(nodeId);
    setRightPanelState('editor');
  }, []);

  const handleNavigateNode = useCallback((direction: 'up' | 'down' | 'left' | 'right') => {
    if (!selectedNodeId) return;

    const currentNodesData = mapType === WarMapType.BIG_THING ? warNodesDataBig : warNodesData;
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
        score = Math.abs(dy) + Math.abs(dx) * 2; 
      } else {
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
  }, [selectedNodeId, handleNodeClick, mapType]);

  const handleEditorClose = useCallback(() => {
    setRightPanelState('closed');
    setSelectedNodeId(null);
  }, []);

  const toggleTools = useCallback(() => {
    setRightPanelState((prev: RightPanelState) => prev === 'tools' ? 'closed' : 'tools');
  }, []);

  const handleSavePlacement = useCallback(async (
    updatedPlacement: Partial<WarDefensePlacement>, swapWith?: Partial<WarDefensePlacement>,
  ) => {
    const sync = placementSync.current;
    if (!activePlan || !sync || sync.session !== activePlan.session) return false;
    function prepare(change: Partial<WarDefensePlacement>) {
      if (change.planId != null && change.planId !== planId) return;
      if (change.battlegroup != null && change.battlegroup !== currentBattlegroup) return;
      const target = change.id ? filteredPlacements.find(p => p.id === change.id) : null;
      const nodeId = change.nodeId ?? target?.nodeId;
      if (nodeId == null || (change.id && target?.nodeId !== nodeId)) return;
      const save = { key: placementKey({ battlegroup: currentBattlegroup, nodeId }) };
      const payload = {
        ...change, id: change.id?.startsWith('temp-') ? undefined : change.id,
        nodeId, battlegroup: currentBattlegroup, planId,
      };
      return { save, payload };
    }
    const first = prepare(updatedPlacement);
    const second = swapWith && prepare(swapWith);
    if (!first || (swapWith && !second)) return false;
    const edits = second ? [first, second] : [first];
    sync.etag = null;
    for (const { save } of edits) {
      sync.pending.add(save);
      sync.protectedKeys?.add(save.key);
    }
    // Publish both halves of a swap together, just like the server transaction.
    setSnapshot(previous => {
      if (previous?.session !== activePlan.session) return previous;
      const rows = [...previous.rows];
      for (const { save, payload } of edits) {
        const index = rows.findIndex(p => placementKey(p) === save.key);
        const current = rows[index];
        const node = current?.node ?? Array.from(nodesMap.values()).find(n => n.id === payload.nodeId);
        if (!node) return previous;
        const defender = champions.find(c => c.id === payload.defenderId);
        const player = players.find(p => p.id === payload.playerId);
        const next: PlacementWithNode = {
          ...current,
          id: current?.id ?? payload.id ?? `temp-${save.key}`,
          planId,
          battlegroup: currentBattlegroup,
          nodeId: payload.nodeId,
          node,
          type: "defense",
          starLevel: payload.starLevel === undefined ? current?.starLevel ?? null : payload.starLevel,
          defenderId: payload.defenderId === undefined ? current?.defenderId ?? null : payload.defenderId,
          playerId: payload.playerId === undefined ? current?.playerId ?? null : payload.playerId,
          defender: payload.defenderId === undefined ? current?.defender ?? null : defender ? {
            id: defender.id, name: defender.name, images: defender.images, class: defender.class, tags: defender.tags,
          } : null,
          player: payload.playerId === undefined ? current?.player ?? null : player ? {
            id: player.id, ingameName: player.ingameName, avatar: player.avatar,
          } : null,
        };
        if (index === -1) rows.push(next);
        else rows[index] = next;
      }
      return { ...previous, rows };
    });
    let failed = false;
    try {
      if (second) await updatePlacement(first.payload, second.payload);
      else await updatePlacement(first.payload);
      return placementSync.current?.session === activePlan.session;
    } catch (error: unknown) {
      if (placementSync.current?.session !== activePlan.session) return false;
      failed = true;
      reportClientError("defense_planning_save_placement", error, {
        plan_id: planId,
        placement_id: updatedPlacement.id,
        node_id: updatedPlacement.nodeId,
      });
      const msg = error instanceof Error ? error.message : String(error);
      setError("Failed to save changes: " + msg);
      return false;
    } finally {
      for (const { save } of edits) sync.pending.delete(save);
      if (failed) sync.refresh();
    }
  }, [updatePlacement, champions, players, activePlan, filteredPlacements, currentBattlegroup, planId, nodesMap]);

  const moveDefender = useCallback(async (placementId: string, targetNodeNumber: number) => {
    const source = filteredPlacements.find(p => p.id === placementId);
    const targetNode = nodesMap.get(targetNodeNumber);
    if (!source || !targetNode || source.nodeId === targetNode.id) return null;
    const target = filteredPlacements.find(p => p.nodeId === targetNode.id);

    const swapped = await handleSavePlacement({
      id: target?.id, nodeId: targetNode.id,
      defenderId: source.defenderId, playerId: source.playerId, starLevel: source.starLevel,
    }, {
      id: source.id, nodeId: source.nodeId,
      defenderId: target?.defenderId ?? null, playerId: target?.playerId ?? null, starLevel: target?.starLevel ?? null,
    });
    return swapped ? source.node.nodeNumber : null;
  }, [filteredPlacements, nodesMap, handleSavePlacement]);

  const selectedDbNodeId = selectedNodeId ? nodesMap.get(selectedNodeId)?.id : undefined;

  return {
    rightPanelState,
    setRightPanelState,
    activeTab,
    setActiveTab,
    isFullscreen,
    setIsFullscreen,
    selectedNodeId,
    selectedDbNodeId,
    selectedPlacement,
    selectedPlayerId,
    setSelectedPlayerId,
    currentPlacements: filteredPlacements, // Return filtered placements for Map
    allPlacements: mapPlacements, // Expose this map's placements for roster stats and warnings
    currentBattlegroup,
    loadingPlacements,
    placementsReady: activePlan !== null,
    placementLoadError,
    error: placementLoadError ?? error,
    
    handleNodeClick,
    handleNavigateNode,
    handleEditorClose,
    toggleTools,
    handleSavePlacement,
    moveDefender,
    nodesMap, // Expose nodesMap for robustness
  };
}

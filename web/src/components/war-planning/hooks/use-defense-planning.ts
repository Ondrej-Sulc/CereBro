import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { WarDefensePlacement, WarNode, WarNodeAllocation, NodeModifier, WarMapType } from "@prisma/client";
import { Champion } from "@/types/champion";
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
  champions: (Champion & { tags?: { name: string }[] })[];
  players: PlayerWithRoster[];
  updatePlacement: (updatedPlacement: Partial<WarDefensePlacement>) => Promise<void>;
  userBattlegroup?: number | null;
  mapType: WarMapType;
}

function placementKey({ battlegroup, nodeId }: Pick<WarDefensePlacement, 'battlegroup' | 'nodeId'>) {
  return `${battlegroup}:${nodeId}`;
}

const DEFAULT_READ_TIMEOUT = 15_000;
const MAX_READ_TIMEOUT = 60_000;

interface PlacementSync {
  planId: string;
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
  const [currentPlacements, setCurrentPlacements] = useState<PlacementWithNode[]>([]);
  const [nodesMap, setNodesMap] = useState<Map<number, WarNodeWithAllocations>>(new Map());
  const placementSync = useRef<PlacementSync | null>(null);
  const mapNodeNumbers = useMemo(() => new Set(getWarMapNodeNumbers(mapType)), [mapType]);
  const mapPlacements = useMemo(() => filterWarMapPlacements(currentPlacements, mapType), [currentPlacements, mapType]);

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
    let hasLoaded = false;
    const sync: PlacementSync = {
      planId, etag: null, pending: new Set(),
      refresh: () => {
        inFlight?.abort();
        void load(true);
      },
    };
    placementSync.current = sync;
    setCurrentPlacements([]);
    setPlacementLoadError(null);
    setError(null);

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
        if (!hasLoaded) setPlacementLoadError("Loading defense placements timed out.");
        if (initial) setLoadingPlacements(false);
      }, readTimeout);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });

      try {
        const res = await fetch(`/api/war-planning/placements?planId=${planId}`, {
          signal, cache: 'no-store',
          headers: sync.etag ? { 'If-None-Match': sync.etag } : undefined,
        });
        if (signal.aborted) return;
        if (res.status === 304 && hasLoaded) {
          readTimeout = DEFAULT_READ_TIMEOUT;
          return;
        }
        if (!res.ok) {
          if (initial) throw new Error("Failed to load placements");
          return;
        }
        const data: PlacementWithNode[] = await res.json();
        if (signal.aborted) return;
        readTimeout = DEFAULT_READ_TIMEOUT;
        if (!hasLoaded) {
          hasLoaded = true;
          setPlacementLoadError(null);
        }
        if (protectedKeys.size === 0) {
          sync.etag = res.headers.get('etag');
          setCurrentPlacements(data);
        } else {
          // A new local placement may not have a server row yet.
          const untouched = data.filter(row => !protectedKeys.has(placementKey(row)));
          setCurrentPlacements(prev => [...untouched, ...prev.filter(row => protectedKeys.has(placementKey(row)))]);
        }
      } catch (err) {
        if (signal.aborted || (!initial && isTransientPollingError(err))) return;
        reportClientError(initial ? "defense_planning_fetch_placements" : "defense_planning_poll", err, { plan_id: planId });
        if (!hasLoaded) setPlacementLoadError("Could not load defense placements.");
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

    const handleSavePlacement = useCallback(async (updatedPlacement: Partial<WarDefensePlacement>) => {
      const sync = placementSync.current;
      if (!sync || sync.planId !== planId) return;
      const nodeId = updatedPlacement.nodeId ?? currentPlacements.find(p => p.id === updatedPlacement.id)?.nodeId;
      if (nodeId == null) return;
      const save = { key: placementKey({ battlegroup: currentBattlegroup, nodeId }) };
      sync.pending.add(save);
      sync.protectedKeys?.add(save.key);
      sync.etag = null;

      // Until the next full read, edit a creation via the action's compound-key upsert.
      const payload = {
          ...updatedPlacement,
          id: updatedPlacement.id?.startsWith('temp-') ? undefined : updatedPlacement.id,
          nodeId,
          battlegroup: currentBattlegroup,
          planId
      };
  
      // Optimistic Update
      setCurrentPlacements((prev: PlacementWithNode[]) => {
        const existingIndex = prev.findIndex(p => placementKey(p) === save.key);
  
        const newDefender = updatedPlacement.defenderId ? champions.find(c => c.id === updatedPlacement.defenderId) : null;
        // If setting to null explicit, use null. If undefined, keep existing (for updates), but for new it's null.
        // Logic: if updatedPlacement.defenderId is undefined, it means "no change". But if it is null, it means "remove".
        
        const newPlayer = updatedPlacement.playerId ? players.find(player => player.id === updatedPlacement.playerId) : null;
  
        if (existingIndex !== -1) {
            // Update Existing
            const p = prev[existingIndex];
            const updatedDefender = updatedPlacement.defenderId === undefined ? p.defender : (newDefender ? { 
                id: newDefender.id, 
                name: newDefender.name, 
                images: newDefender.images, 
                class: newDefender.class, 
                tags: newDefender.tags 
            } : null);
            
            const updatedPlayer = updatedPlacement.playerId === undefined ? p.player : (newPlayer ? { id: newPlayer.id, ingameName: newPlayer.ingameName, avatar: newPlayer.avatar } : null);
  
            const newArr = [...prev];
            newArr[existingIndex] = {
                ...p,
                ...updatedPlacement,
                id: p.id,
                defender: updatedDefender,
                player: updatedPlayer
            } as PlacementWithNode;
            return newArr;
        } else {
            // Create New
            if (!updatedPlacement.nodeId) return prev; // Should not happen for creation
  
            const nodeEntry = Array.from(nodesMap.values()).find(n => n.id === updatedPlacement.nodeId);
            if (!nodeEntry) return prev; // Node not found in config
  
                      const newPlacement: PlacementWithNode = {
                          id: updatedPlacement.id || `temp-${save.key}`,
                          planId,
                          battlegroup: currentBattlegroup,
                          nodeId: updatedPlacement.nodeId,
                          node: { ...nodeEntry }, // Assuming WarNodeWithAllocations matches WarNode shape required
                          defenderId: updatedPlacement.defenderId || null,
                          playerId: updatedPlacement.playerId || null,
                          starLevel: updatedPlacement.starLevel || null,
                          defender: newDefender ? { 
                            id: newDefender.id, 
                            name: newDefender.name, 
                            images: newDefender.images, 
                            class: newDefender.class, 
                            tags: newDefender.tags 
                          } : null,
                          player: newPlayer ? { id: newPlayer.id, ingameName: newPlayer.ingameName, avatar: newPlayer.avatar } : null,
                          createdAt: new Date(),
                          updatedAt: new Date(),
                          type: "defense", // Add the missing discriminator property
                      } as PlacementWithNode;  
            return [...prev, newPlacement];
        }
      });
  
      let failed = false;
      try {
        await updatePlacement(payload);
      } catch (error: unknown) {
        if (placementSync.current !== sync) return;
        failed = true;
        reportClientError("defense_planning_save_placement", error, {
          plan_id: planId,
          placement_id: updatedPlacement.id,
          node_id: updatedPlacement.nodeId,
        });
        const msg = error instanceof Error ? error.message : String(error);
        setError("Failed to save changes: " + msg);
      } finally {
        sync.pending.delete(save);
        if (failed) sync.refresh();
      }
    }, [updatePlacement, champions, players, currentPlacements, currentBattlegroup, planId, nodesMap]);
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
    placementLoadError,
    error: placementLoadError ?? error,
    
    handleNodeClick,
    handleNavigateNode,
    handleEditorClose,
    toggleTools,
    handleSavePlacement,
    nodesMap, // Expose nodesMap for robustness
  };
}

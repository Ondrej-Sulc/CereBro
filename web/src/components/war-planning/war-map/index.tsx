'use client';

import React, { useEffect, useState, useMemo, useRef, memo, useContext } from 'react';
import { Stage, Layer } from 'react-konva';
import { Maximize2, Minimize2, History, Users, Minus, Plus, Scan } from 'lucide-react';
import { NodeJump } from './node-jump';
import styles from './war-map.module.css';
import { cn } from '@/lib/utils';
import { getMapHistoricalCounters, type MapHistoricalCounter } from '@/app/planning/history-actions';
import { WarTactic, War, WarMapType } from '@prisma/client';
import { warNodesData, warNodesDataBig } from "@cerebro/core/data/war-planning/nodes-data";
import { WarPlacement } from "@cerebro/core/data/war-planning/types";
import { WarMapBackground } from './map-background';
import { CanvasNode } from './canvas-node';
import { useMapViewport } from './use-map-viewport';
import { KonvaEventObject } from 'konva/lib/Node';
import { PlayerColorContext } from '../player-color-context';
import { useCanvasSize } from '../hooks/use-canvas-size';
import { MapErrorBoundary } from './map-error-boundary';

export type MapActions = { jump: React.ReactNode; view: React.ReactNode };

interface WarMapProps {
  renderToolbar?: (actions: MapActions) => React.ReactNode;
  warId?: string;
  battlegroup?: number;
  onNodeClick: (nodeId: number, fight?: WarPlacement) => void;
  selectedNodeId?: number | null;
  mapType: WarMapType;
  currentWar?: War;
  historyContext?: {
    warTier?: number | null;
    allianceId?: string | null;
    mapType?: WarMapType | null;
  };
  historyFilters: {
    onlyCurrentTier: boolean;
    onlyAlliance: boolean;
    minSeason: number | undefined;
  };
  fights: WarPlacement[];
  loadingFights: boolean;
  activeTactic?: WarTactic | null;
  activeTag?: { name: string } | null; // Added activeTag
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  highlightedPlayerId: string | null;
  onTogglePlayerPanel?: () => void;
  isPlayerPanelOpen?: boolean;
  accentColor?: string;
}

const WarMap = memo(function WarMap({
  onNodeClick,
  renderToolbar,
  selectedNodeId,
  mapType,
  currentWar,
  historyContext,
  historyFilters,
  fights,
  loadingFights,
  activeTactic,
  activeTag,
  isFullscreen,
  onToggleFullscreen,
  highlightedPlayerId,
  onTogglePlayerPanel,
  isPlayerPanelOpen,
  warId,
  battlegroup,
  accentColor
}: WarMapProps) {
  const playerColorContextValue = useContext(PlayerColorContext);
  const [internalFullscreen, setInternalFullscreen] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [historyData, setHistoryData] = useState<Map<number, {
    battlegroup?: number; defender: number; counters: MapHistoricalCounter[];
  }>>(new Map());
  const historyWarTier = historyContext?.warTier ?? currentWar?.warTier;
  const historyAllianceId = historyContext?.allianceId ?? currentWar?.allianceId;
  const historyMapType = historyContext?.mapType ?? currentWar?.mapType;
  const hasHistoryContext = Boolean(warId || historyContext);
  const { onlyCurrentTier, onlyAlliance, minSeason } = historyFilters;
  const planId = fights[0]?.type === 'defense' ? fights[0].planId : undefined;

  // Compare the ordered action inputs by value across optimistic edits and polls.
  // Loading can retain the previous BG's fights; wait for the refreshed snapshot.
  const historyEnabled = hasHistoryContext && showHistory && !loadingFights;
  const defenders = useMemo(() => {
    if (!historyEnabled) return null;
    const requests = fights.flatMap(({ node, defenderId }) =>
      defenderId ? [{ nodeNumber: node.nodeNumber, defenderId }] : []);
    return requests.length ? JSON.stringify(requests) : null;
  }, [historyEnabled, fights]);

  // Finished fights themselves contribute to historical stats, including attacker and death edits.
  const finishedFights = currentWar?.status === 'FINISHED' ? fights : undefined;
  const historyQuery = useMemo(() => {
    if (!defenders) return null;
    const requests: { nodeNumber: number; defenderId: number }[] = JSON.parse(defenders);
    return {
      requests, warId, planId, battlegroup, mapType, finishedFights,
      historyWarTier, historyAllianceId, historyMapType, onlyCurrentTier, onlyAlliance, minSeason,
    };
  }, [defenders, warId, planId, battlegroup, mapType, finishedFights,
    historyWarTier, historyAllianceId, historyMapType, onlyCurrentTier, onlyAlliance, minSeason]);
  // Match this specific request lifetime, including when returning to the same map.
  const [resolvedQuery, setResolvedQuery] = useState<typeof historyQuery>(null);

  const isFull = isFullscreen !== undefined ? isFullscreen : internalFullscreen;
  const containerRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const stageSize = useCanvasSize(surfaceRef, isFull, containerRef);

  // Refs for touch events (pinch-to-zoom) - Absolute Start Approach
  const gestureStartScale = useRef<number | null>(null);
  const gestureStartDist = useRef<number | null>(null);
  const gestureStartPos = useRef<{ x: number; y: number } | null>(null);
  const gestureStartCenter = useRef<{ x: number; y: number } | null>(null);
  const isZooming = useRef(false);

  // Determine Map Data based on War Type
  const isBigThing = mapType === WarMapType.BIG_THING;
  const currentNodesData = isBigThing ? warNodesDataBig : warNodesData;
  const { stageRef, minScale, constrainPosition, beginManual, zoom, fit, focus } =
    useMapViewport(currentNodesData, stageSize, selectedNodeId);

  const handleToggleFullscreen = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else {
      setInternalFullscreen(!internalFullscreen);
    }
  };

  useEffect(() => {
    if (!historyQuery) return;
    const { requests, battlegroup, historyWarTier, historyAllianceId, historyMapType,
      onlyCurrentTier, onlyAlliance, minSeason } = historyQuery;
    let active = true;
    async function fetchAllHistory() {
      try {
        const tier = onlyCurrentTier && historyWarTier ? historyWarTier : undefined;
        const options = {
          minTier: tier,
          maxTier: tier,
          allianceId: onlyAlliance && historyAllianceId ? historyAllianceId : undefined,
          minSeason,
          mapType: historyMapType ?? undefined,
        };

        const batchResults = await getMapHistoricalCounters(requests, options);
        if (!active) return;
        setHistoryData(new Map(requests.map(({ nodeNumber, defenderId }) => [
          nodeNumber, { battlegroup, defender: defenderId, counters: batchResults[nodeNumber] ?? [] }
        ])));
        setResolvedQuery(historyQuery);
      } catch (err) {
        if (active) console.error("Failed to fetch history batch:", err);
      }
    }

    void fetchAllHistory();
    return () => { active = false; };
  }, [historyQuery]);

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const pointer = e.target.getStage()?.getPointerPosition();
    if (pointer) zoom(e.evt.deltaY < 0 ? 1.1 : 1 / 1.1, pointer);
  };

  // Touch handlers for pinch-to-zoom and pan
  const getDistance = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
  };

  const getCenter = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    return {
      x: (p1.x + p2.x) / 2,
      y: (p1.y + p2.y) / 2,
    };
  };

  const handleMultiTouchStart = (e: KonvaEventObject<TouchEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;

    const touches = e.evt.touches;
    if (touches.length === 2) {
      beginManual();
      isZooming.current = true;
      stage.draggable(false); // Disable default drag to avoid conflict

      const p1 = { x: touches[0].clientX, y: touches[0].clientY };
      const p2 = { x: touches[1].clientX, y: touches[1].clientY };

      const dist = getDistance(p1, p2);
      const center = getCenter(p1, p2);
      const clientRect = stage.container().getBoundingClientRect();

      // Initialize Start Values
      gestureStartDist.current = dist;
      gestureStartScale.current = stage.scaleX();
      gestureStartPos.current = stage.position();
      gestureStartCenter.current = {
          x: center.x - clientRect.left,
          y: center.y - clientRect.top
      };
    }
  };

  const handleMultiTouchMove = (e: KonvaEventObject<TouchEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;

    const touches = e.evt.touches;

    // Only process if strictly 2 touches (pinch/zoom)
    if (touches.length === 2) {
      e.evt.preventDefault(); // Prevent page scroll

      if (!isZooming.current) {
         beginManual();
         isZooming.current = true;
         stage.draggable(false);
      }

      // Safety: If for some reason start refs are null (e.g. initial touch wasn't caught as 2), init them now
      if (!gestureStartDist.current || !gestureStartScale.current || !gestureStartPos.current || !gestureStartCenter.current) {
          const p1 = { x: touches[0].clientX, y: touches[0].clientY };
          const p2 = { x: touches[1].clientX, y: touches[1].clientY };
          const dist = getDistance(p1, p2);
          const center = getCenter(p1, p2);
          const clientRect = stage.container().getBoundingClientRect();

          gestureStartDist.current = dist;
          gestureStartScale.current = stage.scaleX();
          gestureStartPos.current = stage.position();
          gestureStartCenter.current = {
              x: center.x - clientRect.left,
              y: center.y - clientRect.top
          };
          return; // Skip this frame to establish baseline
      }

      const p1 = { x: touches[0].clientX, y: touches[0].clientY };
      const p2 = { x: touches[1].clientX, y: touches[1].clientY };

      const currentDist = getDistance(p1, p2);
      const currentCenterClient = getCenter(p1, p2);
      const clientRect = stage.container().getBoundingClientRect();
      const currentCenterRel = {
          x: currentCenterClient.x - clientRect.left,
          y: currentCenterClient.y - clientRect.top
      };

      // 1. Calculate New Scale
      const scaleMultiplier = currentDist / gestureStartDist.current;
      let newScale = gestureStartScale.current * scaleMultiplier;

      // Clamp Scale
      if (newScale > 4) newScale = 4;
      if (newScale < minScale) newScale = minScale;

      stage.scale({ x: newScale, y: newScale });

      // 2. Calculate New Position (Absolute calculation from START state)
      const pStart = {
          x: (gestureStartCenter.current.x - gestureStartPos.current.x) / gestureStartScale.current,
          y: (gestureStartCenter.current.y - gestureStartPos.current.y) / gestureStartScale.current
      };

      const newPosRaw = {
          x: currentCenterRel.x - (pStart.x * newScale),
          y: currentCenterRel.y - (pStart.y * newScale)
      };

      // 3. Constrain
      const newPos = constrainPosition(newPosRaw, newScale);
      stage.position(newPos);
      stage.batchDraw();
    }
  };

  const handleMultiTouchEnd = (e: KonvaEventObject<TouchEvent>) => {
    const stage = e.target.getStage();
    // If fewer than 2 fingers, zoom gesture ends.
    if (e.evt.touches.length < 2) {
        if (isZooming.current) {
            isZooming.current = false;
            if (stage) stage.draggable(true); // Re-enable drag for single finger
        }
        gestureStartDist.current = null;
        gestureStartScale.current = null;
        gestureStartPos.current = null;
        gestureStartCenter.current = null;
    }
  };

  const fightsByNode = useMemo(() => {
    const map = new Map<number, WarPlacement>();
    fights.forEach(fight => {
      map.set(fight.node.nodeNumber, fight);
    });
    return map;
  }, [fights]);

  const jump = (
    <NodeJump mapType={mapType} fightsByNode={fightsByNode} selected={selectedNodeId} onJump={number => {
      if (number === selectedNodeId) {
        const target = currentNodesData.find(n => n.id === number);
        if (target) focus(target, true);
      }
      onNodeClick(number, fightsByNode.get(number));
    }}/>
  );
  const view = (
    <>
      {hasHistoryContext && (
        <button type="button" aria-pressed={showHistory} onClick={() => setShowHistory(h => !h)}
          aria-label="Historical counters" title="Historical counters"><History size={17}/><span>History</span></button>
      )}
      <button type="button" onClick={handleToggleFullscreen} title={isFull ? "Exit fullscreen" : "Fullscreen"}
        aria-label={isFull ? "Exit fullscreen" : "Fullscreen"}>
        {isFull ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}
      </button>
    </>
  );

  return (
    <div className={cn("flex h-full w-full flex-col", !onToggleFullscreen && isFull && "fixed inset-0 z-50 h-dvh")}>
      {renderToolbar?.({ jump, view })}
      <div ref={containerRef} className={cn(styles.map, "relative min-h-0 flex-1")}>
        {!renderToolbar && (
          <div className={styles.top}>
            <div className={styles.cluster}>
              {onTogglePlayerPanel && (
                <button type="button" title="Toggle roster" aria-label="Toggle roster" aria-pressed={isPlayerPanelOpen}
                  onClick={onTogglePlayerPanel}><Users size={17}/></button>
              )}
              {jump}
            </div>
            <div className={styles.cluster}>{view}</div>
          </div>
        )}
        <div className={cn(styles.cluster, styles.zoom)} role="group" aria-label="Map zoom">
          <button type="button" onClick={() => zoom(0.8)} title="Zoom out" aria-label="Zoom out"><Minus size={17}/></button>
          <button type="button" onClick={fit} title="Fit map" aria-label="Fit map"><Scan size={17}/></button>
          <button type="button" onClick={() => zoom(1.25)} title="Zoom in" aria-label="Zoom in"><Plus size={17}/></button>
        </div>

        <div ref={surfaceRef} className={styles.surface}>
          <Stage
            width={stageSize.width}
            height={stageSize.height}
            draggable
            dragBoundFunc={(pos) => constrainPosition(pos, stageRef.current?.scaleX() ?? 1)}
            onWheel={handleWheel}
            onTouchStart={handleMultiTouchStart}
            onTouchMove={handleMultiTouchMove}
            onTouchEnd={handleMultiTouchEnd}
            onTouchCancel={handleMultiTouchEnd}
            ref={stageRef}
            style={{ cursor: 'grab', touchAction: 'none' }}
            onDragStart={() => {
              beginManual();
              if (stageRef.current) stageRef.current.container().style.cursor = 'grabbing';
            }}
            onDragEnd={() => {
              if (stageRef.current) stageRef.current.container().style.cursor = 'grab';
            }}
          >
            <PlayerColorContext.Provider value={playerColorContextValue}>
              {/* Background Layer */}
              <Layer listening={false}>
                <WarMapBackground isBigThing={isBigThing} accentColor={accentColor} />
              </Layer>

              {/* Interactive Nodes Layer */}
              <Layer>
                {currentNodesData.map(node => {
                  const numericId = typeof node.id === 'number' ? node.id : parseInt(node.id as string);
                  const fight = fightsByNode.get(numericId);
                  const cached = historyQuery && historyQuery === resolvedQuery && historyData.get(numericId);
                  const history = showHistory && cached && cached.battlegroup === battlegroup &&
                    cached.defender === fight?.defenderId ? cached.counters : null;
                  const isSelected = selectedNodeId === numericId;

                  return (
                    <CanvasNode
                      key={node.id}
                      node={node}
                      fight={fight}
                      isSelected={isSelected}
                      onNodeClick={onNodeClick}
                      showHistory={showHistory}
                      history={history}
                      activeTactic={activeTactic}
                      activeTag={activeTag}
                      highlightedPlayerId={highlightedPlayerId}
                      accentColor={accentColor}
                    />
                  );
                })}
              </Layer>
            </PlayerColorContext.Provider>
          </Stage>
        </div>
      </div>
    </div>
  );
});

export default function RecoverableWarMap(props: WarMapProps) {
  return (
    <MapErrorBoundary mapType={props.mapType} warId={props.warId} battlegroup={props.battlegroup}>
      <WarMap {...props} />
    </MapErrorBoundary>
  );
}


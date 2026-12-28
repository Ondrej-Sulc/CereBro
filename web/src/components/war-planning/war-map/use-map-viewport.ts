import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type Konva from "konva";
import type { WarNodePosition } from "@cerebro/core/data/war-planning/nodes-data";

type Point = { x: number; y: number };
type Size = { width: number; height: number; fitHeight?: number };
type MapView = "initial" | "overview" | "manual";

function center(stage: Konva.Stage, point: Point, scale: number) {
  stage.scale({ x: scale, y: scale });
  stage.position({
    x: stage.width() / 2 - point.x * scale,
    y: stage.height() / 2 - point.y * scale,
  });
}

function boundsFor(nodes: WarNodePosition[]) {
  const x = nodes.map(n => n.x);
  const y = nodes.map(n => n.y);
  const left = Math.min(...x), right = Math.max(...x);
  const top = Math.min(...y), bottom = Math.max(...y);
  return { left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
}

export function useMapViewport(nodes: WarNodePosition[], size: Size, selected?: number | null) {
  const stageRef = useRef<Konva.Stage>(null);
  const previous = useRef<{ nodes: WarNodePosition[]; size: Size; selected?: number | null } | null>(null);
  const view = useRef<MapView>("initial");
  const frame = useRef<number | null>(null);
  const bounds = useMemo(() => boundsFor(nodes), [nodes]);
  // Use playable content, including room for portraits, node numbers and prefights.
  const fitScale = Math.max(0.1, Math.min(
    (size.width - 32) / (bounds.right - bounds.left + 132),
    ((size.fitHeight ?? size.height) - 32) / (bounds.bottom - bounds.top + 132),
    1.2
  ));
  const minScale = Math.min(fitScale, 0.5);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  useLayoutEffect(() => stop, [stop]);

  const beginManual = useCallback(() => {
    stop();
    view.current = "manual";
  }, [stop]);

  const focus = useCallback((target: Point, animate: boolean) => {
    const stage = stageRef.current;
    if (!stage) return;
    beginManual();
    const scale = stage.scaleX();
    const nextScale = Math.max(0.65, scale);
    if (!animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      center(stage, target, nextScale);
      return;
    }
    const x = (stage.width() / 2 - stage.x()) / scale;
    const y = (stage.height() / 2 - stage.y()) / scale;
    const start = performance.now();
    // Interpolate a map point, not a pixel offset. A panel may resize mid-pan.
    const move = (time: number) => {
      const t = 1 - Math.pow(1 - Math.min(1, Math.max(0, time - start) / 240), 3);
      center(stage, { x: x + (target.x - x) * t, y: y + (target.y - y) * t }, scale + (nextScale - scale) * t);
      frame.current = t < 1 ? requestAnimationFrame(move) : null;
    };
    frame.current = requestAnimationFrame(move);
  }, [beginManual]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const last = previous.current;
    previous.current = { nodes, size, selected };
    const initial = last?.nodes !== nodes;
    if (initial) {
      stop();
      view.current = "initial";
    }
    if (!initial && size.width === last.size.width && size.height === last.size.height &&
      size.fitHeight === last.size.fitHeight && selected === last.selected) return;
    if (view.current !== "manual") {
      center(stage, bounds, view.current === "overview" ? fitScale : Math.max(0.56, fitScale));
    } else if (last) {
      // Preserve the center in world coordinates through every frame of a sidebar resize.
      stage.position({
        x: stage.x() + (size.width - last.size.width) / 2,
        y: stage.y() + (size.height - last.size.height) / 2,
      });
    }
    if (selected == null) {
      stop();
    } else if (initial || last.selected !== selected) {
      const target = nodes.find(n => n.id === selected);
      if (target) focus(target, !initial);
    }
  }, [bounds, fitScale, focus, nodes, selected, size, stop]);

  const fit = () => {
    stop();
    view.current = "overview";
    if (stageRef.current) center(stageRef.current, bounds, fitScale);
  };

  const constrainPosition = (pos: Point, scale: number) => ({
    x: Math.max(size.width / 2 - bounds.right * scale, Math.min(size.width / 2 - bounds.left * scale, pos.x)),
    y: Math.max(size.height / 2 - bounds.bottom * scale, Math.min(size.height / 2 - bounds.top * scale, pos.y)),
  });

  const zoom = (factor: number, anchor: Point = { x: size.width / 2, y: size.height / 2 }) => {
    const stage = stageRef.current;
    if (!stage) return;
    beginManual();
    const scale = Math.max(minScale, Math.min(4, stage.scaleX() * factor));
    const ratio = scale / stage.scaleX();
    const position = constrainPosition({
      x: anchor.x - (anchor.x - stage.x()) * ratio,
      y: anchor.y - (anchor.y - stage.y()) * ratio,
    }, scale);
    stage.scale({ x: scale, y: scale });
    stage.position(position);
  };

  return { stageRef, minScale, constrainPosition, beginManual, zoom, fit, focus };
}

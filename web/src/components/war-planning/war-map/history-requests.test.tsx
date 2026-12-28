// @vitest-environment jsdom
import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WarMapType, type War } from '@prisma/client';
import type { WarPlacement } from '@cerebro/core/data/war-planning/types';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WarTabs } from '../details/war-tabs';

const fetchHistory = vi.hoisted(() => vi.fn());
vi.mock('@/app/planning/history-actions', () => ({
  getBatchHistoricalCounters: fetchHistory,
  getMapHistoricalCounters: fetchHistory,
}));
vi.mock('@/lib/observability/client', () => ({ captureClientException: vi.fn() }));
vi.mock('../hooks/use-canvas-size', () => ({ useCanvasSize: () => ({ width: 600, height: 600 }) }));
vi.mock('./use-map-viewport', () => ({ useMapViewport: () => ({}) }));
vi.mock('./map-background', () => ({ WarMapBackground: () => null }));
vi.mock('./node-jump', () => ({ NodeJump: () => null }));
vi.mock('react-konva', () => ({
  Stage: ({ children }: { children: ReactNode }) => children,
  Layer: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./canvas-node', () => ({
  CanvasNode: ({ node, history }: { node: { id: number }; history: { attackerId: number }[] | null }) =>
    node.id === 1 ? <output>{history?.[0]?.attackerId}</output> : null,
}));

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  fetchHistory.mockReset().mockResolvedValue({});
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fight(nodeNumber: number, defenderId: number | null, edit = 0) {
  return {
    type: 'attack', warId: 'war', node: { nodeNumber }, defenderId,
    notes: 'note ' + edit, playerId: 'player-' + edit, attackerId: edit + 1,
  } as WarPlacement;
}

const filters = { onlyCurrentTier: true, onlyAlliance: true, minSeason: 60 };
async function render(overrides: Partial<ComponentProps<typeof WarTabs>> = {}) {
  await act(async () => root.render(<WarTabs
    activeTab="bg1" isFullscreen={false} loadingFights={false} warId="war"
    mapType={WarMapType.STANDARD} selectedNodeId={null} activeTactic={null}
    highlightedPlayerId={null} onNodeClick={vi.fn()} onToggleFullscreen={vi.fn()}
    currentFights={[fight(1, 101), fight(2, 102)]} historyFilters={{ ...filters }}
    {...overrides}
  />));
}

async function toggle() {
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Historical counters"]')!.click());
}

it('sends one batch across 40 unrelated edits with fresh filters and 50 defenders', async () => {
  const edit = (index: number) => render({
    currentFights: Array.from({ length: 50 }, (_, i) => fight(i + 1, i + 101, index)),
  });
  await edit(0);
  expect(fetchHistory).not.toHaveBeenCalled();
  await toggle();
  for (let i = 1; i <= 40; i++) await edit(i);
  expect(fetchHistory.mock.calls[0][0]).toHaveLength(50);
  expect(fetchHistory).toHaveBeenCalledTimes(1);
}, 15_000);

it('preserves order and refreshes when defenders change, disappear or return', async () => {
  await render();
  await toggle();
  await render({ currentFights: [fight(1, 101), fight(3, null), fight(2, 102)] });
  expect(fetchHistory).toHaveBeenCalledTimes(1);
  await render({ currentFights: [fight(2, 102), fight(1, 101)] });
  await render({ currentFights: [fight(2, 102), fight(1, 201)] });
  await render({ currentFights: [fight(2, null), fight(1, 201)] });
  await render({ currentFights: [fight(1, null)] });
  await render({ currentFights: [] });
  await render({ currentFights: [fight(1, 201)] });
  expect(fetchHistory.mock.calls.map(([requests]) => requests)).toEqual([
    [{ nodeNumber: 1, defenderId: 101 }, { nodeNumber: 2, defenderId: 102 }],
    [{ nodeNumber: 2, defenderId: 102 }, { nodeNumber: 1, defenderId: 101 }],
    [{ nodeNumber: 2, defenderId: 102 }, { nodeNumber: 1, defenderId: 201 }],
    [{ nodeNumber: 1, defenderId: 201 }],
    [{ nodeNumber: 1, defenderId: 201 }],
  ]);
});

it('scopes results to the war, BG, map, tier, alliance and filter values', async () => {
  const war = { warTier: 2, allianceId: 'a', mapType: WarMapType.STANDARD, status: 'PLANNING' } as War;
  let props = { war, warId: 'first', activeTab: 'bg1', historyFilters: { ...filters } };
  await render(props);
  await toggle();
  await render({ ...props, war: { ...war } });
  expect(fetchHistory).toHaveBeenCalledTimes(1);
  expect(fetchHistory.mock.calls[0][1]).toEqual({
    minTier: 2, maxTier: 2, allianceId: 'a', mapType: WarMapType.STANDARD, minSeason: 60,
  });
  props = { ...props, warId: 'second' };
  await render(props);
  props = { ...props, activeTab: 'bg2' };
  await render(props);
  expect(fetchHistory).toHaveBeenCalledTimes(3);
  props = { ...props, war: { ...props.war, warTier: 3 } };
  await render(props);
  props = { ...props, war: { ...props.war, allianceId: 'b' } };
  await render(props);
  props = { ...props, war: { ...props.war, mapType: WarMapType.BIG_THING } };
  await render(props);
  expect(fetchHistory.mock.calls[5][1]).toEqual({
    minTier: 3, maxTier: 3, allianceId: 'b', mapType: WarMapType.BIG_THING, minSeason: 60,
  });
  props = { ...props, historyFilters: { ...props.historyFilters, onlyAlliance: false } };
  await render(props);
  props = { ...props, historyFilters: { ...props.historyFilters, onlyCurrentTier: false } };
  await render(props);
  props = { ...props, historyFilters: { ...props.historyFilters, minSeason: 59 } };
  await render(props);
  expect(fetchHistory.mock.calls[8][1]).toEqual({
    minTier: undefined, maxTier: undefined, allianceId: undefined, mapType: WarMapType.BIG_THING, minSeason: 59,
  });
});

it('keeps defense plans distinct and skips maps without history context', async () => {
  const plan = (planId: string) => ({
    warId: undefined, historyContext: { warTier: 2, allianceId: 'a', mapType: WarMapType.STANDARD },
    currentFights: [{ type: 'defense', node: { nodeNumber: 1 }, planId, defenderId: 101 }] as WarPlacement[],
  });
  await render(plan('first'));
  await toggle();
  await render(plan('first'));
  await render(plan('second'));
  await render({ ...plan('second'), historyContext: undefined });
  expect(fetchHistory).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[aria-label="Historical counters"]')).toBeNull();
});

const displayed = () => document.querySelector('output')!.textContent;
const result = (attackerId: number) => ({ 1: [{ attackerId }] });

it('keeps a slow request through edits and discards late results even after returning to the same war', async () => {
  const pending: ((data: ReturnType<typeof result>) => void)[] = [];
  fetchHistory.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
  await render();
  await toggle();
  await render();
  expect(pending).toHaveLength(1);
  await act(async () => pending[0](result(11)));
  expect(displayed()).toBe('11');
  await render({ warId: 'other' });
  expect(displayed()).toBe('');
  await render();
  expect(displayed()).toBe('');
  await render({ warId: 'other' });
  await act(async () => pending[3](result(44)));
  await act(async () => pending[1](result(22)));
  await act(async () => pending[2](result(33)));
  expect(displayed()).toBe('44');
});

it('retries dropped or failed batches on toggle and reloads after a fight refresh', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchHistory.mockImplementationOnce(() => new Promise(() => {}))
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(result(33)).mockResolvedValueOnce(result(44));
  await render();
  await toggle();
  await toggle();
  await toggle();
  expect(error).toHaveBeenCalledTimes(1);
  expect(displayed()).toBe('');
  await toggle();
  await toggle();
  expect(displayed()).toBe('33');
  await render({ loadingFights: true });
  expect(displayed()).toBe('');
  expect(fetchHistory).toHaveBeenCalledTimes(3);
  await render();
  expect(displayed()).toBe('44');
});

it('refreshes for edits to a finished war that contributes to history', async () => {
  const war = { status: 'FINISHED' } as War;
  await render({ war });
  await toggle();
  await render({ war, currentFights: [fight(1, 101, 1), fight(2, 102)] });
  expect(fetchHistory).toHaveBeenCalledTimes(2);
});

import { act, createElement, useLayoutEffect } from 'react';
import { KonvaRenderer } from 'react-konva/lib/ReactKonvaCore';
import { WarMapType } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlacementWithNode } from '@cerebro/core/data/war-planning/types';
import { useDefensePlanning } from './use-defense-planning';

vi.mock('@/lib/observability/client', () => ({ reportClientError: vi.fn() }));

const nodes = Array.from({ length: 50 }, (_, i) => ({ id: 1001 + i, nodeNumber: i + 1, allocations: [], description: null }));
function placement(nodeNumber: number, battlegroup = 1): PlacementWithNode {
  return {
    id: `bg${battlegroup}-node${nodeNumber}`, nodeId: nodes[nodeNumber - 1].id, node: nodes[nodeNumber - 1],
    battlegroup, planId: 'big', defenderId: 7, playerId: 'player', starLevel: 7,
    defender: null, player: null, type: 'defense',
  };
}
let rows: PlacementWithNode[];
let current: ReturnType<typeof useDefensePlanning>;
let root: ReturnType<typeof KonvaRenderer.createContainer>;
let props: Parameters<typeof useDefensePlanning>[0];
function Probe() {
  const state = useDefensePlanning(props);
  useLayoutEffect(() => { current = state; });
  return null;
}
async function render() {
  await act(async () => { KonvaRenderer.updateContainer(createElement(Probe), root, null); });
}

function trackReads(nodeError = false) {
  const reads: RequestInit[] = [];
  const respond = vi.fn(async () => Response.json(rows, { headers: { ETag: '"first"' } }));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.includes('/nodes?')) return nodeError ? Response.error() : Response.json(nodes);
    reads.push(init);
    return respond();
  });
  return { reads, respond, validator: () => new Headers(reads.at(-1)?.headers).get('if-none-match') };
}

async function tick(ms = 5000) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', { hidden: false });
  rows = Array.from({ length: 10 }, (_, i) => placement(i + 1));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
    url.startsWith('/api/war-planning/nodes?') ? nodes : rows,
  ))));
  props = { planId: 'big', mapType: WarMapType.BIG_THING, champions: [], players: [], updatePlacement: vi.fn() };
  const onError = (error: unknown) => { throw error; };
  root = KonvaRenderer.createContainer({}, 1, null, false, null, '', onError, onError, onError, () => {}, null);
});
afterEach(async () => {
  await act(async () => { KonvaRenderer.updateContainer(null, root, null); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('defense placement polling', () => {
  it.each([401, 403, 404])('discards placements and requires a fresh read after HTTP %i', async status => {
    const { respond, validator } = trackReads();
    await render();
    const beforeDenial = current.handleSavePlacement;
    respond.mockResolvedValueOnce(new Response(null, { status }));
    await tick();
    expect(validator()).toBe('"first"');
    expect(current.allPlacements).toEqual([]);
    expect(current.placementLoadError).toBeTruthy();
    await act(async () => { await beforeDenial({ nodeId: 1001, defenderId: 8 }); });
    expect(props.updatePlacement).not.toHaveBeenCalled();

    respond.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await tick();
    expect(validator()).toBeNull();
    expect(current.placementLoadError).toBeTruthy();
    rows = [placement(2)];
    await tick();
    expect(validator()).toBeNull();
    expect(current.placementLoadError).toBeNull();
    expect(current.allPlacements).toEqual(rows);
    await act(async () => { await beforeDenial({ nodeId: 1001, defenderId: 9 }); });
    expect(props.updatePlacement).not.toHaveBeenCalled();
  });

  it('does not resurrect a pending edit or its late failure after access is restored', async () => {
    const { reads, respond } = trackReads();
    const saving = deferred<void>();
    props.updatePlacement = vi.fn(async () => { await saving.promise; throw new Error('Rejected'); });
    await render();
    await act(async () => { void current.handleSavePlacement({ nodeId: 1001, defenderId: 9 }); });
    respond.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await tick();
    rows = [placement(1)];
    await tick();
    await act(async () => { saving.resolve(); });
    expect(current.allPlacements).toEqual(rows);
    expect(current.error).toBeNull();
    expect(reads).toHaveLength(3);
  });

  it('ignores a delayed save callback from a previous visit to the same plan', async () => {
    trackReads();
    await render();
    const previousSave = current.handleSavePlacement;
    props.planId = 'other';
    rows = [];
    await render();
    props.planId = 'big';
    rows = [placement(1)];
    await render();
    await act(async () => { await previousSave({ nodeId: 1001, defenderId: 8 }); });
    expect(props.updatePlacement).not.toHaveBeenCalled();
    expect(current.allPlacements).toEqual(rows);
  });

  it('keeps the editor unavailable until the new plan loads and ignores the old JSON body', async () => {
    const { respond, validator } = trackReads();
    const body = deferred<PlacementWithNode[]>();
    const old = Response.json([], { headers: { ETag: '"obsolete"' } });
    vi.spyOn(old, 'json').mockReturnValue(body.promise);
    await render();
    await act(async () => { current.handleNodeClick(1); });
    respond.mockResolvedValueOnce(old);
    await tick();
    const next = deferred<Response>();
    respond.mockReturnValueOnce(next.promise);
    props.planId = 'other';
    await render();
    expect(current.placementsReady).toBe(false);
    expect(current.rightPanelState).toBe('closed');
    expect(current.selectedPlacement).toBeNull();
    await act(async () => { await current.handleSavePlacement({ nodeId: 1001, defenderId: 8 }); });
    expect(props.updatePlacement).not.toHaveBeenCalled();
    await act(async () => { next.resolve(Response.json([], { headers: { ETag: '"new"' } })); });
    await act(async () => { body.resolve(rows); });
    expect(current.placementsReady).toBe(true);
    expect(current.allPlacements).toEqual([]);
    respond.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await tick();
    expect(validator()).toBe('"new"');
  });

  it('does not apply an edit for a different plan, battlegroup or node to a matching slot', async () => {
    rows = [placement(1), placement(1, 2)];
    await render();
    await act(async () => {
      await current.handleSavePlacement({ planId: 'old', nodeId: 1001, defenderId: 8 });
      await current.handleSavePlacement({ id: rows[1].id, nodeId: 1001, defenderId: 9 });
      await current.handleSavePlacement({ id: rows[0].id, nodeId: 1002, defenderId: 10 });
    });
    expect(props.updatePlacement).not.toHaveBeenCalled();
    expect(current.allPlacements).toEqual(rows);
  });

  it('does not clear the source of a move when the target save is rejected', async () => {
    props.updatePlacement = vi.fn().mockRejectedValue(new Error('No longer a planner'));
    await render();
    await act(async () => { expect(await current.moveDefender(rows[0].id, 2)).toBeNull(); });
    expect(props.updatePlacement).toHaveBeenCalledOnce();
    expect(props.updatePlacement).toHaveBeenCalledWith(expect.objectContaining({ id: rows[1].id, nodeId: 1002 }), expect.objectContaining({ id: rows[0].id }));
    expect(current.allPlacements).toEqual(rows);
  });

  it.each([true, false])('submits both halves together and retains both original defenders on failure (success: %s)', async succeeds => {
    const { validator } = trackReads();
    rows = [placement(1), { ...placement(2), defenderId: 8, playerId: 'other', starLevel: 6 }];
    const original = structuredClone(rows);
    props.updatePlacement = vi.fn(async (change, swap) => {
      if (!succeeds) throw new Error('Rejected');
      rows = rows.map(row => row.id === change.id ? { ...row, ...change } :
        row.id === swap.id ? { ...row, ...swap } : row);
    });
    await render();
    await act(async () => { expect(await current.moveDefender(rows[0].id, 2)).toBe(succeeds ? 1 : null); });
    expect(props.updatePlacement).toHaveBeenCalledOnce();
    if (!succeeds) expect(rows).toEqual(original);
    else expect(rows[1]).toMatchObject({ defenderId: 7, playerId: 'player', starLevel: 7 });
    expect(rows[0]).toMatchObject(succeeds
      ? { defenderId: 8, playerId: 'other', starLevel: 6 }
      : { defenderId: 7, playerId: 'player', starLevel: 7 });
    if (succeeds) await tick();
    expect(validator()).toBeNull();
    expect(current.allPlacements).toEqual(rows);
  });

  it('does not complete a move on a new plan when the first write finishes late', async () => {
    const saving = deferred<void>();
    props.updatePlacement = vi.fn().mockReturnValueOnce(saving.promise);
    await render();
    let move!: Promise<number | null>;
    await act(async () => { move = current.moveDefender(rows[0].id, 2); });
    props.planId = 'other';
    rows = [];
    await render();
    await act(async () => { saving.resolve(); expect(await move).toBeNull(); });
    expect(props.updatePlacement).toHaveBeenCalledOnce();
    expect(current.allPlacements).toEqual([]);
  });

  it('moves into an empty slot using its database ID and preserves both edits across a stale poll', async () => {
    const { respond, validator } = trackReads();
    rows = [placement(1), placement(2, 2)];
    const late = deferred<Response>();
    await render();
    respond.mockReturnValueOnce(late.promise);
    await tick();
    await act(async () => { expect(await current.moveDefender(rows[0].id, 2)).toBe(1); });
    expect(props.updatePlacement).toHaveBeenNthCalledWith(1, expect.objectContaining({
      nodeId: 1002, battlegroup: 1, planId: 'big', defenderId: 7, playerId: 'player',
    }), expect.objectContaining({
      id: rows[0].id, nodeId: 1001, battlegroup: 1, defenderId: null, playerId: null, starLevel: null,
    }));
    await act(async () => { late.resolve(Response.json(rows)); });
    expect(current.currentPlacements.find(p => p.nodeId === 1001)?.defenderId).toBeNull();
    expect(current.currentPlacements.find(p => p.nodeId === 1002)?.defenderId).toBe(7);
    rows = [{ ...placement(1), defenderId: null, playerId: null, starLevel: null }, placement(2), placement(2, 2)];
    await tick();
    expect(validator()).toBeNull();
    expect(current.allPlacements).toEqual(rows);
  });

  it('keeps a second pending edit during a failed save refresh and ignores its stale body', async () => {
    const { respond, validator } = trackReads();
    const saving = deferred<void>();
    const body = deferred<PlacementWithNode[]>();
    props.updatePlacement = vi.fn().mockReturnValueOnce(saving.promise).mockRejectedValueOnce(new Error('Rejected'));
    await render();
    await act(async () => { void current.handleSavePlacement({ nodeId: 1001, defenderId: 8 }); });
    const stale = Response.json([], { headers: { ETag: '"stale"' } });
    vi.spyOn(stale, 'json').mockReturnValue(body.promise);
    respond.mockResolvedValueOnce(stale);
    await act(async () => { await current.handleSavePlacement({ nodeId: 1002, defenderId: 9 }); });
    await act(async () => { saving.resolve(); });
    await act(async () => { body.resolve(rows); });
    expect(current.allPlacements.find(p => p.nodeId === 1001)?.defenderId).toBe(8);
    expect(current.allPlacements.find(p => p.nodeId === 1002)?.defenderId).toBe(7);
    rows[0].defenderId = 10;
    await tick();
    expect(validator()).toBeNull();
    expect(current.allPlacements).toEqual(rows);
  });

  it.each([16, 20])('recovers when every placement read takes %i seconds', async seconds => {
    const { reads, respond } = trackReads();
    respond.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, seconds * 1000));
      return Response.json(rows, { headers: { ETag: '"slow"' } });
    });
    await render();
    await tick(15000);
    const timeoutError = current.placementLoadError;
    let firstDataAt: number | null = null;
    for (let second = 16; second <= 60; second++) {
      await tick(1000);
      if (current.allPlacements.length && firstDataAt === null) firstDataAt = second;
    }
    console.info({ seconds, firstDataAt, rows: current.allPlacements.length, requests: reads.length });
    expect(firstDataAt).toBeLessThanOrEqual(20 + seconds);
    expect(timeoutError).toMatch(/timed out/i);
    expect(current.error).toBeNull();
    expect(current.allPlacements).toEqual(rows);
  });

  it.each([200, 304])('resets the timeout after a successful %i without hiding loaded placements', async status => {
    const { reads, respond } = trackReads();
    await render();
    const stalled = () => new Promise<Response>(() => {});
    respond.mockImplementationOnce(stalled)
      .mockResolvedValueOnce(status === 304 ? new Response(null, { status }) : Response.json(rows))
      .mockImplementationOnce(stalled);
    await tick(30000);
    expect(reads[1].signal?.aborted).toBe(true);
    expect(reads[3].signal?.aborted).toBe(false);
    await tick(15000);
    expect(reads[3].signal?.aborted).toBe(true);
    expect(current.placementLoadError).toBeNull();
    expect(current.allPlacements).toEqual(rows);
  });

  it('caps repeated timeouts at one minute and keeps the initial error visible until recovery', async () => {
    const { reads, respond } = trackReads();
    respond.mockImplementation(() => new Promise<Response>(() => {}));
    await render();
    await tick(40000);
    expect(reads[1].signal?.aborted).toBe(false);
    await tick(60000);
    expect(reads[2].signal?.aborted).toBe(false);
    await tick(86000);
    expect(reads[3].signal?.aborted).toBe(true);
    expect(current.placementLoadError).toMatch(/timed out/i);
  });

  it('clears only the initial load error on an empty recovery after a failed retry', async () => {
    const { respond } = trackReads(true);
    respond.mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json([]));
    await render();
    expect(current.placementLoadError).toMatch(/could not load/i);
    await tick();
    expect(current.placementLoadError).toMatch(/could not load/i);
    await tick();
    expect(current.placementLoadError).toBeNull();
    expect(current.error).toContain('map configuration');
    expect(current.allPlacements).toEqual([]);
  });

  it('keeps a save error through a failed rollback read and its recovery', async () => {
    const { respond } = trackReads();
    props.updatePlacement = vi.fn().mockRejectedValue(new Error('Rejected'));
    await render();
    respond.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await act(async () => { await current.handleSavePlacement({ nodeId: 1001, defenderId: 9 }); });
    expect(current.placementLoadError).toBeNull();
    expect(current.error).toContain('Rejected');
    await tick();
    expect(current.currentPlacements[0].defenderId).toBe(7);
    expect(current.error).toContain('Rejected');
  });

  it('pauses while hidden, accepts an empty change and drops a missing validator', async () => {
    const { reads, respond, validator } = trackReads();
    await render();
    expect(validator()).toBeNull();
    vi.stubGlobal('document', { hidden: true });
    await tick(10000);
    expect(reads).toHaveLength(1);
    vi.stubGlobal('document', { hidden: false });
    respond.mockResolvedValueOnce(Response.json([]));
    await tick();
    expect(validator()).toBe('"first"');
    expect(current.allPlacements).toEqual([]);
    await tick();
    expect(validator()).toBeNull();
    expect(current.allPlacements).toHaveLength(10);
  });

  it('waits for a slow response, then recovers from a stalled body and ignores its late result', async () => {
    const { reads, respond, validator } = trackReads();
    const body = deferred<PlacementWithNode[]>();
    const stalled = Response.json([], { headers: { ETag: '"late"' } });
    vi.spyOn(stalled, 'json').mockReturnValue(body.promise);
    respond.mockResolvedValueOnce(stalled);
    await render();
    await tick(10000);
    expect(reads).toHaveLength(1);
    expect(current.loadingPlacements).toBe(true);
    await tick(10000);
    expect(reads[0].signal?.aborted).toBe(true);
    expect(current.loadingPlacements).toBe(false);
    await act(async () => { body.resolve([]); });
    expect(current.allPlacements).toHaveLength(10);
    await tick();
    expect(validator()).toBe('"first"');
  });

  it('rejects a previous plan lifetime even after switching back', async () => {
    const { reads, respond, validator } = trackReads();
    const late = deferred<Response>();
    await render();
    respond.mockReturnValueOnce(late.promise);
    await tick();
    props.planId = 'other';
    rows = [];
    await render();
    expect(validator()).toBeNull();
    expect(reads[1].signal?.aborted).toBe(true);
    props.planId = 'big';
    await render();
    expect(validator()).toBeNull();
    await act(async () => { late.resolve(Response.json([placement(1)])); });
    expect(current.allPlacements).toEqual([]);
  });

  it('preserves a completed edit against an older read, then accepts fresh teammate edits', async () => {
    const { respond, validator } = trackReads();
    const late = deferred<Response>();
    await render();
    respond.mockReturnValueOnce(late.promise);
    await tick();
    await act(async () => { await current.handleSavePlacement({ id: rows[0].id, defenderId: 8 }); });
    await act(async () => { late.resolve(Response.json(rows, { headers: { ETag: '"stale"' } })); });
    expect(current.currentPlacements.find(p => p.nodeId === 1001)?.defenderId).toBe(8);
    rows[0].defenderId = 9;
    await tick();
    expect(validator()).toBeNull();
    expect(current.currentPlacements[0].defenderId).toBe(9);
    await tick();
    expect(validator()).toBe('"first"');
  });

  it('keeps pending creations local to their BG across overlapping edits, then adopts the real ID', async () => {
    const { validator } = trackReads();
    rows = [placement(1, 2)];
    const saving = deferred<void>();
    props.updatePlacement = vi.fn().mockReturnValueOnce(saving.promise);
    await render();
    await act(async () => { void current.handleSavePlacement({ nodeId: 1001, defenderId: 8 }); });
    const id = current.currentPlacements[0].id;
    expect(id).toMatch(/^temp-/);
    await act(async () => { await current.handleSavePlacement({ id, defenderId: 9 }); });
    expect(props.updatePlacement).toHaveBeenLastCalledWith({
      id: undefined, planId: 'big', battlegroup: 1, nodeId: 1001, defenderId: 9,
    });
    rows[0].defenderId = 10;
    await tick();
    expect(validator()).toBeNull();
    expect(current.currentPlacements[0]).toMatchObject({ id, defenderId: 9 });
    expect(current.allPlacements.find(p => p.battlegroup === 2)?.defenderId).toBe(10);
    await act(async () => { saving.resolve(); });
    rows.push({ ...placement(1), defenderId: 9 });
    await tick();
    expect(validator()).toBeNull();
    expect(current.currentPlacements.map(p => p.id)).toEqual(['bg1-node1']);
  });

  it('reloads unconditionally on a rejected save and supersedes an older poll', async () => {
    const { reads, respond, validator } = trackReads();
    const late = deferred<Response>();
    props.updatePlacement = vi.fn().mockRejectedValue(new Error('Rejected'));
    await render();
    respond.mockReturnValueOnce(late.promise);
    await tick();
    await act(async () => { await current.handleSavePlacement({ nodeId: 1001, defenderId: 9 }); });
    expect(reads[1].signal?.aborted).toBe(true);
    expect(validator()).toBeNull();
    await act(async () => { late.resolve(Response.json([])); });
    expect(current.currentPlacements[0].defenderId).toBe(7);
    expect(current.error).toContain('Rejected');
  });
});

describe('Big Thing defense node scope', () => {
  it('offers no node 11 fallback once its ten nodes are filled', async () => {
    await render();
    expect([...current.nodesMap.keys()]).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    expect(current.currentPlacements).toHaveLength(10);
    expect(current.nodesMap.size).toBe(current.currentPlacements.length);
  });

  it.each(['initial', 'poll'])('excludes saved nodes 11 and 12 from %s duplicate, roster and completeness checks', async source => {
    if (source === 'initial') rows.push(placement(11), placement(12, 3));
    await render();
    if (source === 'poll') {
      rows.push(placement(11), placement(12, 3));
      await act(async () => { vi.advanceTimersByTime(5000); });
    }
    expect(current.currentPlacements.map(p => p.node.nodeNumber)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    expect(current.allPlacements).toHaveLength(10);
  });

  it('retains standard-map nodes 11 and 12', async () => {
    props.mapType = WarMapType.STANDARD;
    rows.push(placement(11), placement(12));
    await render();
    expect(current.nodesMap.size).toBe(50);
    expect(current.currentPlacements).toHaveLength(12);
  });
});

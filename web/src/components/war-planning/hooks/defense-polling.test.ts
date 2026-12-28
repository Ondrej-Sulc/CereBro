import { act, createElement, useLayoutEffect } from 'react';
import { KonvaRenderer } from 'react-konva/lib/ReactKonvaCore';
import { NextRequest } from 'next/server';
import { WarMapType } from '@prisma/client';
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/war-planning/placements/route';
import { useDefensePlanning } from './use-defense-planning';

const placements = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-helpers', () => ({ getUserPlayerWithAlliance: async () => ({ allianceId: 'alliance' }) }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  warDefensePlan: { findUnique: async () => ({ allianceId: 'alliance', mapType: 'STANDARD' }) },
  warDefensePlacement: { findMany: placements },
} }));
vi.mock('@/lib/with-request-context', () => ({ withRouteContext: (fn: unknown) => fn }));
vi.mock('@/lib/logger', () => ({ default: { error: vi.fn() } }));
vi.mock('@/lib/observability/client', () => ({ reportClientError: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(['unchanged', 'dropped', 'hung'])('polls a full defense plan for ten minutes (%s)', async scenario => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', { hidden: false });
  const nodes = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, nodeNumber: i + 1 }));
  placements.mockResolvedValue(nodes.flatMap(node => [1, 2, 3].map(battlegroup => ({
    id: `placement-${battlegroup}-${node.id}`, planId: 'standard', battlegroup, nodeId: node.id,
    defenderId: node.id, starLevel: 7, playerId: `player-${battlegroup}`, node: { nodeNumber: node.nodeNumber },
    defender: {
      id: node.id, name: `Champion ${node.id}`, class: 'TECH',
      images: { portrait: `https://example.test/champions/${node.id}/portrait.png`, full: `https://example.test/champions/${node.id}/full.png` },
      tags: [{ name: 'Hero' }, { name: 'Metal' }],
    },
    player: { id: `player-${battlegroup}`, ingameName: 'Player', avatar: 'https://example.test/avatar.png' },
  }))));
  const metrics = { requests: 0, full: 0, unchanged: 0, bytes: 0, parses: 0, commits: 0 };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/nodes?')) return Response.json(nodes);
    const request = ++metrics.requests;
    await new Promise(resolve => setTimeout(resolve, 250));
    if (request === 2 && scenario === 'dropped') throw new TypeError('Failed to fetch');
    if (request === 2 && scenario === 'hung') return new Promise(() => {});
    const response = await GET(new NextRequest('https://cerebro.test' + url, { headers: init?.headers }));
    if (response.status === 304) metrics.unchanged++;
    else if (response.status === 200) metrics.full++;
    const body = await response.text();
    metrics.bytes += Buffer.byteLength(body);
    return {
      ok: response.ok, status: response.status, headers: response.headers,
      json: async () => { metrics.parses++; return JSON.parse(body); },
    };
  });
  let visible = 0;
  function Probe() {
    const state = useDefensePlanning({
      planId: 'standard', mapType: WarMapType.STANDARD, champions: [], players: [], updatePlacement: vi.fn(),
    });
    useLayoutEffect(() => { metrics.commits++; visible = state.allPlacements.length; });
    return null;
  }
  const onError = (error: unknown) => { throw error; };
  const root = KonvaRenderer.createContainer({}, 1, null, false, null, '', onError, onError, onError, () => {}, null);
  try {
    await act(async () => { KonvaRenderer.updateContainer(createElement(Probe), root, null); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    const initialCommits = metrics.commits;
    for (let i = 0; i < 120; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    }
    console.info(scenario, metrics);
    expect(visible).toBe(150);
    expect(metrics.requests).toBeGreaterThanOrEqual(118);
    expect(metrics.full).toBe(1);
    expect(metrics.unchanged).toBe(metrics.requests - (scenario === 'unchanged' ? 1 : 2));
    expect(metrics.parses).toBe(1);
    expect(metrics.commits).toBe(initialCommits);
  } finally {
    await act(async () => { KonvaRenderer.updateContainer(null, root, null); });
  }
});

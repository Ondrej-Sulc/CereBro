import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ player: vi.fn(), plan: vi.fn(), placements: vi.fn() }));
vi.mock('@/lib/auth-helpers', () => ({ getUserPlayerWithAlliance: mocks.player }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  warDefensePlan: { findUnique: mocks.plan }, warDefensePlacement: { findMany: mocks.placements },
} }));
vi.mock('@/lib/with-request-context', () => ({ withRouteContext: (fn: unknown) => fn }));
vi.mock('@/lib/logger', () => ({ default: { error: vi.fn() } }));

import { GET } from './route';

function read(validator?: string) {
  return GET(new NextRequest('https://cerebro.test/api/war-planning/placements?planId=big', {
    headers: validator ? { 'If-None-Match': validator } : {},
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.player.mockResolvedValue({ id: 'officer', allianceId: 'alliance', isBotAdmin: false });
  mocks.plan.mockResolvedValue({ allianceId: 'alliance', mapType: 'BIG_THING' });
  mocks.placements.mockImplementation(async ({ where }: { where: { node?: { nodeNumber: { in: number[] } } } }) => {
    return [1, 10, 11, 12].map(number => ({ id: `placement-${number}`, nodeId: 1000 + number, node: { nodeNumber: number } }))
      .filter(placement => !where.node || where.node.nodeNumber.in.includes(placement.node.nodeNumber));
  });
});

describe('conditional defense placement reads', () => {
  it('orders all battlegroups and tags consistently and returns a private bodyless 304', async () => {
    const first = await read();
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.placements.mock.calls[0][0]).toMatchObject({
      orderBy: [{ node: { nodeNumber: 'asc' } }, { battlegroup: 'asc' }, { id: 'asc' }],
      select: { defender: { select: { tags: { orderBy: { id: 'asc' } } } } },
    });
    const tag = first.headers.get('etag')!;
    expect(tag).toMatch(/^W\/"[^"]+"$/);
    for (const validator of [tag, `"old", ${tag.slice(2)}`, '*']) {
      const response = await read(validator);
      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get('etag')).toBe(tag);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(mocks.placements).toHaveBeenCalledTimes(4);
  });

  it('includes linked metadata and empty plans in the validator', async () => {
    const row = { id: 'same', player: { ingameName: 'Player' }, defender: { tags: [] } };
    mocks.placements.mockResolvedValue([row]);
    let tag = (await read()).headers.get('etag')!;
    for (const data of [[{ ...row, player: { ingameName: 'Renamed' } }], []]) {
      mocks.placements.mockResolvedValue(data);
      const response = await read(tag);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(data);
      expect(response.headers.get('etag')).not.toBe(tag);
      tag = response.headers.get('etag')!;
    }
    expect((await read(tag)).status).toBe(304);
  });

  it('rechecks access before honoring any validator', async () => {
    const tag = (await read()).headers.get('etag')!;
    mocks.player.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ allianceId: null })
      .mockResolvedValueOnce({ allianceId: 'other' });
    expect((await read(tag)).status).toBe(401);
    expect((await read('*')).status).toBe(403);
    expect((await read(tag)).status).toBe(404);
    mocks.plan.mockResolvedValue(null);
    expect((await read('*')).status).toBe(404);
    expect(mocks.placements).toHaveBeenCalledOnce();
  });
});

describe('defense placement map scope', () => {
  it('excludes previously saved off-map placements on Big Thing', async () => {
    const response = await GET(new NextRequest('https://cerebro.test/api/war-planning/placements?planId=big'));
    expect(response.status).toBe(200);
    const rows: { node: { nodeNumber: number } }[] = await response.json();
    expect(rows.map(p => p.node.nodeNumber)).toEqual([1, 10]);
  });

  it('keeps the same saved placements visible on Standard', async () => {
    mocks.plan.mockResolvedValue({ allianceId: 'alliance', mapType: 'STANDARD' });
    const response = await GET(new NextRequest('https://cerebro.test/api/war-planning/placements?planId=standard'));
    const rows: { node: { nodeNumber: number } }[] = await response.json();
    expect(rows.map(p => p.node.nodeNumber)).toEqual([1, 10, 11, 12]);
  });

  it('does not expose placements from another alliance', async () => {
    mocks.plan.mockResolvedValue({ allianceId: 'other', mapType: 'BIG_THING' });
    const response = await GET(new NextRequest('https://cerebro.test/api/war-planning/placements?planId=other'));
    expect(response.status).toBe(404);
    expect(mocks.placements).not.toHaveBeenCalled();
  });
});

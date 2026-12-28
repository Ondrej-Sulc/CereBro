// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { getBatchHistoricalCounters, getMapHistoricalCounters } from '@/app/planning/history-actions';
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { PlayerColorProvider } from '../player-color-context';
import { CanvasNode } from './canvas-node';

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(), champion: { findMany: vi.fn() }, warFight: { findMany: vi.fn() },
}));
const auth = vi.hoisted(() => vi.fn(async (): Promise<{ user: { id: string } } | null> => ({ user: { id: 'viewer' } })));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/auth-helpers', () => ({ getUserPlayerWithAlliance: async () => ({ allianceId: 'viewer-alliance' }) }));
vi.mock('@/lib/with-request-context', () => ({ withActionContext: (_name: string, fn: unknown) => fn }));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('use-image', () => ({ default: (url: string) => [url] }));
vi.mock('react-konva', () => ({
  Group: ({ children, onClick }: { children: ReactNode; onClick?: (event: { cancelBubble: boolean }) => void }) =>
    <div onClick={event => {
      const click = { cancelBubble: false };
      onClick?.(click);
      if (click.cancelBubble) event.stopPropagation();
    }}>{children}</div>,
  Image: ({ image }: { image: string }) => <span data-image={image} />,
  Circle: ({ stroke }: { stroke: string }) => <span data-stroke={stroke} />,
  Rect: () => null,
  Text: ({ text }: { text: string }) => <span>{text}</span>,
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The production Flight encoder needs React's server condition in a separate process.
// V8 preserves shared champion image objects and undefined fields on the way in.
function flight<T>(model: T): { decoded: T; bytes: number; gzip: number } {
  const script = `
    const { serialize, deserialize } = require('node:v8');
    const { renderToReadableStream } = require('next/dist/compiled/react-server-dom-webpack/server.node');
    const { createFromReadableStream } = require('next/dist/compiled/react-server-dom-webpack/client.node');
    async function run() {
      const model = deserialize(require('node:fs').readFileSync(0));
      const stream = renderToReadableStream(model, {});
      const bytes = Buffer.from(await new Response(stream).arrayBuffer());
      const decoded = await createFromReadableStream(new Response(bytes).body, {
        serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null },
      });
      process.stdout.write(serialize({ decoded, bytes: bytes.length, gzip: require('node:zlib').gzipSync(bytes).length }));
    }
    run();
  `;
  return deserialize(execFileSync(process.execPath, ['--conditions=react-server', '-e', script], {
    cwd: resolve(import.meta.dirname, '../../../..'),
    env: { ...process.env, NODE_ENV: 'production' },
    input: serialize(model),
    maxBuffer: 16 * 1024 * 1024,
  }));
}

const requests = [{ nodeNumber: 1, defenderId: 55 }];

it('skips queries for signed-out viewers and empty requests', async () => {
  auth.mockResolvedValueOnce(null);
  expect(await getMapHistoricalCounters(requests)).toEqual({});
  expect(await getMapHistoricalCounters([])).toEqual({});
  expect(db.$queryRaw).not.toHaveBeenCalled();
});

it('renders ranked portraits, badges and recording links from decoded map history', async () => {
  const url = 'https://example.test/video';
  db.$queryRaw.mockResolvedValue([
    { attackerId: 1, solos: 0n, totalDeaths: 5n },
    { attackerId: 2, solos: 7n, totalDeaths: 2n, sampleVideoUrl: url },
    { attackerId: 3, solos: 7n, totalDeaths: 0n, sampleVideoUrl: url, sampleVideoInternalId: 'internal', sampleFightId: 'fight' },
    { attackerId: 4, solos: 0n, totalDeaths: 4n },
    { attackerId: 5, solos: 0n, totalDeaths: 4n },
    { attackerId: 6, solos: 9n, totalDeaths: 0n }, // missing champion
  ].map(row => ({ nodeNumber: 1, totalFights: 10n, videoCount: row.sampleVideoUrl ? 1n : 0n, ...row })));
  db.champion.findMany.mockResolvedValue([
    { id: 1 }, { id: 2, images: { p_128: 'fallback' } },
    { id: 3, name: 'Top', images: { p_64: 'portrait', full_primary: 'large' } },
    { id: 4, images: null }, { id: 5 },
  ]);
  const prefight = { name: 'Helper', images: {} };
  db.warFight.findMany.mockResolvedValue([{ id: 'fight', prefightChampions: [{ champion: prefight }] }]);
  const options = { allianceId: 'filtered-alliance', minTier: 2, maxTier: 2, minSeason: 60 };
  const { decoded } = flight(await getMapHistoricalCounters(requests, options));
  expect(db.warFight.findMany).not.toHaveBeenCalled();
  const full = await getBatchHistoricalCounters(requests, options);
  expect(db.$queryRaw.mock.calls[0]).toEqual(db.$queryRaw.mock.calls[1]);
  expect(full[1].map(s => s.attackerId)).toEqual([3, 2, 4, 5, 1]);
  expect(full[1][0]).toMatchObject({
    attackerName: 'Top', totalFights: 10, videoCount: 1, prefightChampions: [prefight], players: [],
  });
  expect(decoded[1].map(s => s.attackerId)).toEqual([3, 2, 4]);

  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const select = vi.fn();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  try {
    act(() => root.render(<PlayerColorProvider players={[]}>
      <CanvasNode node={{ id: 1, x: 0, y: 0, paths: [] }} fight={undefined} isSelected={false}
        onNodeClick={select} showHistory history={decoded[1]} activeTactic={null} highlightedPlayerId={null} />
    </PlayerColorProvider>));
    const portraits = Array.from(el.querySelectorAll<HTMLElement>('[data-image]'));
    expect(portraits.map(p => p.dataset.image)).toEqual(['portrait', 'fallback', expect.stringMatching(/^data:image\/gif/)]);
    expect(el.querySelectorAll('[data-stroke="#fbbf24"]')).toHaveLength(2);
    expect(el.querySelectorAll('[data-stroke="#64748b"]')).toHaveLength(1);
    expect(Array.from(el.querySelectorAll('span'), s => s.textContent).filter(Boolean)).toEqual(['1', '7', '7', '2', '4']);
    portraits.forEach(p => p.click());
    expect(open.mock.calls).toEqual([['/war-videos/internal', '_blank'], [url, '_blank']]);
    expect(select).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

it.each([[1, 2], [50, 30], [50, 300]])('round trips %i nodes × %i counters through production Flight', async (nodes, count) => {
  const variants = ['hero', 'full_primary', 'full_secondary', 'p_32', 'p_64', 'p_128', 's_32', 's_64', 's_128'];
  const champions = Array.from({ length: 300 }, (_, i) => ({
    id: i + 1, name: `Champion ${i + 1}`,
    images: i % 17 === 0 ? {} : Object.fromEntries(variants.map(key => [
      key, `https://assets.example.test/champions/champion-${i + 1}/portrait-${key}.webp`,
    ])),
  }));
  const batch = Array.from({ length: nodes }, (_, i) => ({ nodeNumber: i + 1, defenderId: i + 101 }));
  const stats = batch.flatMap(({ nodeNumber, defenderId }, n) => Array.from({ length: count }, (_, i) => {
    const id = n * count + i;
    const video = id % 4 === 0;
    return {
      nodeNumber, defenderId, attackerId: id % champions.length + 1,
      totalFights: 25n, totalDeaths: BigInt(id % 7), solos: BigInt(id % 19),
      videoCount: video ? 1n : 0n, sampleFightId: video ? `fight-${id}` : null,
      sampleVideoUrl: video ? `https://example.test/video/${id}` : null,
      sampleVideoInternalId: video ? `video-${id}` : null,
    };
  }));
  db.$queryRaw.mockResolvedValue(stats);
  db.champion.findMany.mockResolvedValue(champions);
  db.warFight.findMany.mockResolvedValue([]);
  const full = flight(await getBatchHistoricalCounters(batch));
  const map = flight(await getMapHistoricalCounters(batch));
  expect(Object.keys(full.decoded)).toHaveLength(nodes);
  const expected = Object.fromEntries(Object.entries(full.decoded).map(([node, rows]) => [
    node, rows.slice(0, 3).map(s => ({
      attackerId: s.attackerId, attackerImageUrl: getChampionImageUrlOrPlaceholder(s.attackerImages, '64'),
      solos: s.solos, deaths: s.deaths, sampleVideoUrl: s.sampleVideoUrl, sampleVideoInternalId: s.sampleVideoInternalId,
    })),
  ]));
  expect(map.decoded).toEqual(expected);
  expect(map.bytes).toBeLessThan(full.bytes);
  if (count >= 30) {
    expect(map.bytes * 10).toBeLessThan(full.bytes);
    expect(map.gzip * 10).toBeLessThan(full.gzip);
  }
  console.info({ nodes, count, flight: [full.bytes, map.bytes], gzip: [full.gzip, map.gzip] });
}, 20_000);

import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { importMcocAbilityCurves } from './mcocAbilityCurvesImportService';
import { importMcocGameDescriptions } from './mcocGameDescriptionsImportService';
import { createGameChampionMatcher, matchGameChampionIdentity } from './mcocGameStatsImportService';
import { importMcocGameTags } from './mcocGameTagsImportService';
import { importMcocSigPrestige } from './mcocSigPrestigeImportService';

const alpha = { id: 1, gameId: 'a', name: 'Alpha', shortName: 'Twin' };
const beta = { id: 2, gameId: 'b', name: 'Beta', shortName: 'Twin' };

describe('game champion matching', () => {
  it('preserves lookup precedence, candidate order and reasons across repeated calls', () => {
    const thor = { id: 3, gameId: null, name: 'Thor', shortName: 'Thor' };
    const cafe = { id: 4, gameId: null, name: 'Café', shortName: 'Coffee' };
    const champions = [alpha, beta, thor, cafe];
    const match = createGameChampionMatcher(champions);
    const ambiguous = { gameId: 'other', gameFullName: 'Twin' };
    const first = match(ambiguous);
    expect(first).toEqual({
      status: 'ambiguous', reason: 'name matched 2 champions', candidates: [alpha, beta],
    });
    if (first.status === 'ambiguous') first.candidates.reverse();
    expect(match({ gameId: 'a', gameFullName: 'Twin' })).toEqual({
      status: 'matched', method: 'gameId', champion: alpha,
    });
    expect(match({ gameId: 'thor', gameFullName: 'Alpha' })).toEqual({
      status: 'matched', method: 'manual', champion: thor,
    });
    expect(match({ gameId: 'other', gameFullName: '', gameShortName: 'Coffee' })).toEqual({
      status: 'matched', method: 'name', champion: cafe,
    });
    expect(match({ gameId: 'other', gameFullName: 'Cafe' })).toEqual({
      status: 'matched', method: 'looseName', champion: cafe,
    });
    expect(match({ gameId: 'other', gameFullName: 'Beta' })).toEqual({
      status: 'conflict', reason: 'matched champion already has gameId b', champion: beta,
    });
    expect(match({ gameId: '', gameFullName: '' })).toEqual({
      status: 'unmatched', reason: 'no gameId/name/shortName match',
    });
    expect(match(ambiguous)).toEqual(matchGameChampionIdentity(ambiguous, champions));
  });

  it('scans the catalog only on first use and keeps later imports independent', () => {
    const catalog = [alpha, beta];
    const scan = vi.spyOn(catalog, Symbol.iterator);
    const match = createGameChampionMatcher(catalog);
    expect(scan).not.toHaveBeenCalled();
    const query = { gameId: 'a', gameFullName: 'Alpha' };
    expect(match(query)).toMatchObject({ champion: alpha });
    expect(match({ gameId: 'b', gameFullName: 'Beta' })).toMatchObject({ champion: beta });
    expect(scan).toHaveBeenCalledTimes(1);
    const replacement = { ...alpha, id: 99 };
    catalog[0] = replacement;
    expect(createGameChampionMatcher(catalog)(query)).toMatchObject({ champion: replacement });
    expect(matchGameChampionIdentity(query, catalog)).toMatchObject({ champion: replacement });
    expect(match(query)).toMatchObject({ champion: alpha });
  });
});

function fixture() {
  const tx = {
    championAbilityCurve: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }), upsert: vi.fn() },
    championAbilityText: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }), createMany: vi.fn() },
    tag: { upsert: vi.fn().mockResolvedValue({ id: 7 }) },
    champion: { update: vi.fn() },
  };
  const transaction = vi.fn(async (work) => typeof work === 'function' ? work(tx) : Promise.all(work));
  const prestige = vi.fn().mockImplementation(({ create }) => create);
  const prisma = {
    champion: { findMany: async () => [alpha, beta] },
    championStats: { findMany: async () => [{ championId: 1, tierId: 'a_t7', rarity: 7, rank: 1, prestige: 100 }] },
    championPrestige: { upsert: prestige },
    $transaction: transaction,
  } as unknown as PrismaClient;
  return { prisma, transaction, tx };
}

describe('game imports', () => {
  it('does not read catalog names or write on empty dry runs', async () => {
    const name = vi.fn(() => 'Unused');
    const prisma = {
      champion: { findMany: async () => [{ ...alpha, get name() { return name(); } }] },
      championStats: { findMany: async () => [] },
    } as unknown as PrismaClient;
    expect((await importMcocAbilityCurves(prisma, { champions: [] })).matched).toBe(0);
    expect((await importMcocGameDescriptions(prisma, {}, {})).matched).toBe(0);
    expect((await importMcocGameTags(prisma, { champions: {}, tags: { tags: {} }, heroTiers: {} })).updated).toBe(0);
    expect((await importMcocSigPrestige(prisma, { champions: [] })).matched).toBe(0);
    expect(name).not.toHaveBeenCalled();
  });

  it('replaces curves in input order, skipping ambiguous rows and clearing empty sets', async () => {
    const { prisma, transaction, tx } = fixture();
    const curve = { curveId: 'c', sourceCurveId: 'c', kind: 'signature', formula: 'linear', params: {} };
    const report = await importMcocAbilityCurves(prisma, { champions: [
      { gameId: 'b', fullName: 'Beta', curves: [curve] },
      { gameId: 'other', fullName: 'Twin', curves: [curve] },
      { gameId: 'a', fullName: 'Alpha', curves: [] },
    ] }, { write: true });
    expect(report).toMatchObject({
      matched: 2, ambiguous: ['other: Twin (name matched 2 champions)'],
      written: { deletedCurves: 4, upsertedCurves: 1 },
    });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(tx.championAbilityCurve.deleteMany.mock.calls.map(([q]) => q.where.championId)).toEqual([2, 1]);
    expect(tx.championAbilityCurve.upsert.mock.calls).toMatchObject([[{ create: { championId: 2, curveId: 'c' } }]]);
  });

  it('keeps description source keys separate from base IDs and skips unmatched text', async () => {
    const { prisma, transaction, tx } = fixture();
    const report = await importMcocGameDescriptions(prisma, {
      variant: { base_id: 'b', bio: 'Biography' }, missing: { bio: 'Ignored' }, a: {},
    }, {}, { write: true });
    expect(report).toMatchObject({
      matched: 2, unmatched: ['missing: missing (no gameId/name/shortName match)'],
      written: { textRecordsDeleted: 2, textRecordsCreated: 1, glossaryTermsUpserted: 0 },
    });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(tx.championAbilityText.deleteMany.mock.calls.map(([q]) => q.where.championId)).toEqual([2, 1]);
    expect(tx.championAbilityText.createMany.mock.calls).toMatchObject([[{ data: [{ championId: 2, sourceId: 'bio' }] }]]);
  });

  it('drops duplicate tag sources before matching and repeats upserts in each transaction', async () => {
    const { prisma, transaction, tx } = fixture();
    const report = await importMcocGameTags(prisma, {
      champions: {
        dropped: { id: 'old', full_name: 'Beta', champion_tags: ['x', 'x', 'x'] },
        a: { id: 'a', full_name: 'Alpha', champion_tags: ['x'] },
        b: { id: 'b', full_name: 'Beta', champion_tags: ['x', 'x'] },
        unknown: { full_name: 'Twin', champion_tags: ['x'] },
      },
      tags: { tags: { x: { name: 'Hero', category_name: 'Role' } } }, heroTiers: {},
    }, { write: true });
    expect(report).toMatchObject({
      sourceChampions: 4, dedupedChampions: 3, updated: 2, blocked: ['Twin: Twin (name matched 2 champions)'],
    });
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(tx.tag.upsert).toHaveBeenCalledTimes(3);
    expect(tx.champion.update.mock.calls.map(([q]) => [q.where.id, q.data.tags.set])).toEqual([
      [2, [{ id: 7 }]], [1, [{ id: 7 }]],
    ]);
  });

  it('blocks ambiguous prestige writes and batches valid ranks before their baselines', async () => {
    const { prisma, transaction } = fixture();
    const tiers = [{ tierId: 'a_t7', rarity: 7, sigLevels: [
      { sigLevel: 200, ranks: [{ rank: 1, sigLevel: 200, prestige: 120 }] },
    ] }];
    const valid = { gameId: 'a', tiers };
    await expect(importMcocSigPrestige(prisma, {
      champions: [valid, { gameId: 'Twin', tiers }],
    }, { write: true })).rejects.toThrow('ambiguous champions');
    expect(transaction).not.toHaveBeenCalled();
    const report = await importMcocSigPrestige(prisma, {
      champions: [valid, { gameId: 'missing', tiers }],
    }, { write: true });
    expect(report.written).toEqual({ upsertedBaselineRows: 1, upsertedMaxSigRows: 1 });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][0]).toMatchObject([
      { championId: 1, sig: 200, prestige: 120 }, { championId: 1, sig: 0, prestige: 100 },
    ]);
  });
});

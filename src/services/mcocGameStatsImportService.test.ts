import type { ChampionStats, PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { importMcocGameStats, matchGameChampionIdentity, parseMcocGameStatsJson, type GameChampion } from './mcocGameStatsImportService';
import { ChampionImportError } from './mcocImportValidation';

const doctor = { id: 1, name: 'Doctor Voodoo', shortName: 'DV', gameId: null };
const source: GameChampion = {
  gameId: 'brothervoodoo', gameFullName: 'Brother Voodoo', gameShortName: 'Brother',
  tiers: [{ tierId: 'brothervoodoo_t7', rarity: 7, ranks: [{ rank: 1, challengeRating: 130 }] }],
};

function placeholder(rank: number, fields: Partial<ChampionStats> = {}): ChampionStats {
  return {
    id: rank, championId: doctor.id, tierId: 'brothervoodoo_t7', rarity: 7, rarityLabel: null, rank,
    level: null, challengeRating: 0, health: null, attack: null, healthRating: null, attackRating: null,
    prestige: null, armorRating: null, armorPenetration: null, criticalRating: null,
    criticalResistance: null, criticalDamageRating: null, blockProficiency: null, blockPenetration: null,
    specialDamageMultiplier: null, energyResistance: null, physicalResistance: null,
    baseAbilityIds: [], sigAbilityIds: [], ...fields,
  };
}

function matchesFilter(row: ChampionStats, where: Record<string, unknown>) {
  return Object.entries(where).every(([key, filter]) => {
    const value = row[key as keyof ChampionStats];
    if (filter && typeof filter === 'object') {
      if ('in' in filter && Array.isArray(filter.in)) return filter.in.includes(value);
      if ('isEmpty' in filter) return Array.isArray(value) && (value.length === 0) === filter.isEmpty;
    }
    return value === filter;
  });
}

function fixture(rows: ChampionStats[] = [], gameId: string | null = null) {
  const champion = { findMany: async () => [{ ...doctor, gameId }], update: vi.fn() };
  const championStats = {
    upsert: vi.fn(),
    findMany: vi.fn(async ({ where, select }) => rows
      .filter(row => matchesFilter(row, where))
      .map(row => Object.fromEntries(Object.entries(row).filter(([key]) => select[key])))),
    deleteMany: vi.fn(async ({ where: { OR, ...where } }) => ({
      count: rows.filter(row => matchesFilter(row, where) &&
        (!OR || OR.some((key: Partial<ChampionStats>) => matchesFilter(row, key)))).length,
    })),
  };
  const championPrestige = { findMany: vi.fn().mockResolvedValue([{ championId: 1, rarity: 7, rank: 3 }]) };
  const prisma = { champion, championStats, championPrestige } as unknown as PrismaClient;
  return { prisma, champion, championStats };
}

describe('game stats import cleanup', () => {
  it.each([
    [source, source],
    [source, { ...source, gameId: 'other' }],
    [{ ...source, tiers: [{ ...source.tiers[0], ranks: [...source.tiers[0].ranks, ...source.tiers[0].ranks] }] }],
  ].map(champions => ({ champions })))('rejects duplicate stats keys %# before any upsert', async data => {
    const { prisma, championStats } = fixture();
    await expect(importMcocGameStats(prisma, data, { write: true })).rejects.toThrow(/duplicate/i);
    expect(championStats.upsert).not.toHaveBeenCalled();
  });

  it.each([
    { rank: 1 },
    { rank: 1, challengeRating: 135, baseAbilityIds: null },
    { rank: 2, challengeRating: 150, sigAbilityIds: [null] },
    { rank: 2, challengeRating: 150, attack: 'missing' },
  ])('rejects invalid rank data %# before any earlier rows are written', async (invalid) => {
    const { prisma, champion, championStats } = fixture();
    const tier = source.tiers[0];
    const data = { champions: [{ ...source, tiers: [{ ...tier, ranks: [...tier.ranks, invalid] }] }] };
    expect(() => parseMcocGameStatsJson(JSON.stringify(data))).toThrow(/ranks\[1\]/);
    await expect(importMcocGameStats(prisma, data as { champions: GameChampion[] }, { write: true }))
      .rejects.toThrow(ChampionImportError);
    expect(champion.update).not.toHaveBeenCalled();
    expect(championStats.upsert).not.toHaveBeenCalled();
  });

  it.each<[string, GameChampion[]]>([
    ['empty', []],
    ['unmatched', [{ ...source, gameId: 'unknown' }]],
    ['without tiers', [{ ...source, tiers: [] }]],
    ['without ranks', [{ ...source, tiers: [{ ...source.tiers[0], ranks: [] }] }]],
  ])('does no writes or cleanup for input %s', async (_, champions) => {
    const { prisma, champion, championStats } = fixture([placeholder(2)]);
    const report = await importMcocGameStats(prisma, { champions }, { write: true });
    expect(report.written).toEqual({ updatedChampions: 0, upsertedStats: 0, deletedStaleNullStats: 0 });
    expect(champion.update).not.toHaveBeenCalled();
    expect(championStats.upsert).not.toHaveBeenCalled();
    expect(championStats.findMany).not.toHaveBeenCalled();
    expect(championStats.deleteMany).not.toHaveBeenCalled();
  });

  it('only prunes empty unbacked ranks of the matching champion and populated tier', async () => {
    const { prisma, championStats } = fixture([
      placeholder(1), placeholder(2), placeholder(3, { rarity: null }),
      placeholder(4, { championId: 2 }),
      placeholder(5, { tierId: 'brothervoodoo_t6', rarity: 6 }),
      placeholder(6, { tierId: 'other_t7', championId: 2 }),
      placeholder(7, { rarity: 6 }),
    ]);
    const partial = { ...source, tiers: [...source.tiers, { tierId: 'brothervoodoo_t6', ranks: [] }] };
    const report = await importMcocGameStats(prisma, { champions: [partial] }, { write: true });
    expect(report.written).toEqual({ updatedChampions: 1, upsertedStats: 1, deletedStaleNullStats: 1 });
    expect(championStats.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: [{ id: 2, championId: doctor.id, tierId: 'brothervoodoo_t7', rank: 2, rarity: 7 }],
        challengeRating: 0, baseAbilityIds: { isEmpty: true }, sigAbilityIds: { isEmpty: true },
      }),
    });
  });

  it('uses stored rarity to protect prestige when the tier has no known suffix', async () => {
    const tierId = 'custom';
    const { prisma, championStats } = fixture([
      placeholder(3, { tierId }), placeholder(4, { tierId, rarity: null }),
    ]);
    const custom = { ...source, tiers: [{ ...source.tiers[0], tierId }] };
    await importMcocGameStats(prisma, { champions: [custom] }, { write: true });
    expect(championStats.deleteMany).not.toHaveBeenCalled();
  });

  it('preserves rows containing static stats or ability IDs even without runtime data', async () => {
    const { prisma, championStats } = fixture([
      placeholder(2, { challengeRating: 140 }),
      placeholder(4, { baseAbilityIds: ['base'] }),
      placeholder(5, { sigAbilityIds: ['signature'] }),
      placeholder(6, { level: 1 }),
      placeholder(7, { armorRating: 0 }),
      placeholder(8, { specialDamageMultiplier: 1.2 }),
    ]);
    await importMcocGameStats(prisma, { champions: [source] }, { write: true });
    expect(championStats.deleteMany).not.toHaveBeenCalled();
  });
});

describe('manual game ID matches', () => {
  it('reports an existing conflicting ID on dry run', async () => {
    const { prisma } = fixture([], 'other_id');
    const data = { champions: [source] };
    expect(await importMcocGameStats(prisma, data)).toMatchObject({
      canWrite: false, matched: 0, gameIdsToSet: [],
      conflicts: ['brothervoodoo: Brother Voodoo -> Doctor Voodoo (matched champion already has gameId other_id)'],
    });
  });

  it('refuses to overwrite a conflicting ID or write any stats', async () => {
    const { prisma, champion, championStats } = fixture([], 'other_id');
    await expect(importMcocGameStats(prisma, { champions: [source] }, { write: true }))
      .rejects.toThrow('conflicting champions');
    expect(champion.update).not.toHaveBeenCalled();
    expect(championStats.upsert).not.toHaveBeenCalled();
    expect(championStats.deleteMany).not.toHaveBeenCalled();
  });

  it('still links an unassigned alias and gives an exact game ID precedence', async () => {
    const exact = { id: 2, name: 'Another name', shortName: 'AN', gameId: source.gameId };
    expect(matchGameChampionIdentity(source, [doctor, exact])).toEqual({
      status: 'matched', method: 'gameId', champion: exact,
    });
    const { prisma, champion, championStats } = fixture();
    const report = await importMcocGameStats(prisma, { champions: [source] }, { write: true });
    expect(report.methods).toEqual({ manual: 1 });
    expect(champion.update).toHaveBeenCalledWith({
      where: { id: doctor.id, AND: { gameId: null } }, data: { gameId: source.gameId },
    });
    expect(championStats.upsert.mock.calls[0][0]).toMatchObject({
      where: { tierId_rank: { tierId: 'brothervoodoo_t7', rank: 1 } },
      update: { championId: doctor.id, challengeRating: 130 },
      create: { championId: doctor.id, challengeRating: 130 },
    });
  });
});

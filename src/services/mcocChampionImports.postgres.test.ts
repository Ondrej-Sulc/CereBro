import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importMcocAbilityCurves, type GameAbilityCurvesFile } from './mcocAbilityCurvesImportService';
import { importMcocGameStats } from './mcocGameStatsImportService';
import { importMcocGameTags } from './mcocGameTagsImportService';

const connection = process.env.CHAMPION_IMPORT_TEST_DATABASE_URL;
const write = { write: true };
const alpha = { gameId: 'alpha', fullName: 'Alpha' };
const doctor = { gameId: 'doctor_old', fullName: 'Doctor Voodoo' };
const category = randomUUID();
const tier = { tierId: 'alpha_t7', rarity: 7, ranks: [{ rank: 1, challengeRating: 130 }] };
const validStats = { gameId: 'alpha', gameFullName: 'Alpha', gameShortName: 'A', tiers: [tier] };

describe.skipIf(!connection)('champion imports in PostgreSQL', () => {
  let db: PrismaClient;
  let alphaId: number;
  let doctorId: number;

  beforeAll(() => {
    const url = new URL(connection!);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.pathname !== '/cerebro_test_champion_imports' || url.search || url.hash) {
      throw new Error('Requires the disposable loopback cerebro_test_champion_imports database.');
    }
    db = new PrismaClient({ datasourceUrl: url.toString() });
  });
  afterAll(() => db?.$disconnect());

  beforeEach(async () => {
    // All three importers match against the entire catalog.
    expect(await db.champion.count()).toBe(0);
    const champions = await db.$transaction([alpha, doctor].map(({ gameId, fullName }) =>
      db.champion.create({ data: {
        gameId, name: fullName, shortName: fullName, class: 'MYSTIC',
        images: {}, fullAbilities: {}, obtainable: [],
      } })
    ));
    [alphaId, doctorId] = champions.map(c => c.id);
    return async () => {
      await db.champion.deleteMany({ where: { id: { in: [alphaId, doctorId] } } });
      await db.tag.deleteMany({ where: { category } });
    };
  });

  it('rejects a later missing curves array before applying an explicit clear', async () => {
    const curve = { kind: 'signature', formula: 'sig', params: {} };
    await db.championAbilityCurve.createMany({ data: [
      { ...curve, championId: alphaId, curveId: 'alpha:sig' },
      { ...curve, championId: doctorId, curveId: 'doctor:sig' },
    ] });
    const curves = () => db.championAbilityCurve.findMany({ orderBy: { curveId: 'asc' } });
    const before = await curves();
    const clear = { ...alpha, curves: [] };
    const malformed = { champions: [clear, doctor] } as GameAbilityCurvesFile;
    await expect(importMcocAbilityCurves(db, malformed, write)).rejects.toThrow(/champions\[1\]\.curves/);
    expect(await curves()).toEqual(before);

    await importMcocAbilityCurves(db, { champions: [clear] }, write);
    expect(await curves()).toEqual(before.filter(c => c.championId === doctorId));
  });

  it('keeps both champions’ original links when a later row mixes known and unknown tags', async () => {
    const original = await db.tag.create({ data: {
      name: 'Original', category, champions: { connect: [{ id: alphaId }, { id: doctorId }] },
    } });
    await expect(importMcocGameTags(db, {
      tags: { tags: { known: { name: 'Replacement', category_name: category } } },
      heroTiers: {},
      champions: {
        first: { id: alpha.gameId, full_name: alpha.fullName, champion_tags: ['known'] },
        last: { id: doctor.gameId, full_name: doctor.fullName, champion_tags: ['known', 'missing'] },
      },
    }, write)).rejects.toThrow(/unknown tag ID "missing"/);
    const links = await db.champion.findMany({ select: { tags: true } });
    expect(links).toEqual([{ tags: [original] }, { tags: [original] }]);
  });

  it('leaves empty imports alone and prunes only stale unbacked placeholders in a populated tier', async () => {
    const empty = {
      championId: alphaId, tierId: tier.tierId, rarity: 7, challengeRating: 0,
      baseAbilityIds: [], sigAbilityIds: [],
    };
    await db.championStats.createMany({ data: [
      { ...empty, rank: 2 },
      { ...empty, rank: 3, challengeRating: 150 },
      { ...empty, rank: 4, baseAbilityIds: ['base'] },
      { ...empty, rank: 5, sigAbilityIds: ['sig'] },
      { ...empty, rank: 6, rarity: null },
      { ...empty, rank: 2, tierId: 'alpha_t6', rarity: 6 },
      { ...empty, rank: 2, tierId: 'doctor_old_t7', championId: doctorId },
    ] });
    await db.championPrestige.create({ data: {
      championId: alphaId, rarity: 7, rank: 6, sig: 20, prestige: 12345,
    } });
    const stats = () => db.championStats.findMany({ orderBy: { id: 'asc' } });
    const before = await stats();
    await importMcocGameStats(db, { champions: [] }, write);
    expect(await stats()).toEqual(before);

    const partial = { ...validStats, tiers: [tier, { tierId: 'alpha_t6', ranks: [] }] };
    const report = await importMcocGameStats(db, { champions: [partial] }, write);
    expect(report.written).toMatchObject({ upsertedStats: 1, deletedStaleNullStats: 1 });
    expect(await stats()).toEqual([
      ...before.filter(row => row.tierId !== tier.tierId || row.rank !== 2),
      expect.objectContaining({ championId: alphaId, tierId: tier.tierId, rank: 1, challengeRating: 130 }),
    ]);
  });

  it('preserves omitted fields on a partial update of the same rank', async () => {
    const stored = await db.championStats.create({ data: {
      championId: alphaId, tierId: tier.tierId, rank: 1, challengeRating: 100,
      rarity: 7, rarityLabel: 'Seven star', level: 25, armorRating: 1200, attack: 975,
      baseAbilityIds: ['base'], sigAbilityIds: ['sig'],
    } });
    const partial = { ...validStats, tiers: [{ tierId: tier.tierId, ranks: tier.ranks }] };
    await importMcocGameStats(db, { champions: [partial] }, write);
    const stats = () => db.championStats.findUniqueOrThrow({ where: { id: stored.id } });
    expect(await stats()).toEqual({ ...stored, challengeRating: 130 });

    const clear = { ...partial, tiers: [{ ...tier, ranks: [{ ...tier.ranks[0], baseAbilityIds: [] }] }] };
    await importMcocGameStats(db, { champions: [clear] }, write);
    expect(await stats()).toEqual({ ...stored, challengeRating: 130, baseAbilityIds: [] });
  });

  it('refuses the whole stats write when a manual alias already has a different game ID', async () => {
    const alias = {
      gameId: 'brothervoodoo', gameFullName: 'Brother Voodoo', gameShortName: 'Brother',
      tiers: [{ ...tier, tierId: 'brothervoodoo_t7' }],
    };
    const data = { champions: [validStats, alias] };
    await expect(importMcocGameStats(db, data, write)).rejects.toThrow(/conflicting champions/);
    expect(await db.champion.findUniqueOrThrow({ where: { id: doctorId } })).toMatchObject({ gameId: doctor.gameId });
    expect(await db.championStats.count()).toBe(0);
  });
});

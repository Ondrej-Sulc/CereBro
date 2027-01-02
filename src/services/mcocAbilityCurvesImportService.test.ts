import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type GameAbilityCurvesFile,
  importMcocAbilityCurves,
  parseMcocAbilityCurvesJson,
} from './mcocAbilityCurvesImportService';

const alpha = { gameId: 'alpha', fullName: 'Alpha' };
const beta = { gameId: 'beta', fullName: 'Beta' };
const curve = {
  curveId: 'beta:power:legacy_log_power',
  sourceCurveId: 'legacy_log_power',
  kind: 'signature',
  formula: 'base + base * coefficient * ln(sig)',
  minSig: 0,
  maxSig: 99,
  params: { f2: 0.026, source: { secondaryCurve: null, ability: { chance: 0.6 } } },
};

function fixture() {
  const championAbilityCurve = {
    deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    upsert: vi.fn(),
  };
  const transaction = vi.fn(async (work) => work({ championAbilityCurve }));
  const prisma = {
    champion: {
      findMany: async () => [alpha, beta].map(({ gameId, fullName }, id) => ({
        id: id + 1, gameId, name: fullName, shortName: '',
      })),
    },
    $transaction: transaction,
  } as unknown as PrismaClient;
  return { prisma, transaction, ...championAbilityCurve };
}

describe('ability curve replacements', () => {
  it.each([
    [{ ...beta, curves: [curve] }, { ...beta, curves: [] }],
    [{ ...beta, curves: [curve, curve] }],
  ].map(champions => ({ champions })))('rejects duplicate replacement keys %# before deleting curves', async data => {
    const { prisma, transaction } = fixture();
    await expect(importMcocAbilityCurves(prisma, data, { write: true })).rejects.toThrow(/duplicate/i);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([undefined, null, '', {}, false])('rejects curves = %j in uploaded JSON', curves => {
    const text = JSON.stringify({ champions: [{ ...alpha, curves }] });
    expect(() => parseMcocAbilityCurvesJson(text)).toThrow(/champions\[0\]\.curves/);
  });

  it('rejects a missing curves array before replacing any matched champion', async () => {
    const { prisma, transaction } = fixture();
    const data = { champions: [{ ...alpha, curves: [] }, beta] } as GameAbilityCurvesFile;

    await expect(importMcocAbilityCurves(prisma, data, { write: true })).rejects.toThrow(/curves/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    { ...beta, gameId: ' ', curves: [] },
    { ...beta, fullName: {}, curves: [] },
    { ...beta, shortName: 1, curves: [] },
  ])('rejects malformed champion identity %# even on a direct dry run', async invalid => {
    const { prisma } = fixture();
    const data = { champions: [invalid] } as GameAbilityCurvesFile;
    await expect(importMcocAbilityCurves(prisma, data)).rejects.toThrow(/champions\[0\]/);
  });

  it.each([
    null,
    {},
    { ...curve, curveId: ' ' },
    { ...curve, sourceCurveId: null },
    { ...curve, kind: 'other' },
    { ...curve, formula: '' },
    { ...curve, params: null },
    { ...curve, params: [] },
    { ...curve, minSig: 0.5 },
    { ...curve, maxSig: '99' },
  ])('rejects malformed curve %# before writing the batch', async invalid => {
    const { prisma, transaction } = fixture();
    const data = { champions: [
      { ...alpha, curves: [] },
      { ...beta, curves: [curve, invalid] },
    ] } as GameAbilityCurvesFile;

    expect(() => parseMcocAbilityCurvesJson(JSON.stringify(data))).toThrow(/champions\[1\]\.curves\[1\]/);
    await expect(importMcocAbilityCurves(prisma, data, { write: true })).rejects.toThrow(/curves\[1\]/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('preserves exported curve data and honors an explicit empty replacement', async () => {
    const { prisma, deleteMany, upsert } = fixture();
    const file = {
      generatedAt: '2026-10-07T09:08:29Z',
      summary: { championsInFile: 3, championsWithCurves: 1 },
      champions: [{ ...alpha, curves: [] }, { ...beta, shortName: '', curves: [curve] }],
    };
    const parsed = parseMcocAbilityCurvesJson(JSON.stringify(file));
    expect(parsed).toEqual(file);

    const report = await importMcocAbilityCurves(prisma, parsed, { write: true });
    expect(report).toMatchObject({
      matched: 2, curveCount: 1, written: { deletedCurves: 4, upsertedCurves: 1 },
    });
    expect(deleteMany).toHaveBeenCalledWith({ where: { championId: 1, kind: 'signature' } });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ championId: 2, curveId: curve.curveId, params: curve.params }),
    }));
  });
});

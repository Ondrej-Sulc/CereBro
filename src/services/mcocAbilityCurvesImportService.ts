import { Prisma, PrismaClient } from '@prisma/client';
import { readImportJson, requireUniqueKeys, validateImport } from './mcocImportValidation';
import { z } from 'zod';
import { createGameChampionMatcher, MatchResult } from './mcocGameStatsImportService';

export type GameAbilityCurveRecord = {
  curveId: string;
  sourceCurveId: string;
  kind: string;
  formula: string;
  minSig?: number | null;
  maxSig?: number | null;
  params: unknown;
};

export type GameAbilityCurveChampion = {
  gameId: string;
  fullName: string;
  shortName?: string;
  curves: GameAbilityCurveRecord[];
};

export type GameAbilityCurvesFile = {
  generatedAt?: string;
  source?: unknown;
  summary?: {
    championsInFile?: number;
    championsWithCurves?: number;
    curveRefs?: number;
    missingComponents?: number;
    missingCurves?: number;
  };
  champions: GameAbilityCurveChampion[];
};

export type McocAbilityCurvesImportReport = {
  generatedAt: string;
  championCount: number;
  curveCount: number;
  matched: number;
  unmatched: string[];
  ambiguous: string[];
  conflicts: string[];
  canWrite: boolean;
  written?: {
    deletedCurves: number;
    upsertedCurves: number;
  };
};

const nonBlank = z.string().regex(/\S/);
const curveSchema = z.looseObject({
  curveId: nonBlank,
  sourceCurveId: nonBlank,
  // Replacement deletes signature curves, so no other kind can stand in for them.
  kind: z.literal('signature'),
  formula: nonBlank,
  minSig: z.int32().nullish(),
  maxSig: z.int32().nullish(),
  params: z.record(z.string(), z.json()),
});

const abilityCurvesSchema = z.looseObject({
  champions: z.array(z.looseObject({
    gameId: nonBlank,
    fullName: z.string(),
    shortName: z.string().optional(),
    curves: z.array(curveSchema),
  })),
});

function validateAbilityCurves(data: unknown): GameAbilityCurvesFile {
  const file = validateImport(abilityCurvesSchema, data, 'ability curves file');
  requireUniqueKeys(file.champions.map(c => c.gameId), 'game ID');
  return file;
}

export function parseMcocAbilityCurvesJson(text: string): GameAbilityCurvesFile {
  return validateAbilityCurves(readImportJson(text, 'ability curves file'));
}

function countCurves(data: GameAbilityCurvesFile) {
  return data.champions.reduce((count, champion) => count + champion.curves.length, 0);
}

function formatMatchIssue(champion: GameAbilityCurveChampion, reason: string) {
  return `${champion.gameId}: ${champion.fullName || champion.shortName || champion.gameId} (${reason})`;
}

function summarize(
  data: GameAbilityCurvesFile,
  matches: Map<string, MatchResult>
): McocAbilityCurvesImportReport {
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const conflicts: string[] = [];
  let matched = 0;

  for (const champion of data.champions) {
    const match = matches.get(champion.gameId);
    if (!match) continue;

    if (match.status === 'matched') {
      matched++;
    } else if (match.status === 'unmatched') {
      unmatched.push(formatMatchIssue(champion, match.reason));
    } else if (match.status === 'ambiguous') {
      ambiguous.push(formatMatchIssue(champion, match.reason));
    } else {
      conflicts.push(formatMatchIssue(champion, match.reason));
    }
  }

  return {
    generatedAt: data.generatedAt ?? 'unknown',
    championCount: data.champions.length,
    curveCount: countCurves(data),
    matched,
    unmatched,
    ambiguous,
    conflicts,
    canWrite: true,
  };
}

export async function importMcocAbilityCurves(
  prisma: PrismaClient,
  input: GameAbilityCurvesFile,
  options: { write?: boolean } = {}
): Promise<McocAbilityCurvesImportReport> {
  const data = validateAbilityCurves(input);
  const dbChampions = await prisma.champion.findMany({
    select: { id: true, name: true, shortName: true, gameId: true },
  });
  const matchChampion = createGameChampionMatcher(dbChampions);
  const matches = new Map<string, MatchResult>();

  for (const champion of data.champions) {
    matches.set(champion.gameId, matchChampion({
      gameId: champion.gameId,
      gameFullName: champion.fullName || champion.gameId,
      gameShortName: champion.shortName ?? '',
    }));
  }

  // Only matched champions participate in replacements. Unmatched and ambiguous
  // candidates may reference the same curve as a playable champion.
  const replacements = data.champions.filter(c => matches.get(c.gameId)?.status === 'matched');
  requireUniqueKeys(replacements.flatMap(c => c.curves.map(curve => curve.curveId)), 'curve ID');
  const report = summarize(data, matches);
  if (!options.write) return report;

  let deletedCurves = 0;
  let upsertedCurves = 0;

  for (const champion of data.champions) {
    const match = matches.get(champion.gameId);
    if (match?.status !== 'matched') continue;

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.championAbilityCurve.deleteMany({
        where: {
          championId: match.champion.id,
          kind: 'signature',
        },
      });
      deletedCurves += deleted.count;

      for (const curve of champion.curves) {
        await tx.championAbilityCurve.upsert({
          where: { curveId: curve.curveId },
          update: {
            championId: match.champion.id,
            kind: curve.kind,
            formula: curve.formula,
            params: curve.params as Prisma.InputJsonValue,
            minSig: curve.minSig ?? null,
            maxSig: curve.maxSig ?? null,
          },
          create: {
            championId: match.champion.id,
            curveId: curve.curveId,
            kind: curve.kind,
            formula: curve.formula,
            params: curve.params as Prisma.InputJsonValue,
            minSig: curve.minSig ?? null,
            maxSig: curve.maxSig ?? null,
          },
        });
        upsertedCurves++;
      }
    });
  }

  return {
    ...report,
    written: {
      deletedCurves,
      upsertedCurves,
    },
  };
}

import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ChampionImportError, readImportJson, requireUniqueKeys, validateImport } from './mcocImportValidation';
import { auditTeamRatings } from '../domain/team-rating-coverage';
import { normalizeChampionName } from '../utils/championHelper';

export type ChampionRecord = {
  id: number;
  name: string;
  shortName: string;
  gameId: string | null;
};

const optionalInt = z.int32().nullish();
const nonBlank = z.string().regex(/\S/);
const rankSchema = z.looseObject({
  rank: z.int32().positive(),
  level: optionalInt,
  challengeRating: z.int32(),
  health: optionalInt,
  attack: optionalInt,
  healthRating: optionalInt,
  attackRating: optionalInt,
  prestige: optionalInt,
  armorRating: optionalInt,
  armorPenetration: optionalInt,
  criticalRating: optionalInt,
  criticalResistance: optionalInt,
  criticalDamageRating: optionalInt,
  blockProficiency: optionalInt,
  blockPenetration: optionalInt,
  specialDamageMultiplier: z.number().nullish(),
  energyResistance: optionalInt,
  physicalResistance: optionalInt,
  baseAbilityIds: z.array(nonBlank).optional(),
  sigAbilityIds: z.array(nonBlank).optional(),
});

const tierSchema = z.looseObject({
  tierId: nonBlank,
  rarity: optionalInt,
  rarityLabel: z.string().nullish(),
  ranks: z.array(rankSchema),
});

const championSchema = z.looseObject({
  gameId: nonBlank,
  gameFullName: z.string(),
  gameShortName: z.string(),
  tiers: z.array(tierSchema),
});

const gameStatsSchema = z.looseObject({
  metadata: z.looseObject({
    schemaVersion: z.number().optional(),
    generatedAt: z.string().optional(),
  }).optional(),
  champions: z.array(championSchema),
});

export type GameRank = z.infer<typeof rankSchema>;
export type GameTier = z.infer<typeof tierSchema>;
export type GameChampion = z.infer<typeof championSchema>;
export type GameStatsFile = z.infer<typeof gameStatsSchema>;

export type MatchResult =
  | { status: 'matched'; champion: ChampionRecord; method: string }
  | { status: 'unmatched'; reason: string }
  | { status: 'ambiguous'; reason: string; candidates: ChampionRecord[] }
  | { status: 'conflict'; reason: string; champion: ChampionRecord };

export type McocGameStatsImportReport = {
  schemaVersion: number | string;
  generatedAt: string;
  championCount: number;
  tierCount: number;
  rankCount: number;
  matched: number;
  methods: Record<string, number>;
  unmatched: string[];
  ambiguous: string[];
  conflicts: string[];
  gameIdsToSet: string[];
  nameMismatches: string[];
  teamRatingWarnings: string[];
  prestigeDeltas: Record<string, number>;
  canWrite: boolean;
  written?: {
    updatedChampions: number;
    upsertedStats: number;
    deletedStaleNullStats: number;
  };
};

const manualGameIdToChampionName: Record<string, string> = {
  aegon: 'Aegon',
  abomination: 'Abomination',
  antman: 'Ant-Man',
  blackpanther: 'Black Panther',
  blackwidow: 'Black Widow',
  captainamerica: 'Captain America',
  captainmarvel_movie: 'Captain Marvel',
  deadpool: 'Deadpool',
  groot_king: 'King Groot',
  guillotine: 'Guillotine',
  hulk: 'Hulk',
  ironfist: 'Iron Fist',
  ironman: 'Iron Man',
  magneto: 'Magneto',
  msmarvel: 'Ms. Marvel',
  scarletwitch_current: 'Scarlet Witch',
  shehulk: 'She-Hulk',
  storm: 'Storm',
  thor: 'Thor',
  ultron_prime: 'Ultron',
  vision: 'Vision',
  brothervoodoo: 'Doctor Voodoo',
};

const SUFFIX_RARITY: Record<string, number> = {
  un: 2,
  rar: 3,
  ep: 4,
  leg: 5,
  t6: 6,
  t7: 7,
  mls: 1,
};

function validateGameStats(data: unknown): GameStatsFile {
  const file = validateImport(gameStatsSchema, data, 'game stats file');
  requireUniqueKeys(file.champions.map(c => c.gameId), 'game ID');
  const tiers = file.champions.flatMap(c => c.tiers);
  requireUniqueKeys(tiers.map(tier => tier.tierId), 'tier ID');
  for (const tier of tiers) {
    requireUniqueKeys(tier.ranks.map(r => r.rank), `rank in ${tier.tierId}`);
  }
  return file;
}

export function parseMcocGameStatsJson(text: string): GameStatsFile {
  return validateGameStats(readImportJson(text, 'game stats file'));
}

function strictNameKey(name: string): string {
  return normalizeChampionName(name);
}

function looseNameKey(name: string): string {
  return normalizeChampionName(
    name
      .normalize('NFKD')
      .replace(/[Ææ]/g, 'ae')
      .replace(/[’`]/g, "'")
  );
}

function addIndex(
  index: Map<string, ChampionRecord[]>,
  key: string,
  champion: ChampionRecord
) {
  if (!key) return;
  const existing = index.get(key) ?? [];
  if (existing.some(candidate => candidate.id === champion.id)) return;
  existing.push(champion);
  index.set(key, existing);
}

function pickIndexed(
  index: Map<string, ChampionRecord[]>,
  key: string,
  method: string,
  gameId: string
): MatchResult | null {
  const candidates = index.get(key);
  if (!candidates?.length) return null;
  if (candidates.length > 1) {
    return {
      status: 'ambiguous',
      reason: `${method} matched ${candidates.length} champions`,
      candidates: [...candidates],
    };
  }
  const [champion] = candidates;
  if (champion.gameId !== null && champion.gameId !== gameId) {
    return {
      status: 'conflict',
      reason: `matched champion already has gameId ${champion.gameId}`,
      champion,
    };
  }
  return { status: 'matched', champion, method };
}

function buildIndexes(champions: ChampionRecord[]) {
  const byGameId = new Map<string, ChampionRecord>();
  const byCanonicalName = new Map<string, ChampionRecord[]>();
  const byStrictName = new Map<string, ChampionRecord[]>();
  const byLooseName = new Map<string, ChampionRecord[]>();

  for (const champion of champions) {
    if (champion.gameId) byGameId.set(champion.gameId, champion);
    addIndex(byCanonicalName, strictNameKey(champion.name), champion);
    addIndex(byStrictName, strictNameKey(champion.name), champion);
    addIndex(byStrictName, strictNameKey(champion.shortName), champion);
    addIndex(byLooseName, looseNameKey(champion.name), champion);
    addIndex(byLooseName, looseNameKey(champion.shortName), champion);
  }

  return { byGameId, byCanonicalName, byStrictName, byLooseName };
}

type GameChampionIdentity = { gameId: string; gameFullName: string; gameShortName?: string };

function matchChampion(
  gameChampion: Required<GameChampionIdentity>,
  indexes: ReturnType<typeof buildIndexes>
): MatchResult {
  const existingGameId = indexes.byGameId.get(gameChampion.gameId);
  if (existingGameId) {
    return { status: 'matched', champion: existingGameId, method: 'gameId' };
  }

  const manualName = manualGameIdToChampionName[gameChampion.gameId];
  if (manualName) {
    const manualMatch = pickIndexed(indexes.byCanonicalName, strictNameKey(manualName), 'manual', gameChampion.gameId);
    if (manualMatch) return manualMatch;
  }

  const candidateKeys = [
    strictNameKey(gameChampion.gameFullName),
    strictNameKey(gameChampion.gameShortName),
    looseNameKey(gameChampion.gameFullName),
    looseNameKey(gameChampion.gameShortName),
  ];

  for (const key of candidateKeys) {
    const match =
      pickIndexed(indexes.byStrictName, key, 'name', gameChampion.gameId) ??
      pickIndexed(indexes.byLooseName, key, 'looseName', gameChampion.gameId);
    if (match) return match;
  }

  return { status: 'unmatched', reason: 'no gameId/name/shortName match' };
}

export function createGameChampionMatcher(champions: ChampionRecord[]) {
  // Keep the indexes local to this import and skip building them for empty inputs.
  let indexes: ReturnType<typeof buildIndexes> | undefined;
  return (gameChampion: GameChampionIdentity): MatchResult => {
    indexes ??= buildIndexes(champions);
    return matchChampion({
      gameId: gameChampion.gameId,
      gameFullName: gameChampion.gameFullName,
      gameShortName: gameChampion.gameShortName ?? '',
    }, indexes);
  };
}

export function matchGameChampionIdentity(
  gameChampion: GameChampionIdentity,
  champions: ChampionRecord[]
): MatchResult {
  return createGameChampionMatcher(champions)(gameChampion);
}

function countRows(data: GameStatsFile) {
  let tierCount = 0;
  let rankCount = 0;
  for (const champion of data.champions) {
    tierCount += champion.tiers.length;
    for (const tier of champion.tiers) {
      rankCount += tier.ranks.length;
    }
  }
  return { championCount: data.champions.length, tierCount, rankCount };
}

function summarizeReport(
  data: GameStatsFile,
  matches: Map<string, MatchResult>,
  catalog: Parameters<typeof auditTeamRatings>[0]
): McocGameStatsImportReport {
  const counts = countRows(data);
  const methodCounts = new Map<string, number>();
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const conflicts: string[] = [];
  const gameIdsToSet: string[] = [];
  const nameMismatches: string[] = [];
  const prestigeDeltas = new Map<number, number>();

  for (const champion of data.champions) {
    const match = matches.get(champion.gameId);
    if (!match) continue;

    if (match.status === 'matched') {
      methodCounts.set(match.method, (methodCounts.get(match.method) ?? 0) + 1);
      if (match.champion.gameId === null && champion.tiers.some(tier => tier.ranks.length > 0)) {
        gameIdsToSet.push(`${champion.gameId} -> ${match.champion.name}`);
      }

      const gameNameKey = looseNameKey(champion.gameFullName || champion.gameShortName);
      const dbNameKey = looseNameKey(match.champion.name);
      const dbShortKey = looseNameKey(match.champion.shortName);
      if (gameNameKey && gameNameKey !== dbNameKey && gameNameKey !== dbShortKey) {
        nameMismatches.push(
          `${champion.gameId}: game="${champion.gameFullName}" db="${match.champion.name}" (${match.champion.shortName})`
        );
      }
    } else if (match.status === 'unmatched') {
      unmatched.push(`${champion.gameId}: ${champion.gameFullName} (${match.reason})`);
    } else if (match.status === 'ambiguous') {
      ambiguous.push(
        `${champion.gameId}: ${champion.gameFullName} -> ${match.candidates.map(c => c.name).join(', ')}`
      );
    } else {
      conflicts.push(
        `${champion.gameId}: ${champion.gameFullName} -> ${match.champion.name} (${match.reason})`
      );
    }

    for (const tier of champion.tiers) {
      for (const rank of tier.ranks) {
        if (
          typeof rank.healthRating === 'number' &&
          typeof rank.attackRating === 'number' &&
          typeof rank.prestige === 'number'
        ) {
          const delta = rank.healthRating + rank.attackRating - rank.prestige;
          prestigeDeltas.set(delta, (prestigeDeltas.get(delta) ?? 0) + 1);
        }
      }
    }
  }

  return {
    ...counts,
    schemaVersion: data.metadata?.schemaVersion ?? 'unknown',
    generatedAt: data.metadata?.generatedAt ?? 'unknown',
    methods: Object.fromEntries([...methodCounts.entries()].sort()),
    matched: [...matches.values()].filter(match => match.status === 'matched').length,
    unmatched,
    ambiguous,
    conflicts,
    gameIdsToSet,
    nameMismatches,
    teamRatingWarnings: auditTeamRatings(catalog, data),
    prestigeDeltas: Object.fromEntries([...prestigeDeltas.entries()].sort((a, b) => a[0] - b[0])),
    canWrite: ambiguous.length === 0 && conflicts.length === 0,
  };
}

// Static rank data can be useful even when all runtime captures are missing.
const emptyRank = {
  level: null,
  challengeRating: 0,
  health: null,
  attack: null,
  healthRating: null,
  attackRating: null,
  prestige: null,
  armorRating: null,
  armorPenetration: null,
  criticalRating: null,
  criticalResistance: null,
  criticalDamageRating: null,
  blockProficiency: null,
  blockPenetration: null,
  specialDamageMultiplier: null,
  energyResistance: null,
  physicalResistance: null,
  baseAbilityIds: { isEmpty: true },
  sigAbilityIds: { isEmpty: true },
};

async function writeImport(
  prisma: PrismaClient,
  data: GameStatsFile,
  matches: Map<string, MatchResult>
) {
  let updatedChampions = 0;
  let upsertedStats = 0;
  const importedKeys = new Set<string>();
  const importedTierOwners = new Map<string, number>();

  for (const gameChampion of data.champions) {
    const match = matches.get(gameChampion.gameId);
    if (match?.status !== 'matched' || !gameChampion.tiers.some(tier => tier.ranks.length > 0)) continue;

    if (match.champion.gameId === null) {
      await prisma.champion.update({
        where: { id: match.champion.id, AND: { gameId: null } },
        data: { gameId: gameChampion.gameId },
      });
      updatedChampions++;
    }

    for (const tier of gameChampion.tiers) {
      if (!tier.ranks.length) continue;
      importedTierOwners.set(tier.tierId, match.champion.id);
      for (const rank of tier.ranks) {
        importedKeys.add(`${tier.tierId}:${rank.rank}`);
        await prisma.championStats.upsert({
          where: {
            tierId_rank: {
              tierId: tier.tierId,
              rank: rank.rank,
            },
          },
          // Preserve omitted fields from earlier imports. Explicit empty lists still clear IDs.
          update: {
            championId: match.champion.id,
            rarity: tier.rarity,
            rarityLabel: tier.rarityLabel,
            level: rank.level,
            challengeRating: rank.challengeRating,
            health: rank.health ?? undefined,
            attack: rank.attack ?? undefined,
            healthRating: rank.healthRating ?? undefined,
            attackRating: rank.attackRating ?? undefined,
            prestige: rank.prestige ?? undefined,
            armorRating: rank.armorRating,
            armorPenetration: rank.armorPenetration,
            criticalRating: rank.criticalRating,
            criticalResistance: rank.criticalResistance,
            criticalDamageRating: rank.criticalDamageRating,
            blockProficiency: rank.blockProficiency,
            blockPenetration: rank.blockPenetration,
            specialDamageMultiplier: rank.specialDamageMultiplier,
            energyResistance: rank.energyResistance,
            physicalResistance: rank.physicalResistance,
            baseAbilityIds: rank.baseAbilityIds,
            sigAbilityIds: rank.sigAbilityIds,
          },
          create: {
            championId: match.champion.id,
            tierId: tier.tierId,
            rarity: tier.rarity ?? null,
            rarityLabel: tier.rarityLabel ?? null,
            rank: rank.rank,
            level: rank.level ?? null,
            challengeRating: rank.challengeRating,
            health: rank.health ?? null,
            attack: rank.attack ?? null,
            healthRating: rank.healthRating ?? null,
            attackRating: rank.attackRating ?? null,
            prestige: rank.prestige ?? null,
            armorRating: rank.armorRating ?? null,
            armorPenetration: rank.armorPenetration ?? null,
            criticalRating: rank.criticalRating ?? null,
            criticalResistance: rank.criticalResistance ?? null,
            criticalDamageRating: rank.criticalDamageRating ?? null,
            blockProficiency: rank.blockProficiency ?? null,
            blockPenetration: rank.blockPenetration ?? null,
            specialDamageMultiplier: rank.specialDamageMultiplier ?? null,
            energyResistance: rank.energyResistance ?? null,
            physicalResistance: rank.physicalResistance ?? null,
            baseAbilityIds: rank.baseAbilityIds ?? [],
            sigAbilityIds: rank.sigAbilityIds ?? [],
          },
        });
        upsertedStats++;
      }
    }
  }

  const deletedStaleNullStats = await pruneEmptyRanks(prisma, importedTierOwners, importedKeys);
  return { updatedChampions, upsertedStats, deletedStaleNullStats };
}

async function pruneEmptyRanks(
  prisma: PrismaClient,
  importedTierOwners: Map<string, number>,
  importedKeys: Set<string>
) {
  if (!importedTierOwners.size) return 0;

  const emptyRows = await prisma.championStats.findMany({
    where: {
      ...emptyRank,
      tierId: { in: [...importedTierOwners.keys()] },
    },
    select: { id: true, championId: true, tierId: true, rank: true, rarity: true },
  });
  const staleNullRows = emptyRows.filter(row =>
    importedTierOwners.get(row.tierId) === row.championId &&
    !importedKeys.has(`${row.tierId}:${row.rank}`)
  );
  if (!staleNullRows.length) return 0;

  const staleChampionIds = [...new Set(staleNullRows.map(row => row.championId))];
  const prestigeRows = await prisma.championPrestige.findMany({
    where: { championId: { in: staleChampionIds } },
    select: { championId: true, rarity: true, rank: true },
  });
  const prestigeKeys = new Set(
    prestigeRows.map(row => `${row.championId}:${row.rarity}:${row.rank}`)
  );
  const staleRows = staleNullRows.filter(row => {
    const raritySuffix = row.tierId.match(/_(un|rar|ep|leg|t6|t7|mls)$/)?.[1];
    const suffixRarity = raritySuffix ? SUFFIX_RARITY[raritySuffix] : null;
    if (row.rarity != null && suffixRarity != null && row.rarity !== suffixRarity) return false;
    const rarity = row.rarity ?? suffixRarity;
    return rarity != null && !prestigeKeys.has(`${row.championId}:${rarity}:${row.rank}`);
  });

  // Recheck identity and emptiness in case another import changed a candidate.
  let deleted = 0;
  for (let index = 0; index < staleRows.length; index += 100) {
    const result = await prisma.championStats.deleteMany({
      where: { ...emptyRank, OR: staleRows.slice(index, index + 100) },
    });
    deleted += result.count;
  }
  return deleted;
}

export async function importMcocGameStats(
  prisma: PrismaClient,
  input: GameStatsFile,
  options: { write?: boolean } = {}
): Promise<McocGameStatsImportReport> {
  const data = validateGameStats(input);
  const champions = await prisma.champion.findMany({
    select: { id: true, name: true, shortName: true, gameId: true, isPlayable: true, obtainable: true },
  });
  const indexes = buildIndexes(champions);
  const matches = new Map<string, MatchResult>();

  for (const champion of data.champions) {
    matches.set(champion.gameId, matchChampion(champion, indexes));
  }

  const report = summarizeReport(data, matches, champions);

  if (!options.write) return report;

  if (!report.canWrite) {
    throw new ChampionImportError('Refusing to write while ambiguous or conflicting champions remain.');
  }

  report.written = await writeImport(prisma, data, matches);
  return report;
}

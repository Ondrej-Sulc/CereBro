import { z } from "zod";
import type { PlanSourceRef } from "../explorer-planning/route-types";
import { RUN_REVIVES_MAX, RUN_TITLE_MAX, type RunErrorCode, type RunProgress } from "./types";

export class RunError extends Error {
  constructor(public readonly code: RunErrorCode, message: string) {
    super(message);
  }
}

export function unavailable(): never {
  throw new RunError("unavailable", "This plan is unavailable.");
}

export function conflict(): never {
  throw new RunError("conflict", "This plan has changed. Reopen it before saving.");
}

const positiveId = z.number().int().positive().max(2147483647);
const reserved = new Set(["__proto__", "constructor", "prototype"]);
const safeKey = z.string().min(1).max(512)
  .refine(value => !reserved.has(value) && !/[\p{Cc}]/u.test(value));
export const runIdSchema = safeKey.max(180);
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const refSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("quest"), questId: safeKey }),
  z.strictObject({ kind: z.literal("tower"), towerId: safeKey, blockNumber: positiveId }),
]);

export function sameSource(a: PlanSourceRef, b: PlanSourceRef) {
  return a.kind === "quest"
    ? b.kind === "quest" && a.questId === b.questId
    : b.kind === "tower" && a.towerId === b.towerId && a.blockNumber === b.blockNumber;
}

const rarity = z.number().int().min(1).max(7);
const pick = z.strictObject({ championId: positiveId, stars: rarity.nullable() });
const selection = z.strictObject({
  counter: pick.nullable(),
  prefight: pick.nullable(),
  revivesUsed: z.number().int().min(0).max(RUN_REVIVES_MAX),
});

// No inherited properties or prototype names in a set of client-provided junctions or picks.
function entries<T extends z.ZodType>(value: T) {
  return z.custom<Record<string, unknown>>(input =>
    typeof input === "object" && input !== null && !Array.isArray(input) &&
    (Object.getPrototypeOf(input) === Object.prototype || Object.getPrototypeOf(input) === null) &&
    Object.keys(input).every(key => !reserved.has(key))
  ).pipe(z.record(safeKey, value));
}

const progress = {
  choices: entries(safeKey),
  inactiveChoices: entries(safeKey),
  selections: entries(selection),
  synergyChampionIds: z.array(positiveId).max(1000)
    .refine(ids => new Set(ids).size === ids.length),
  synergyStars: entries(rarity).optional(),
};

/** Only the route and champion IDs used by the owner list. */
export const previewSchema = z.object({
  choices: progress.choices,
  ruleDigest: z.string().regex(/^[a-f0-9]{64}$/),
  assignments: entries(z.tuple([positiveId.nullable(), positiveId.nullable()])),
  synergies: progress.synergyChampionIds,
});

const content = {
  ...progress,
  inactiveChoices: progress.inactiveChoices.default({}),
  ref: refSchema,
  sourceVersion: safeKey,
  scopeKey: safeKey,
  title: z.string().trim().min(1).max(RUN_TITLE_MAX).refine(value => !/[\p{Cc}]/u.test(value)),
};

const revision = positiveId.max(2147483646);

export const saveSchema = z.strictObject({
  ...content,
  profileId: runIdSchema,
  id: runIdSchema.optional(),
  revision: revision.optional(),
  createKey: z.uuidv4().transform(value => value.toLowerCase()).optional(),
  copyOf: z.strictObject({ id: runIdSchema, revision }).optional(),
}).refine(value => value.id
  ? value.revision !== undefined && !value.createKey && !value.copyOf
  : value.revision === undefined && !!value.createKey);

export const revokeSchema = z.strictObject({ id: runIdSchema, revision });
export const sharingSchema = revokeSchema.extend({ shared: z.boolean() });

export const importSchema = z.strictObject({
  ...content,
  playerId: runIdSchema,
  importedFromId: runIdSchema,
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
});

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new RunError("invalid", "Check the plan name, route, assignments and revive counts.");
  return result.data;
}

// Browser drafts have no digest. The server requires its own digest when
// reopening a persisted run for editing or sharing, never for owner recovery.
const storedState = z.strictObject({
  version: z.literal(1), ...progress, ruleDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  createDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

/** Persist a projection, never the incoming action object or a copy of the game map. */
export function encodeState({ choices, inactiveChoices, selections, synergyChampionIds, synergyStars }: RunProgress) {
  return { version: 1, choices, inactiveChoices, selections, synergyChampionIds, ...(synergyStars && { synergyStars }) };
}

export function decodeState(input: unknown): RunProgress {
  const result = storedState.safeParse(input);
  if (!result.success) unavailable();
  const { choices, inactiveChoices, selections, synergyChampionIds, synergyStars } = result.data;
  return { choices, inactiveChoices, selections, synergyChampionIds, ...(synergyStars && { synergyStars }) };
}

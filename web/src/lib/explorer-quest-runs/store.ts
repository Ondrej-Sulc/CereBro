import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Prisma, PrismaClient } from "@prisma/client";
import { enforcedRules, findPlanGuide } from "../explorer-planning/guide-rules";
import type { PlanGuide } from "../explorer-planning/guide-types";
import { loadBoundPlanGuides } from "../explorer-planning/guides";
import { getLegacyBinding, type LegacyBinding } from "../explorer-planning/legacy-bindings";
import { legacyPlayerSelect, projectLegacyRun } from "../explorer-planning/legacy-progress";
import type { PlanSourceRef } from "../explorer-planning/route-types";
import { loadPlanSource } from "../explorer-planning/source";
import { getRunChampions } from "./catalog";
import {
  checkedState, currentGuide, editableRun, hasOriginalIdentity, originalVisible, personalProgress, readCurrentRun,
  newShareToken, runSelect, verifyCurrentSource, verifyPinnedRoute,
} from "./records";
import {
  conflict, encodeState, importSchema, parseInput, RunError, sameSource, saveSchema, sharingSchema, unavailable,
} from "./state";
import type { ExplorerRun, ImportRunInput, SaveRunInput, SetRunSharedInput } from "./types";
import { assignmentChampionIds, validateRunProgress } from "./validation";

/** A retry identifies a draft, never just a matching title or route. Canonicalize
 * dictionary order, preserving the exact submitted picks and copy provenance. */
function creationRequest(playerId: string, key: string, input: SaveRunInput) {
  const id = "run_" + createHash("sha256").update(JSON.stringify([playerId, key])).digest("base64url");
  const canonical = JSON.stringify(input, (_name, value) => {
    if (!value || Array.isArray(value) || typeof value !== "object") return value;
    return Object.fromEntries(Object.keys(value).sort().map(field => [field, value[field]]));
  });
  return { id, digest: createHash("sha256").update(canonical).digest("hex") };
}

async function getSource(ref: PlanSourceRef, version: string) {
  const source = await loadPlanSource(ref);
  if (!source || !sameSource(ref, source.ref)) unavailable();
  if (source.version !== version) {
    throw new RunError("stale", "The map has changed. Reopen it before saving.");
  }
  return source;
}

/** All updates, including sharing, use a compare-and-swap on this exact profile + revision. */
async function updateRun(
  tx: Prisma.TransactionClient,
  where: { id: string; playerId: string; revision: number },
  data: { title: string; state: Prisma.InputJsonValue } | { shareToken: string | null },
) {
  const result = await tx.explorerQuestRun.updateMany({
    where, data: { ...data, revision: { increment: 1 } },
  });
  if (result.count !== 1) conflict();
  const row = await tx.explorerQuestRun.findUniqueOrThrow({ where: { id: where.id }, select: runSelect });
  if ("shareToken" in data && data.shareToken === null) return { ...personalProgress(row), shareToken: null };
  return editableRun(row);
}

export async function saveRun(db: PrismaClient, playerId: string, value: SaveRunInput): Promise<ExplorerRun> {
  const input = parseInput(saveSchema, value);
  if (input.profileId !== playerId) throw new RunError("profile", "Your active profile changed. Reopen this plan.");
  const source = await getSource(input.ref, input.sourceVersion);
  return db.$transaction(async tx => {
    const request = input.createKey && creationRequest(playerId, input.createKey, input);
    if (request) {
      // Serialize simultaneous first saves, including when the row does not yet exist.
      // Never update a successful first save in response to a retry.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${request.id}, 0))`;
      const saved = await tx.explorerQuestRun.findUnique({ where: { id: request.id }, select: runSelect });
      if (saved) {
        const state = saved.state;
        if (saved.playerId !== playerId) unavailable();
        if (saved.revision !== 1 || saved.shareToken || saved.importedFromId ||
            saved.title !== input.title || saved.scopeKey !== input.scopeKey ||
            saved.sourceKey !== source.key || saved.sourceVersion !== input.sourceVersion || !state ||
            typeof state !== "object" || Array.isArray(state) || state.createDigest !== request.digest) {
          throw new RunError("conflict", "This draft was already saved. Check My Plans before trying again.");
        }
        return readCurrentRun(tx, source, saved, false);
      }
    }
    const baselineId = input.id ?? input.copyOf?.id;
    if (input.copyOf) {
      // Copying must not bump or race the source revision. Hold it stable until
      // the new private row has passed the same validation as an in-place edit.
      await tx.$queryRaw`SELECT id FROM "ExplorerQuestRun"
        WHERE id = ${input.copyOf.id} AND "playerId" = ${playerId} FOR SHARE`;
    }
    const row = baselineId ? await tx.explorerQuestRun.findUnique({
      where: { id: baselineId, playerId }, select: runSelect,
    }) : null;
    if (baselineId && (!row || row.scopeKey !== input.scopeKey)) unavailable();
    if (row && row.revision !== (input.revision ?? input.copyOf?.revision)) conflict();
    const previous = row ? verifyCurrentSource(source, row) : undefined;
    const guide = await currentGuide(tx, source, input.scopeKey, row?.importedFrom, row?.sourceDigest);
    if (row && previous) verifyPinnedRoute(source, guide, previous, row);
    const champions = await getRunChampions(tx, playerId, assignmentChampionIds(input));
    const state = checkedState(source, guide, input, champions, previous, { recheckEligibility: !!input.copyOf });
    if (row && input.id) {
      return updateRun(tx, { id: row.id, playerId, revision: row.revision }, { state, title: input.title });
    }
    if (!request) unavailable();

    return editableRun(await tx.explorerQuestRun.create({
      data: {
        id: request.id, title: input.title, state: { ...state, createDigest: request.digest },
        playerId, sourceKey: source.key, sourceRef: source.ref,
        sourceVersion: source.version, scopeKey: input.scopeKey,
      },
      select: runSelect,
    }));
  });
}

export async function setRunShared(db: PrismaClient, playerId: string, value: SetRunSharedInput): Promise<ExplorerRun> {
  const input = parseInput(sharingSchema, value);
  const row = await db.explorerQuestRun.findUnique({ where: { id: input.id, playerId }, select: runSelect });
  if (!row || !hasOriginalIdentity(row)) unavailable();
  if (row.revision !== input.revision) conflict();
  // Disable sharing even after a release changes the map or an editor archives the guide.
  const run = input.shared ? editableRun(row) : null;
  const source = run ? await getSource(run.ref, run.sourceVersion) : null;
  return db.$transaction(async tx => {
    if (run && source) {
      const guide = await currentGuide(tx, source, run.scopeKey, row.importedFrom, row.sourceDigest);
      verifyPinnedRoute(source, guide, run, row);
      const champions = await getRunChampions(tx, playerId, assignmentChampionIds(run));
      validateRunProgress(source, guide, run, champions, run, { recheckEligibility: true });
    }
    return updateRun(tx, { id: row.id, playerId, revision: row.revision }, {
      shareToken: input.shared ? row.shareToken ?? newShareToken("direct") : null,
    });
  });
}

/** Reproject the original under the same lock as the write. A matching digest alone
 * cannot prove that a supplied pick still targets its original occurrence. */
async function prepareImport(
  tx: Prisma.TransactionClient,
  value: ImportRunInput,
  guides?: PlanGuide[],
  reviewedBinding?: LegacyBinding,
) {
  const input = parseInput(importSchema, value);
  const original = await tx.playerQuestPlan.findUnique({
    where: { id: input.importedFromId, playerId: input.playerId },
    select: { ...legacyPlayerSelect, createdAt: true, updatedAt: true },
  });
  if (!original || !originalVisible(original, input.playerId, input.scopeKey)) unavailable();
  const source = await getSource(input.ref, input.sourceVersion);
  const binding = reviewedBinding ?? getLegacyBinding(source);
  if (!binding || binding.questPlanId !== original.questPlanId) unavailable();
  // The earlier projection can predate an edit to a required-tag relation.
  // Reload all eligibility under the lock, even with an explicit fixture binding.
  const bound = await loadBoundPlanGuides(source, binding, tx);
  const guide = bound && findPlanGuide(bound, input.scopeKey);
  if (!guide || guide.demo) unavailable();
  if (guides) {
    const projected = findPlanGuide(guides, input.scopeKey);
    if (!projected || projected.demo || enforcedRules(projected) !== enforcedRules(guide)) {
      throw new RunError("stale", "The guide changed before the plan could be imported.");
    }
  }

  const baseline = parseInput(importSchema, projectLegacyRun(source, binding, original, guide));
  if (baseline.sourceDigest !== input.sourceDigest || !isDeepStrictEqual(encodeState(input), encodeState(baseline))) {
    throw new RunError("invalid", "The imported assignments do not match the original plan.");
  }
  const catalog = await getRunChampions(tx, input.playerId, assignmentChampionIds(input));
  const state = checkedState(source, guide, input, catalog, input, { recheckEligibility: true });
  const existing = await tx.explorerQuestRun.findUnique({
    where: { importedFromId: original.id },
    select: { id: true, playerId: true, scopeKey: true, sourceVersion: true, sourceKey: true, sourceDigest: true },
  });
  if (existing && (existing.playerId !== input.playerId || existing.sourceKey !== source.key ||
      existing.sourceVersion !== source.version || existing.scopeKey !== input.scopeKey ||
      existing.sourceDigest !== input.sourceDigest)) conflict();
  return { existing, input, original, source, state };
}

/** For the read-only migration report. Neither helper is exposed as a Server Action. */
export async function validateExplorerRunImport(
  tx: Prisma.TransactionClient, input: ImportRunInput, guides?: PlanGuide[], binding?: LegacyBinding,
) {
  await prepareImport(tx, input, guides, binding);
}

export async function importExplorerRun(
  tx: Prisma.TransactionClient, value: ImportRunInput, guides?: PlanGuide[], binding?: LegacyBinding,
) {
  const parsed = parseInput(importSchema, value);
  // Match the port and destructive-definition guards. A cascade must not
  // delete encounter or route-choice rows while we verify their projection.
  const [quest] = await tx.$queryRaw<{ id: string }[]>`SELECT q.id FROM "QuestPlan" q
    JOIN "PlayerQuestPlan" p ON p."questPlanId" = q.id
    WHERE p.id = ${parsed.importedFromId} AND p."playerId" = ${parsed.playerId} FOR UPDATE OF q`;
  if (!quest) unavailable();
  const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PlayerQuestPlan"
    WHERE id = ${parsed.importedFromId} AND "playerId" = ${parsed.playerId}
    AND "questPlanId" = ${quest.id} FOR UPDATE`;
  if (!locked) unavailable();
  const { existing, input, original, source, state } = await prepareImport(tx, parsed, guides, binding);
  if (existing) return { id: existing.id, created: false };
  const created = await tx.explorerQuestRun.create({
    data: {
      playerId: input.playerId, sourceKey: source.key, sourceRef: source.ref, sourceVersion: source.version,
      title: input.title, scopeKey: input.scopeKey, state,
      importedFromId: original.id, sourceDigest: input.sourceDigest,
      // The old Share action only issued base-plan links. A visible quest or featured
      // player is not evidence that an objective was shared. Revocation blocks both URLs.
      shareToken: original.scopeKey === "base" ? newShareToken("legacy") : null,
      createdAt: original.createdAt, updatedAt: original.updatedAt,
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

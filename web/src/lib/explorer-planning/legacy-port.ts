import type { Prisma, PrismaClient } from "@prisma/client";
import { RunError } from "../explorer-quest-runs/state";
import { importExplorerRun, validateExplorerRunImport } from "../explorer-quest-runs/store";
import { findPlanGuide, hasSwapModeConflict } from "./guide-rules";
import { loadBoundPlanGuides } from "./guides";
import {
  createLegacyBindingTemplate, getLegacyBinding, reviewedLegacyBindings, type LegacyBindingEntry,
} from "./legacy-bindings";
import {
  legacyDefinitionSelect, legacyPlayerSelect, LegacyPortError, projectLegacyRun,
} from "./legacy-progress";
import type { PlanSourceRef } from "./route-types";
import { loadPlanSource } from "./source";

type PortCommand = { mode: "preview" | "apply" } | { mode: "template"; questPlanId: string; ref: PlanSourceRef };

export function parsePortCommand(args: string[]): PortCommand | null {
  if (!args.length || (args.length === 1 && args[0] === "--dry-run")) return { mode: "preview" };
  if (args.length === 1 && args[0] === "--apply") return { mode: "apply" };
  const [action, questPlanId, kind, id, flag, value] = args;
  if (action !== "--template" || !questPlanId || !id || questPlanId.startsWith("-") || id.startsWith("-")) return null;
  if (args.length === 4 && kind === "--quest") return { mode: "template", questPlanId, ref: { kind: "quest", questId: id } };
  if (args.length === 6 && kind === "--tower" && flag === "--block" &&
      /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))) {
    return { mode: "template", questPlanId, ref: { kind: "tower", towerId: id, blockNumber: Number(value) } };
  }
  return null;
}

const testDatabase = /^explorer_port_test(?:_[a-z0-9_]+)?$/;

/** Never consult DATABASE_URL, allow connection overrides, or log the supplied URL. */
export function localPortUrl(raw: string | undefined): string | null {
  if (!raw || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !["127.0.0.1", "[::1]"].includes(url.hostname) ||
      !testDatabase.test(url.pathname.slice(1)) || url.search || url.hash) return null;
  return url.href;
}

export async function assertLocalPortDatabase(db: PrismaClient) {
  const [server] = await db.$queryRaw<{ name: string; address: string }[]>`
    SELECT current_database() AS name, host(inet_server_addr()) AS address`;
  if (!server || !testDatabase.test(server.name) || !["127.0.0.1", "::1"].includes(server.address)) {
    throw new Error("A dedicated loopback test database is required.");
  }
}

/** Separate, explicit definition-only operation. No creator, player, text or video fields. */
export async function reviewLegacyPlan(db: PrismaClient, questPlanId: string, ref: PlanSourceRef) {
  await assertLocalPortDatabase(db);
  const quest = await db.questPlan.findFirst({
    where: { id: questPlanId, status: "VISIBLE" },
    select: {
      ...legacyDefinitionSelect,
      encounters: {
        ...legacyDefinitionSelect.encounters,
        select: { ...legacyDefinitionSelect.encounters.select, defender: { select: { gameId: true } } },
      },
    },
  });
  const source = quest && await loadPlanSource(ref);
  if (!source || !quest) throw new Error("The requested published definition or source is unavailable.");
  return {
    entry: createLegacyBindingTemplate(source, quest),
    reference: {
      sections: quest.routeSections,
      encounters: quest.encounters,
      placements: source.encounters.map(({ id, nodeId, kind, gameId }) => ({ id, nodeId, kind, gameId })),
      junctions: Object.fromEntries(Object.values(source.nodes).filter(n => n.next.length > 1).map(n => [n.id, n.next])),
    },
  };
}

type Outcome = LegacyPortError["reason"] | "ready" | "created" | "unchanged" | "unmapped" | "stale" |
  "guide" | "conflict" | "invalid";

type OriginalRef = { id: string; questPlanId: string };

async function portOne(
  tx: Prisma.TransactionClient, row: OriginalRef, entries: readonly LegacyBindingEntry[], apply: boolean,
): Promise<Outcome> {
  if (apply) {
    // Same order as definition editors and legacy writes. A concurrent delete
    // may cascade child records, so re-read everything after acquiring both.
    const parents = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "QuestPlan" WHERE id = ${row.questPlanId} FOR UPDATE`;
    if (!parents.length) return "unavailable";
    const originals = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "PlayerQuestPlan" WHERE id = ${row.id} AND "questPlanId" = ${row.questPlanId} FOR UPDATE`;
    if (!originals.length) return "unavailable";
  } else {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  }
  const plan = await tx.playerQuestPlan.findUnique({
    where: row, select: { ...legacyPlayerSelect, explorerRun: { select: { id: true } } },
  });
  if (!plan || plan.questPlan.status !== "VISIBLE") return "unavailable";
  if (plan.questObjectiveId && !plan.questObjective?.isVisible) return "scope";
  const entry = entries.find(e => e.binding.questPlanId === plan.questPlanId);
  if (!entry) return "unmapped";
  const source = await loadPlanSource(entry.ref);
  if (!source || source.version !== entry.binding.sourceVersion) return "stale";
  const binding = getLegacyBinding(source, entries);
  const targets = Object.values(entry.binding.encounters ?? {}).filter(id => typeof id === "string" && id);
  const repeated = new Set(targets).size !== targets.length;
  if (!binding || binding.questPlanId !== plan.questPlanId) return repeated ? "collision" : "binding";
  if (hasSwapModeConflict(source, plan.questPlan)) return "swapModeConflict";
  const guides = await loadBoundPlanGuides(source, binding, tx);
  if (!guides) return repeated ? "collision" : "guide";
  const guide = findPlanGuide(guides, plan.scopeKey);
  if (!guide) return "scope";
  const input = projectLegacyRun(source, binding, plan, guide);
  if (!apply) {
    await validateExplorerRunImport(tx, input, guides, binding);
    return plan.explorerRun ? "unchanged" : "ready";
  }
  const result = await importExplorerRun(tx, input, guides, binding);
  return result.created ? "created" : "unchanged";
}

/** One atomic transaction per original, bounded reads, no per-player output. */
export async function portLegacyPlans(
  db: PrismaClient,
  { apply = false, entries = reviewedLegacyBindings }: { apply?: boolean; entries?: readonly LegacyBindingEntry[] } = {},
) {
  await assertLocalPortDatabase(db);
  const counts: Record<Outcome, number> = {
    ready: 0, created: 0, unchanged: 0, unmapped: 0, unavailable: 0, scope: 0, stale: 0,
    binding: 0, guide: 0, route: 0, collision: 0, assignment: 0, invalid: 0, conflict: 0, swapModeConflict: 0,
  };
  // An unbound quest needs only a count. In particular, an empty registry
  // never reads a single player identifier, pick or objective.
  const mapped = entries.map(entry => entry.binding.questPlanId);
  counts.unmapped = await db.playerQuestPlan.count({
    where: mapped.length ? { questPlanId: { notIn: mapped } } : {},
  });
  let after: string | undefined;
  let scanned = counts.unmapped;
  while (mapped.length) {
    const rows: OriginalRef[] = await db.playerQuestPlan.findMany({
      where: { questPlanId: { in: mapped }, ...(after !== undefined && { id: { gt: after } }) },
      orderBy: { id: "asc" }, take: 100,
      select: { id: true, questPlanId: true },
    });
    if (!rows.length) break;
    for (const row of rows) {
      scanned++;
      try {
        const outcome = await db.$transaction(tx => portOne(tx, row, entries, apply), {
          isolationLevel: apply ? "ReadCommitted" : "RepeatableRead", timeout: 30_000,
        });
        counts[outcome]++;
      } catch (error) {
        if (error instanceof LegacyPortError) counts[error.reason]++;
        else if (error instanceof RunError) {
          counts[error.code === "auth" || error.code === "profile" ? "unavailable" : error.code]++;
        } else throw error;
      }
    }
    after = rows.at(-1)!.id;
  }
  return { mode: apply ? "apply" : "preview", scanned, ...counts };
}

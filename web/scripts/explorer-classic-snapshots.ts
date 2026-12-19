// Operator library only. The caller supplies separately verified transactions.
// No ambient DB URL, network endpoints, files or logging.
import type { Prisma } from "@prisma/client";
import { findQuest, loadQuestMap } from "../../src/data/game-quests";
import { loadQuestSpawnRegions } from "../../src/data/game-quests/spawn-regions";
import { classicSnapshotKey, decodeClassicSnapshot, encodeClassicSnapshot } from "../src/lib/explorer-planning/classic-snapshot";
import { publishedClassicCounters } from "../src/lib/explorer-planning/counter-stats";
import { projectQuestSource } from "../src/lib/explorer-planning/graph";
import { adviceSelect, projectPublishedGuideAdvice } from "../src/lib/explorer-planning/guide-advice";
import { reviewedGuideAdvice } from "../src/lib/explorer-planning/guide-advice-bindings";
import { basePlanGuide } from "../src/lib/explorer-planning/guide-rules";

type Tx = Prisma.TransactionClient;
type Row = { key: string; value: string };
const reviewed = reviewedGuideAdvice.filter(entry => entry.scopes.base && !entry.scopes.base.objectiveId);
const sources = [...new Set(reviewed.map(entry => entry.sourceKey))];
const keys = sources.map(classicSnapshotKey);

function emptyCoverage() {
  return { maps: 0, guides: 0, fights: 0, usageFights: 0, featuredFights: 0, featuredGuides: 0 };
}

async function* contexts(tx: Tx) {
  const catalog = await tx.champion.findMany({ where: { isPlayable: true }, select: { id: true, gameId: true } });
  const quests = await tx.questPlan.findMany({
    where: { status: "VISIBLE", id: { in: reviewed.map(entry => entry.questPlanId) } }, select: adviceSelect,
  });
  for (const sourceKey of sources) {
    const id = /^quest:([a-z0-9_-]+)$/i.exec(sourceKey)?.[1];
    const quest = id && findQuest(id);
    const map = id && await loadQuestMap(id);
    if (!quest || !map) throw new Error("Unrecognized reviewed quest.");
    const source = projectQuestSource(quest, map, {}, await loadQuestSpawnRegions(map));
    const { classic } = projectPublishedGuideAdvice(source, [basePlanGuide(source)], catalog, quests);
    if (source.key !== sourceKey || classic.length !== reviewed.filter(entry => entry.sourceKey === sourceKey).length) {
      throw new Error("A registered Classic guide is unavailable or has changed.");
    }
    yield { key: classicSnapshotKey(source.key), source, classic, catalog };
  }
}

type Context = ReturnType<typeof contexts> extends AsyncGenerator<infer Item> ? Item : never;

function measure(coverage: ReturnType<typeof emptyCoverage>, context: Context, value: string, now: Date) {
  const { source, classic, catalog } = context;
  const decoded = decodeClassicSnapshot(value, source, classic, catalog, now.getTime());
  if (!decoded) throw new Error("Invalid, expired or incompatible Classic snapshot.");
  coverage.maps++;
  for (const { key, placements } of classic) {
    coverage.guides++;
    coverage.fights += Object.keys(placements).length;
    const fights = Object.values(decoded.variants[key]);
    coverage.usageFights += fights.filter(f => f.picks.length).length;
    const featured = fights.filter(f => f.featuredIds.length).length;
    coverage.featuredFights += featured;
    if (featured) coverage.featuredGuides++;
  }
}

/** Source only. Require a consistent read-only view of publication, routes and accounts. */
export async function collectClassicSnapshots(tx: Tx) {
  const [check] = await tx.$queryRaw<{ now: Date; safe: boolean }[]>`
    SELECT transaction_timestamp() AS now, current_setting('transaction_read_only') = 'on'
      AND current_setting('transaction_isolation') IN ('repeatable read', 'serializable') AS safe`;
  if (!check.safe) throw new Error("Use a read-only repeatable-read source transaction.");
  const snapshots: Row[] = [];
  const coverage = emptyCoverage();
  for await (const context of contexts(tx)) {
    const { key, source, classic, catalog } = context;
    const counters = await publishedClassicCounters(tx, source, classic);
    const value = encodeClassicSnapshot(source, classic, catalog, check.now.toISOString(), counters);
    measure(coverage, context, value, check.now);
    snapshots.push({ key, value });
  }
  return { coverage, snapshots };
}

type Batch = Pick<Awaited<ReturnType<typeof collectClassicSnapshots>>, "snapshots">;

async function targetTime(tx: Tx) {
  const [check] = await tx.$queryRaw<{ now: Date; ready: boolean }[]>`
    SELECT transaction_timestamp() AS now, to_regclass('"ExplorerQuestRun"') IS NOT NULL AS ready`;
  if (!check.ready) throw new Error("Target lacks the Explorer schema.");
  return check.now;
}

/** Beta only. Revalidate every guide and every referenced champion before any write. */
export async function previewClassicSnapshots(tx: Tx, { snapshots }: Batch) {
  const now = await targetTime(tx);
  const rows = new Map(snapshots.map(({ key, value }) => [key, value]));
  if (snapshots.length !== keys.length || keys.some(key => !rows.has(key))) {
    throw new Error("Expected one Classic snapshot per reviewed quest.");
  }
  const coverage = emptyCoverage();
  for await (const context of contexts(tx)) measure(coverage, context, rows.get(context.key)!, now);
  return coverage;
}

export async function inspectClassicSnapshots(tx: Tx) {
  const snapshots = await tx.systemConfig.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
  return snapshots.length ? previewClassicSnapshots(tx, { snapshots }) : emptyCoverage();
}

export async function applyClassicSnapshots(tx: Tx, batch: Batch) {
  const snapshots = batch.snapshots.map(({ key, value }) => ({ key, value }));
  const coverage = await previewClassicSnapshots(tx, { snapshots });
  for (const { key, value } of snapshots) {
    await tx.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return coverage;
}

export async function revokeClassicSnapshots(tx: Tx) {
  await targetTime(tx);
  return (await tx.systemConfig.deleteMany({ where: { key: { in: keys } } })).count;
}

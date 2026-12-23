import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LegacyBinding, LegacyBindingEntry } from "../explorer-planning/legacy-bindings";
import type { PlanSource, PlanSourceRef } from "../explorer-planning/route-types";
import type { ExplorerRun, ImportRunInput, RunResult, SaveRunInput } from "./types";

// The session, external services and binding registry are isolated. Fixture maps cover
// adversarial inputs. The Necropolis test exercises the real map and rule-only presets.
const session = vi.hoisted(() => ({
  player: "player" as string | null, binding: null as LegacyBinding | null, preset: false, stale: false,
}));
vi.mock("../auth-helpers", () => ({
  getUserPlayerWithAlliance: async () => session.player && { id: session.player },
}));
vi.mock("../with-request-context", () => ({ withActionContext: (_name: string, fn: unknown) => fn }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const url = new URL(process.env.EXPLORER_RUN_TEST_DATABASE_URL ??
    "postgresql://unused@127.0.0.1:1/cerebro_test_explorer_runs");
  if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port ||
      url.pathname !== "/cerebro_test_explorer_runs" || url.search || url.hash) {
    throw new Error("Use a disposable loopback cerebro_test_explorer_runs database.");
  }
  return { prisma: new PrismaClient({ datasourceUrl: url.href }) };
});
vi.mock("../cache", () => ({
  getFromCache: (_key: string, _ttl: number, read: () => unknown) => read(),
}));
vi.mock("../explorer-planning/source", original => ({
  loadPlanSource: vi.fn(async (ref: PlanSourceRef, options?: { portraits?: boolean }) => {
    if (ref.kind === "quest" ? ref.questId === "me_necropolis_quest" : ref.towerId === "challenge_saga") {
      return (await original<typeof import("../explorer-planning/source")>()).loadPlanSource(ref, options);
    }
    const source = fixtureSources.find(candidate => candidate.key === planSourceKey(ref));
    return source && session.stale ? { ...source, version: "changed" } : source ?? null;
  }),
}));
vi.mock("../explorer-planning/legacy-bindings", async original => {
  const real = await original<typeof import("../explorer-planning/legacy-bindings")>();
  return {
    ...real,
    getLegacyBinding(target: PlanSource, entries?: readonly LegacyBindingEntry[]) {
      const fixture = session.binding?.sourceKey === target.key ? [{ ref: target.ref, binding: session.binding }] : [];
      return real.getLegacyBinding(target, entries ?? fixture);
    },
  };
});
vi.mock("../explorer-planning/guides", async original => {
  const real = await original<typeof import("../explorer-planning/guides")>();
  return {
    ...real,
    async loadPlanGuides(...args: Parameters<typeof real.loadPlanGuides>) {
      const guides = await real.loadPlanGuides(...args);
      return session.preset ? [...guides, { ...objective, scopeKey: "preset:challenge" }] : guides;
    },
  };
});

import { revokeExplorerRunShare, saveExplorerRun as submitRun, setExplorerRunShared } from "../../app/actions/explorer-quest-runs";
import { revalidatePath } from "next/cache";
import { planSourceKey } from "../explorer-planning/graph";
import { loadBoundPlanGuides } from "../explorer-planning/guides";
import { legacyDefinitionDigest } from "../explorer-planning/legacy-bindings";
import { legacyPlayerSelect, projectLegacyRun } from "../explorer-planning/legacy-progress";
import { resolveRoute } from "../explorer-planning/route";
import { loadPlanSource } from "../explorer-planning/source";
import { prisma } from "../prisma";
import {
  getMyExplorerRunSnapshot, getMyRunPreviews, getPublicLegacyRunSummary, getRunWorkspace,
  listMyArchivedExplorerRuns, listMyExplorerRuns,
} from "./server";
import { importExplorerRun, validateExplorerRunImport } from "./store";
import { ruleDigest } from "./records";
import { champions, draft, guide, objective, progress, source } from "./test-fixtures";

const refs: PlanSourceRef[] = [
  source.ref, { kind: "quest", questId: "hard-variant" },
  { kind: "tower", towerId: "event", blockNumber: 1 }, { kind: "tower", towerId: "event", blockNumber: 2 },
];
const fixtureSources = refs.map((ref, i) => ({
  ...source, ref, key: planSourceKey(ref), teamLimit: i === 1 ? null : source.teamLimit,
}));

function success(result: RunResult): ExplorerRun {
  if (!result.ok) throw new Error(result.code + " " + result.error);
  return result.run;
}

// Each independent new draft gets a fresh first-save key. Retry tests below
// submit the exact same wire object to the real action instead.
function saveExplorerRun(input: SaveRunInput) {
  return submitRun(input.id || input.createKey ? input : { ...input, createKey: randomUUID() });
}

async function makeLegacy({ challenge = false, partial = false, unlimited = false } = {}) {
  const map = unlimited ? fixtureSources[1] : source;
  const scopeKey = challenge ? "objective:challenge" : "base";
  await prisma.questPlan.create({ data: {
    id: "run-legacy", title: "Private guide title", teamLimit: unlimited ? null : 2, requiredClasses: [], status: "VISIBLE",
    encounters: { create: [
      { id: "old-fight", sequence: 1, recommendedTags: [], requiredClasses: [], tips: "Author notes" },
      ...(partial ? [{ id: "old-start", sequence: 0, recommendedTags: [], requiredClasses: [] }] : []),
    ] },
    ...(challenge && { objectives: { create: {
      id: "challenge", title: "Challenge", slug: "challenge", order: 1, requiredClasses: [],
    } } }),
  } });
  if (partial) {
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { endpointEncounterId: "old-start" } });
  }
  const plan = await prisma.playerQuestPlan.create({
    data: {
      id: "original", playerId: "player", questPlanId: "run-legacy", scopeKey,
      questObjectiveId: challenge ? "challenge" : null, isFeatured: challenge,
      encounters: { create: {
        questEncounterId: "old-fight", selectedChampionId: 1, selectedChampionStars: unlimited ? 7 : null,
        prefightChampionId: unlimited ? 1 : 2, prefightChampionStars: unlimited ? 7 : 6, revivesUsed: partial ? 7 : 4,
      } },
      synergyChampions: { create: { championId: 2 } },
    },
    select: legacyPlayerSelect,
  });
  const binding: LegacyBinding = {
    schemaVersion: 1, sourceKey: map.key, sourceVersion: map.version, questPlanId: "run-legacy",
    definitionDigest: legacyDefinitionDigest(plan.questPlan),
    encounters: { "old-fight": "boss", ...(partial && { "old-start": "a" }) }, paths: {}, fixedChoices: progress.choices,
  };
  session.binding = binding;
  const guides = await loadBoundPlanGuides(map, binding, prisma);
  const guide = guides?.find(item => item.scopeKey === scopeKey);
  if (!guide) throw new Error("Unusable fixture guide.");
  return projectLegacyRun(map, binding, plan, guide);
}

describe.skipIf(!process.env.EXPLORER_RUN_TEST_DATABASE_URL)("Explorer run storage on PostgreSQL", () => {
  const playerIds = ["player", "other-profile"];
  const ids = [1, 2, 3, 4];
  let initialized = false;
  beforeAll(async () => {
    if (await prisma.player.count() || await prisma.champion.count() || await prisma.tag.count() ||
        await prisma.questPlan.count() || await prisma.explorerQuestRun.count()) {
      throw new Error("Use an empty, disposable database.");
    }
    initialized = true;
    await prisma.player.createMany({ data: playerIds.map(id => ({
      id, discordId: "987654321012345678", ingameName: "Private " + id,
    })) });
    await prisma.champion.createMany({ data: ids.map(id => ({
      id, name: "Champ " + id, shortName: String(id), gameId: "fixture" + id,
      class: champions[id - 1]?.class ?? "SKILL", obtainable: ["5-star", "6*"], isPlayable: id !== 4,
      images: { p_128: "/icons/" + id + ".png" }, fullAbilities: {},
    })) });
    await prisma.roster.create({ data: {
      playerId: "player", championId: 1, rank: 2, stars: 7, isAwakened: true,
    } });
  });
  beforeEach(async () => {
    session.player = "player";
    session.binding = null;
    session.stale = false;
    session.preset = false;
    await prisma.explorerQuestRun.deleteMany({ where: { playerId: { in: playerIds } } });
    await prisma.questPlan.deleteMany({ where: { id: "run-legacy" } });
  });
  afterAll(async () => {
    if (initialized) {
      await prisma.player.deleteMany({ where: { id: { in: playerIds } } });
      await prisma.questPlan.deleteMany({ where: { id: "run-legacy" } });
      await prisma.champion.deleteMany({ where: { id: { in: ids } } });
      await prisma.tag.deleteMany({ where: { name: { in: ["Deathless", "New restriction"] }, category: "Organization" } });
    }
    await prisma.$disconnect();
  });

  it("orders assigned encounters by verified route position for My Plans details", async () => {
    const selections = { d: progress.selections.d, boss: progress.selections.a };
    const { id } = success(await saveExplorerRun({ ...draft, selections }));
    vi.mocked(loadPlanSource).mockClear();
    const recovery = await getMyExplorerRunSnapshot(id);
    expect(recovery?.route).toBeUndefined();
    for (const profile of [null, "other-profile"]) {
      session.player = profile;
      expect(await getMyExplorerRunSnapshot(id, true)).toBeNull();
    }
    expect(loadPlanSource).not.toHaveBeenCalled();
    session.player = "player";
    const details = await getMyExplorerRunSnapshot(id, true);
    expect(details?.champions).toEqual([1, 2, 3].map(id => ({
      id, name: "Champ " + id, imageUrl: "/icons/" + id + ".png",
    })));
    expect(details?.route).toEqual({
      title: source.title, pathIndex: null, fightCount: 2,
      fights: [
        { id: "boss", name: "Repeated", imageUrl: null, rarity: null, number: 2 },
        { id: "d", name: "Repeated", imageUrl: null, rarity: null, number: null },
      ],
    });
    expect(details?.selections).toEqual(selections);
    vi.mocked(loadPlanSource).mockRejectedValueOnce(new Error("Map unavailable"));
    expect(await getMyExplorerRunSnapshot(id, true)).toEqual(recovery);
    session.stale = true;
    expect(await getMyExplorerRunSnapshot(id, true)).toEqual(recovery);
    session.stale = false;
    const state = { version: 1, ...progress, selections, ruleDigest: "0".repeat(64) };
    await prisma.explorerQuestRun.update({ where: { id }, data: { state } });
    expect((await getMyExplorerRunSnapshot(id, true))?.route).toBeUndefined();
  });

  it("keeps private recovery available when a My Plans details import changes or is archived", async () => {
    const input = await makeLegacy();
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const details = await getMyExplorerRunSnapshot(id, true);
    expect(details?.route?.fights).toMatchObject([{ id: "boss", number: 2 }]);
    expect(details?.shareEnabled).toBe(true);
    for (const secret of ["shareToken", "sourceDigest", "ruleDigest", "Private guide title", "Author notes"]) {
      expect(JSON.stringify(details)).not.toContain(secret);
    }
    await prisma.explorerQuestRun.update({ where: { id }, data: { sourceDigest: "a".repeat(64) } });
    const recovery = await getMyExplorerRunSnapshot(id);
    expect(await getMyExplorerRunSnapshot(id, true)).toEqual(recovery);
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "ARCHIVED" } });
    vi.mocked(loadPlanSource).mockClear();
    expect(await getMyExplorerRunSnapshot(id, true)).toEqual(recovery);
    expect(loadPlanSource).not.toHaveBeenCalled();
  });

  it("previews existing saves and reserves imported plans for verified details", async () => {
    const saved = success(await saveExplorerRun(draft));
    const empty = success(await saveExplorerRun({ ...draft, selections: {} }));
    const imported = await makeLegacy();
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, imported));
    vi.mocked(loadPlanSource).mockClear();
    const previews = await getMyRunPreviews(await listMyExplorerRuns());
    expect(loadPlanSource).toHaveBeenCalledTimes(1);
    expect(previews.has(id)).toBe(false);
    expect(previews.get(saved.id)).toMatchObject({
      picks: [{ id: 1 }, { id: 2 }], otherPicks: [{ id: 3 }], progress: { picked: 1, total: 2 },
    });
    expect(previews.get(empty.id)).toEqual({ picks: [], otherPicks: [], progress: { picked: 0, total: 2 } });
  });

  it("projects only the owner's requested revision and separates inactive picks", async () => {
    const state = {
      version: 1, choices: progress.choices, inactiveChoices: {},
      ruleDigest: ruleDigest(source, guide, resolveRoute(source, { choices: progress.choices })),
      selections: {
        a: { counter: null, prefight: { championId: 1, stars: 7 }, revivesUsed: 0 },
        d: { counter: { championId: 3, stars: null }, prefight: { championId: 2, stars: null }, revivesUsed: 0 },
      },
      synergyChampionIds: [2, 4], // 2 is repeated and 4 is not playable.
    };
    const row = {
      playerId: "player", sourceKey: source.key, sourceRef: source.ref, sourceVersion: source.version,
      scopeKey: "base", title: "Owner's run", revision: 1, state,
    };
    await prisma.explorerQuestRun.createMany({ data: [
      { ...row, id: "valid" }, { ...row, id: "omitted" },
      { ...row, id: "wrong-player", playerId: "other-profile" },
      { ...row, id: "changed", revision: 2 },
      { ...row, id: "unsupported", state: { ...state, version: 2 } },
      { ...row, id: "broken", state: { ...state, selections: [] } },
      { ...row, id: "partial", state: { ...state, selections: {
        invalid: { counter: [{ championId: 2 }], prefight: { championId: "3" } },
      }, synergyChampionIds: [1, [2], false, -1, 0.25, 2147483648] } },
    ] });
    const runs = ["valid", "wrong-player", "changed", "unsupported", "broken", "partial"].map(id => ({
      id, ref: source.ref, scopeKey: "base", title: row.title, revision: 1, updatedAt: "", sourceVersion: source.version,
    }));
    const previews = await getMyRunPreviews(runs);
    expect([...previews.keys()]).toEqual(["valid"]);
    expect(previews.get("valid")?.progress).toEqual({ picked: 0, total: 2 });
    expect(previews.get("valid")?.picks).toEqual([1, 2].map(id => ({
      id, name: "Champ " + id, imageUrl: "/icons/" + id + ".png",
    })));
    expect(previews.get("valid")?.otherPicks.map(p => p.id)).toEqual([3]);
  });

  it("plans anonymously without creating a row and keeps new saves private", async () => {
    session.player = null;
    const anon = await getRunWorkspace(source);
    expect(anon).toMatchObject({ signedIn: false, profileId: null, runs: [], run: null });
    expect(anon?.champions.every(c => c.owned.length === 0)).toBe(true);
    expect(JSON.stringify(anon)).not.toContain("isAwakened");
    expect(await saveExplorerRun(draft)).toMatchObject({ ok: false, code: "auth" });
    expect(await prisma.explorerQuestRun.count()).toBe(0);
    session.player = "player";
    const saved = success(await saveExplorerRun(draft));
    expect(saved).toMatchObject({ ...progress, title: draft.title, revision: 1, shareToken: null });
    const data = await getRunWorkspace(source, { run: saved.id });
    expect(data?.run).toEqual(saved);
    expect(data?.champions.map(c => c.id)).toEqual([1, 2, 3]);
    expect(data?.champions[0].owned).toEqual([{ stars: 7, rank: 2, isAwakened: true }]);
    expect(JSON.stringify(saved)).not.toContain("isAwakened");
    expect(data?.champions[1].owned).toEqual([]);
    expect(await prisma.questPlan.count()).toBe(0);
    session.player = null;
    expect(await getRunWorkspace(source, { run: saved.id })).toBeNull();
    expect(await getRunWorkspace(source, { share: saved.id })).toBeNull();
    expect(await listMyExplorerRuns()).toEqual([]);
  });

  it("keeps named copies, variants and tower blocks independent, even when versions coincide", async () => {
    const first = success(await saveExplorerRun(draft));
    const another = success(await saveExplorerRun({ ...draft, title: "Alternate route" }));
    expect(first.id).not.toBe(another.id);
    for (const other of fixtureSources.slice(1)) {
      expect(await getRunWorkspace(other, { run: first.id })).toBeNull();
      const saved = success(await saveExplorerRun({ ...draft, ref: other.ref }));
      expect((await getRunWorkspace(other, { run: saved.id }))?.run).toEqual(saved);
      expect(await saveExplorerRun({ ...draft, ref: other.ref, id: first.id, revision: first.revision }))
        .toMatchObject({ ok: false, code: "unavailable" });
    }
    expect((await getRunWorkspace(source))?.runs).toHaveLength(2);
    expect(await listMyExplorerRuns()).toHaveLength(5);
  });

  it("returns current revisions to the library without refreshing the map and its other drafts", async () => {
    vi.mocked(revalidatePath).mockClear();
    const first = success(await saveExplorerRun(draft));
    const updated = success(await saveExplorerRun({ ...draft, title: "Edited", id: first.id, revision: first.revision }));
    const link = success(await setExplorerRunShared({ id: first.id, revision: updated.revision, shared: true }));
    expect(await listMyExplorerRuns()).toMatchObject([{ id: first.id, title: "Edited", revision: link.revision }]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("replays identical first saves and conflicts on changed payloads or an edited original", async () => {
    const request = { ...draft, createKey: randomUUID() };
    expect(await submitRun(draft)).toMatchObject({ ok: false, code: "invalid" });
    const attempts = await Promise.all([submitRun(request), submitRun(request)]);
    const saved = success(attempts[0]);
    expect(success(attempts[1])).toEqual(saved);
    expect(await prisma.explorerQuestRun.count()).toBe(1);
    const retry = success(await submitRun({ ...request, choices: { left: "a", start: "left" } }));
    expect(retry).toEqual(saved);
    expect(JSON.stringify(retry)).not.toContain(request.createKey);
    expect(JSON.stringify(retry)).not.toContain("createDigest");
    for (const patch of [
      { title: "Different name" }, { ref: refs[2] }, { selections: {} }, { scopeKey: "preset:other" },
      { copyOf: { id: saved.id, revision: 1 } },
    ]) {
      expect(await submitRun({ ...request, ...patch })).toMatchObject({ ok: false, code: "conflict" });
    }
    const edited = success(await submitRun({ ...draft, title: "Edited", id: saved.id, revision: 1 }));
    expect(await submitRun(request)).toMatchObject({ ok: false, code: "conflict" });
    expect((await getRunWorkspace(source, { run: saved.id }))?.run).toEqual(edited);
    expect(await prisma.explorerQuestRun.count()).toBe(1);
    const distinct = success(await submitRun({ ...request, createKey: randomUUID() }));
    expect(distinct.id).not.toBe(saved.id);
  });

  it("serializes competing creates and isolates identical retry keys by active profile", async () => {
    const createKey = randomUUID();
    const request = { ...draft, createKey, selections: {} };
    const attempts = await Promise.all([submitRun(request), submitRun({ ...request, title: "Other version" })]);
    const winner = success(attempts.find(result => result.ok)!);
    expect(attempts.filter(result => result.ok)).toHaveLength(1);
    expect(attempts).toContainEqual(expect.objectContaining({ ok: false, code: "conflict" }));
    expect(await prisma.explorerQuestRun.count()).toBe(1);
    session.player = "other-profile";
    expect(await submitRun(request)).toMatchObject({ ok: false, code: "profile" });
    const own = success(await submitRun({ ...request, profileId: "other-profile" }));
    expect(own.id).not.toBe(winner.id);
    expect(await getRunWorkspace(source, { run: winner.id })).toBeNull();
    expect(await listMyExplorerRuns()).toMatchObject([{ id: own.id }]);
  });

  it("rejects concurrent stale revisions without merging two routes", async () => {
    const saved = success(await saveExplorerRun(draft));
    const edits = ["first", "second"].map(title => saveExplorerRun({ ...draft, id: saved.id, revision: 1, title }));
    const outcomes = await Promise.all(edits);
    expect(outcomes.filter(result => result.ok)).toHaveLength(1);
    expect(outcomes).toContainEqual(expect.objectContaining({ ok: false, code: "conflict" }));
    const winner = success(outcomes.find(result => result.ok)!);
    expect(winner.revision).toBe(2);
    expect((await getRunWorkspace(source, { run: saved.id }))?.run).toEqual(winner);
    expect(await setExplorerRunShared({ id: saved.id, revision: 1, shared: true }))
      .toMatchObject({ ok: false, code: "conflict" });
  });

  it("rejects forged ownership, a changed active profile and non-playable or ineligible saves", async () => {
    for (const championId of [2, 4, 999]) {
      const stars = championId === 2 ? 7 : 6;
      expect(await saveExplorerRun({
        ...draft, selections: { a: { counter: { championId, stars }, prefight: null, revivesUsed: 0 } },
      })).toMatchObject({ ok: false, code: "invalid" });
    }
    const saved = success(await saveExplorerRun(draft));
    session.player = "other-profile";
    expect(await saveExplorerRun(draft)).toMatchObject({ ok: false, code: "profile" });
    expect(await saveExplorerRun({ ...draft, profileId: "other-profile", id: saved.id, revision: 1 }))
      .toMatchObject({ ok: false, code: "unavailable" });
    expect(await setExplorerRunShared({ id: saved.id, revision: 1, shared: true }))
      .toMatchObject({ ok: false, code: "unavailable" });
    expect(await getRunWorkspace(source, { run: saved.id })).toBeNull();
    expect(await listMyExplorerRuns()).toEqual([]);
    expect(await prisma.explorerQuestRun.count()).toBe(1);
  });

  it("limits public output to the active route and revokes the old token permanently", async () => {
    const saved = success(await saveExplorerRun(draft));
    const shared = success(await setExplorerRunShared({ id: saved.id, revision: 1, shared: true }));
    const share = shared.shareToken!;
    expect(share).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    const output = await getRunWorkspace(source, { share });
    expect(output).toMatchObject({ readOnly: true, runs: [], profileId: null, run: { shareToken: null } });
    expect(output?.run?.selections).toEqual({ a: progress.selections.a });
    expect(output?.run?.inactiveChoices).toEqual({});
    expect(output?.champions.every(champion => !champion.owned.length)).toBe(true);
    for (const secret of [share, saved.id, "987654321012345678", "Private player", "sourceDigest", "isAwakened"]) {
      expect(JSON.stringify(output)).not.toContain(secret);
    }
    expect(await getRunWorkspace(source, { share, run: saved.id })).toBeNull();
    expect(await getRunWorkspace(fixtureSources[1], { share })).toBeNull();
    const stopped = success(await setExplorerRunShared({ id: saved.id, revision: shared.revision, shared: false }));
    expect(await getRunWorkspace(source, { share })).toBeNull();
    const again = success(await setExplorerRunShared({ id: saved.id, revision: stopped.revision, shared: true }));
    expect(again.shareToken).not.toBe(share);
    expect(await getRunWorkspace(source, { share })).toBeNull();
  });

  it("persists exact owned or hypothetical synergy copies without allowing an ineligible rarity", async () => {
    const input = { ...draft, selections: {}, synergyChampionIds: [1, 2], synergyStars: { 1: 7, 2: 6 } };
    const saved = success(await saveExplorerRun(input));
    const opened = await getRunWorkspace(source, { run: saved.id });
    expect(opened?.run?.synergyStars).toEqual({ 1: 7, 2: 6 });
    for (const synergyStars of [{ 1: 7, 2: 7 }, { 1: 7 }, { 1: 7, 2: 6, 3: 6 }] as Record<string, number>[]) {
      expect(await saveExplorerRun({ ...input, id: saved.id, revision: 1, synergyStars }))
        .toMatchObject({ ok: false, code: "invalid" });
    }
    const original = await getRunWorkspace(source, { run: saved.id });
    expect(original?.run).toEqual(saved);
  });

  it("preserves stale snapshots and prevents edits or new shares against a different version", async () => {
    const saved = success(await saveExplorerRun(draft));
    session.stale = true;
    expect(await saveExplorerRun({ ...draft, id: saved.id, revision: 1 })).toMatchObject({ ok: false, code: "stale" });
    expect(await setExplorerRunShared({ id: saved.id, revision: 1, shared: true })).toMatchObject({ ok: false, code: "stale" });
    expect(await getRunWorkspace({ ...source, version: "changed" }, { run: saved.id })).toBeNull();
    expect((await getRunWorkspace(source, { run: saved.id }))?.run).toEqual(saved);
  });

  it("saves a named native preset only under its own visible rules", async () => {
    const preset: SaveRunInput = {
      ...draft, scopeKey: "preset:challenge", choices: { start: "right", right: "c" }, inactiveChoices: {},
      selections: { c: { counter: { championId: 1, stars: 7 }, prefight: null, revivesUsed: 0 } },
    };
    expect(await saveExplorerRun(preset)).toMatchObject({ ok: false, code: "unavailable" });
    session.preset = true;
    expect(await saveExplorerRun({ ...preset, choices: progress.choices })).toMatchObject({ ok: false, code: "invalid" });
    const saved = success(await saveExplorerRun(preset));
    expect(await saveExplorerRun({ ...draft, id: saved.id, revision: 1 })).toMatchObject({ ok: false, code: "unavailable" });
    const shared = success(await setExplorerRunShared({ id: saved.id, revision: 1, shared: true }));
    expect((await getRunWorkspace(source, { share: shared.shareToken! }))?.run?.scopeKey).toBe(preset.scopeKey);
    session.preset = false;
    expect(await getRunWorkspace(source, { run: saved.id })).toBeNull();
    expect(await getRunWorkspace(source, { share: shared.shareToken! })).toBeNull();
  });

  it("projects the same tower route without loading its portrait or reward views", async () => {
    const ref = { kind: "tower", towerId: "challenge_saga", blockNumber: 1 } as const;
    const full = (await loadPlanSource(ref))!;
    const preview = (await loadPlanSource(ref, { portraits: false }))!;
    expect(preview.version).toBe(full.version);
    expect(preview.encounters.map(e => e.id)).toEqual(full.encounters.map(e => e.id));
  });

  it("reopens the real Necropolis route, preserves alternate picks and enforces native Carina limits", async () => {
    const ref = { kind: "quest", questId: "me_necropolis_quest" } as const;
    const map = (await loadPlanSource(ref))!;
    const choices = { "27,26": "26,27", "24,29": "24,30", "24,23": "23,23" };
    const selected = resolveRoute(map, { choices, strict: true });
    expect(selected.encounters).toHaveLength(15);
    expect(selected.encounters[0].gameId).toBe("ex_titania");
    expect(selected.encounters[7].gameId).toBe("ex_silversurfer");
    const titania = selected.encounters[0].id;
    const sauron = map.encounters.find(fight => fight.gameId === "ex_sauron")!.id;
    const base: SaveRunInput = {
      ...draft, ref, choices, sourceVersion: map.version, inactiveChoices: {},
      selections: { [titania]: progress.selections.a, [sauron]: progress.selections.d },
    };
    const original = success(await saveExplorerRun(base));
    const edited = success(await saveExplorerRun({
      ...base, id: original.id, revision: original.revision, choices: { ...choices, "24,29": "23,29" },
    }));
    expect((await getRunWorkspace(map, { run: edited.id }))?.run).toMatchObject({
      selections: base.selections, choices: edited.choices,
    });
    const link = success(await setExplorerRunShared({ id: edited.id, revision: edited.revision, shared: true }));
    expect((await getRunWorkspace(map, { share: link.shareToken! }))?.run?.selections)
      .toEqual({ [sauron]: base.selections[sauron] });

    const mutants = {
      ...base, scopeKey: "preset:masterful-mutants", choices: { "27,26": "26,27", "24,29": "23,29" },
      selections: { [sauron]: progress.selections.d },
    };
    const partial = success(await saveExplorerRun(mutants));
    expect((await getRunWorkspace(map, { run: partial.id }))?.run).toEqual(partial);
    const previews = await getMyRunPreviews(await listMyExplorerRuns());
    expect(previews.get(link.id)).toMatchObject({
      picks: [{ id: 3 }], otherPicks: [{ id: 1 }, { id: 2 }], progress: { picked: 1, total: 15 },
    });
    expect(previews.get(partial.id)).toMatchObject({
      picks: [{ id: 3 }], otherPicks: [], progress: { picked: 1, total: 7 },
    });
    expect(await saveExplorerRun({ ...mutants, choices })).toMatchObject({ ok: false, code: "invalid" });
    expect(await saveExplorerRun({ ...mutants, selections: { [sauron]: progress.selections.a } }))
      .toMatchObject({ ok: false, code: "invalid" });

    const deathless = { ...base, scopeKey: "preset:deathless", selections: {}, synergyChampionIds: [1], synergyStars: { 1: 7 } };
    expect(await saveExplorerRun(deathless)).toMatchObject({ ok: false, code: "unavailable" });
    await prisma.tag.create({ data: {
      name: "Deathless", category: "Organization", champions: { connect: { id: 1 } },
    } });
    expect(await saveExplorerRun(deathless)).toMatchObject({ ok: false, code: "invalid" });
    await prisma.champion.update({ where: { id: 1 }, data: { gameId: "guillotine_nameless" } });
    expect(await saveExplorerRun({ ...deathless, synergyStars: { 1: 6 } })).toMatchObject({ ok: false, code: "invalid" });
    const team = success(await saveExplorerRun(deathless));
    expect((await getRunWorkspace(map, { run: team.id }))?.run).toEqual(team);
    expect(await prisma.questPlan.count()).toBe(0);
    await prisma.champion.update({ where: { id: 1 }, data: { gameId: "fixture1" } });
  }, 30_000);

  it("verifies and links the original once under concurrent import, with branch and revision history intact", async () => {
    const input = await makeLegacy();
    await prisma.$transaction(tx => validateExplorerRunImport(tx, input));
    expect(await prisma.explorerQuestRun.count()).toBe(0);
    const results = await Promise.all([0, 1].map(() => prisma.$transaction(tx => importExplorerRun(tx, input))));
    expect(results[0].id).toBe(results[1].id);
    expect(results.filter(result => result.created)).toHaveLength(1);
    const id = results[0].id;
    const migrated = (await getRunWorkspace(source, { run: id }))!.run!;
    expect(migrated.selections.boss).toMatchObject({
      counter: { championId: 1, stars: null }, prefight: { championId: 2, stars: 6 }, revivesUsed: 4,
    });
    const edited = success(await saveExplorerRun({
      ...draft, id, revision: 1, title: "Next attempt", choices: migrated.choices,
      selections: { boss: { ...migrated.selections.boss, revivesUsed: 5 } }, synergyChampionIds: [2],
    }));
    expect(await prisma.$transaction(tx => importExplorerRun(tx, input))).toEqual({ created: false, id });
    expect((await getRunWorkspace(source, { legacy: "original" }))?.run?.selections.boss.revivesUsed).toBe(5);
    expect(await getPublicLegacyRunSummary("original")).toMatchObject({ title: "Next attempt", revision: 2 });
    expect(await prisma.playerQuestEncounter.findFirst()).toMatchObject({ revivesUsed: 4 });
    await setExplorerRunShared({ id, revision: edited.revision, shared: false });
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect(await getRunWorkspace(source, { share: migrated.shareToken! })).toBeNull();
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await prisma.$transaction(tx => importExplorerRun(tx, input))).toEqual({ created: false, id });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
  });

  it("imports even featured legacy objectives privately and keeps scope and owner boundaries", async () => {
    const input = await makeLegacy({ challenge: true });
    const invalid: Partial<ImportRunInput>[] = [
      { playerId: "other-profile" }, { scopeKey: "base" }, { selections: {} },
      { selections: { a: input.selections.boss } }, { selections: { ...input.selections, a: input.selections.boss } },
      { choices: { start: "right", right: "d" } }, { sourceDigest: "a".repeat(64) },
      { synergyStars: { 2: 6 } },
    ];
    for (const patch of invalid) {
      await expect(prisma.$transaction(tx => importExplorerRun(tx, { ...input, ...patch }))).rejects.toThrow();
    }
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    expect((await getRunWorkspace(source, { run: id }))?.run).toMatchObject({
      scopeKey: "objective:challenge", shareToken: null,
    });
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    const shared = success(await setExplorerRunShared({ id, revision: 1, shared: true }));
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect((await getRunWorkspace(source, { share: shared.shareToken! }))?.run?.scopeKey).toBe("objective:challenge");
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { isVisible: false } });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { share: shared.shareToken! })).toBeNull();
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect(await getRunWorkspace(source, { run: id })).toBeNull();
    expect(await listMyExplorerRuns()).toEqual([]);
    expect(await listMyArchivedExplorerRuns()).toEqual([{
      id, title: shared.title, revision: shared.revision, updatedAt: shared.updatedAt, shareEnabled: true,
    }]);
    // An owner with a stale open page can still revoke, even before republication.
    const revoked = success(await setExplorerRunShared({ id, revision: shared.revision, shared: false }));
    expect(revoked.shareToken).toBeNull();
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { isVisible: true } });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { share: shared.shareToken! })).toBeNull();
    expect((await getRunWorkspace(source, { run: id }))?.run).toEqual(revoked);
    expect(await listMyArchivedExplorerRuns()).toEqual([]);
    const direct = success(await setExplorerRunShared({ id, revision: revoked.revision, shared: true }));
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect((await getRunWorkspace(source, { share: direct.shareToken! }))?.run?.scopeKey).toBe("objective:challenge");
  });

  it.each(["planner", "snapshot"])("keeps a legacy base grant revoked after %s revocation, restoration and direct re-sharing", async entry => {
    const input = await makeLegacy();
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const initial = await prisma.explorerQuestRun.findUniqueOrThrow({ where: { id } });
    expect(initial.shareToken).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    expect(await getPublicLegacyRunSummary("original")).toMatchObject({ id });
    expect((await getRunWorkspace(source, { legacy: "original" }))?.run?.selections).toEqual(input.selections);
    expect(await listMyArchivedExplorerRuns()).toEqual([]);
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "ARCHIVED" } });

    // The owner has never opened the imported run and needs to discover its ID.
    const archived = {
      id, title: input.title, revision: 1, updatedAt: initial.updatedAt.toISOString(), shareEnabled: true,
    };
    expect(await listMyExplorerRuns()).toEqual([]);
    expect(await listMyArchivedExplorerRuns()).toEqual([archived]);
    const snapshot = await getMyExplorerRunSnapshot(id);
    expect(snapshot).toMatchObject({ ...archived, selections: input.selections });
    expect(JSON.stringify(snapshot)).not.toContain(initial.shareToken!);
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    const ref = { id, revision: 1 };
    for (const profile of [null, "other-profile"]) {
      session.player = profile;
      expect(await listMyArchivedExplorerRuns()).toEqual([]);
      expect(await getMyExplorerRunSnapshot(id)).toBeNull();
      expect(await revokeExplorerRunShare(ref)).toMatchObject({ ok: false, code: profile ? "unavailable" : "auth" });
    }
    session.player = "player";
    expect(await revokeExplorerRunShare({ id, revision: 3 })).toMatchObject({ ok: false, code: "conflict" });
    const forged = { ...ref, shared: true };
    expect(await revokeExplorerRunShare(forged)).toMatchObject({ ok: false, code: "invalid" });
    expect(await listMyArchivedExplorerRuns()).toEqual([archived]);
    if (entry === "snapshot") {
      expect(await revokeExplorerRunShare(ref)).toEqual({ ok: true, revision: 2 });
    } else {
      const revoked = success(await setExplorerRunShared({ ...ref, shared: false }));
      expect(revoked).toMatchObject({ revision: 2, shareToken: null });
    }
    expect(await listMyArchivedExplorerRuns()).toEqual([{
      ...archived, updatedAt: expect.any(String), revision: 2, shareEnabled: false,
    }]);
    expect((await getMyExplorerRunSnapshot(id))?.shareEnabled).toBe(false);
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "VISIBLE" } });
    expect(await listMyArchivedExplorerRuns()).toEqual([]);
    expect(await listMyExplorerRuns()).toMatchObject([{ id, revision: 2 }]);
    const fresh = success(await setExplorerRunShared({ id, revision: 2, shared: true }));
    expect(fresh.shareToken).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    expect(fresh.shareToken).not.toBe(initial.shareToken);
    const edited = success(await saveExplorerRun({
      ...draft, id, revision: fresh.revision, choices: fresh.choices, synergyChampionIds: fresh.synergyChampionIds,
      selections: { boss: { ...fresh.selections.boss, revivesUsed: 8 } },
    }));
    expect(edited.shareToken).toBe(fresh.shareToken);
    expect(await prisma.$transaction(tx => importExplorerRun(tx, input))).toEqual({ created: false, id });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
    expect(await getRunWorkspace(source, { share: initial.shareToken! })).toBeNull();
    expect((await getRunWorkspace(source, { share: fresh.shareToken! }))?.run?.selections.boss.revivesUsed).toBe(8);
  });

  it("can revoke a stale direct link without any guide, source or public projection", async () => {
    const { id } = success(await saveExplorerRun(draft));
    const live = success(await setExplorerRunShared({ id, revision: 1, shared: true }));
    session.stale = true;
    expect((await getMyExplorerRunSnapshot(id))?.shareEnabled).toBe(true);
    expect(await revokeExplorerRunShare({ id, revision: live.revision })).toEqual({ ok: true, revision: 3 });
    session.stale = false;
    expect(await getRunWorkspace(source, { share: live.shareToken! })).toBeNull();
    expect((await getMyExplorerRunSnapshot(id))?.shareEnabled).toBe(false);
  });

  it("imports a 7-star Unlimited Swaps self-prefight and keeps it through a revive-only edit", async () => {
    const input = await makeLegacy({ unlimited: true });
    const map = fixtureSources[1];
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const opened = (await getRunWorkspace(map, { run: id }))!.run!;
    const copy = { championId: 1, stars: 7 };
    expect(opened.selections.boss).toEqual({ counter: copy, prefight: copy, revivesUsed: 4 });
    const edit = {
      ...draft, ref: map.ref, id, revision: opened.revision, synergyChampionIds: [2],
      selections: { boss: { ...opened.selections.boss, revivesUsed: 9 } },
    };
    const saved = success(await saveExplorerRun(edit));
    expect(saved.selections.boss).toEqual({ counter: copy, prefight: copy, revivesUsed: 9 });
    const duplicate = { ...edit, revision: saved.revision, selections: { ...saved.selections, a: saved.selections.boss } };
    expect(await saveExplorerRun(duplicate)).toMatchObject({ ok: false, code: "invalid" });
    const active = (await getRunWorkspace(map, { legacy: "original" }))!.run!;
    expect(active.selections.boss).toEqual(saved.selections.boss);
    expect(await prisma.playerQuestEncounter.findFirst()).toMatchObject({ revivesUsed: 4 });
  });

  it("copies a partial challenge privately without dropping its hidden continuation or widening edit rights", async () => {
    const input = await makeLegacy({ challenge: true, partial: true });
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const shared = success(await setExplorerRunShared({ id, revision: 1, shared: true }));
    const copyOf = { id, revision: shared.revision };
    const copy: SaveRunInput = {
      ...draft, title: "My copy", choices: input.choices, inactiveChoices: input.inactiveChoices,
      scopeKey: input.scopeKey, selections: input.selections, synergyChampionIds: input.synergyChampionIds, copyOf,
    };
    expect(await saveExplorerRun({ ...copy, copyOf: undefined })).toMatchObject({ ok: false, code: "invalid" });
    expect(await saveExplorerRun({ ...copy, copyOf: { id, revision: 1 } })).toMatchObject({ ok: false, code: "conflict" });
    expect(await saveExplorerRun({ ...copy, scopeKey: "base" })).toMatchObject({ ok: false, code: "unavailable" });
    expect(await saveExplorerRun({ ...copy, ref: refs[1] })).toMatchObject({ ok: false, code: "unavailable" });
    expect(await saveExplorerRun({ ...copy, selections: { a: input.selections.boss } }))
      .toMatchObject({ ok: false, code: "invalid" });
    session.player = "other-profile";
    expect(await saveExplorerRun({ ...copy, profileId: "other-profile" })).toMatchObject({ ok: false, code: "unavailable" });
    session.player = "player";
    const clone = { ...copy, createKey: randomUUID() };
    const fresh = success(await submitRun(clone));
    expect(success(await submitRun(clone))).toEqual(fresh);
    expect(fresh).toMatchObject({ title: "My copy", revision: 1, shareToken: null, selections: input.selections });
    expect(fresh.id).not.toBe(id);
    expect(await prisma.explorerQuestRun.findUnique({ where: { id: fresh.id } }))
      .toMatchObject({ importedFromId: null, sourceDigest: null, shareToken: null });
    const updated = success(await saveExplorerRun({
      ...copy, copyOf: undefined, id: fresh.id, revision: 1, selections: { a: progress.selections.a },
    }));
    expect(updated.selections).toEqual({ a: progress.selections.a, boss: input.selections.boss });
    expect((await getRunWorkspace(source, { run: fresh.id }))?.run).toEqual(updated);
    expect((await getRunWorkspace(source, { run: id }))?.run).toEqual(shared);
    expect((await getRunWorkspace(source, { share: shared.shareToken! }))?.run?.selections).toEqual({});
    expect(await prisma.explorerQuestRun.count()).toBe(2);
  });

  it("recovers only the owner's stored personal decisions during mapping or source drift", async () => {
    const input = await makeLegacy();
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const run = (await getRunWorkspace(source, { run: id }))!.run!;
    session.binding = null;
    session.stale = true;
    expect(await getRunWorkspace(source, { run: id })).toBeNull();
    expect(await getRunWorkspace(source, { share: run.shareToken! })).toBeNull();
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    const recovery = await getMyExplorerRunSnapshot(id);
    expect(recovery).toMatchObject({
      id, title: input.title, scopeKey: "base", ref: source.ref, sourceVersion: source.version,
      selections: input.selections, choices: input.choices, synergyChampionIds: [2],
      champions: [{ id: 1, name: "Champ 1" }, { id: 2, name: "Champ 2" }],
    });
    for (const secret of [
      "playerId", "profileId", "shareToken", run.shareToken!, "sourceDigest", input.sourceDigest,
      "Private guide title", "Author notes", "987654321012345678", "Private player", "original", "owned",
    ]) expect(JSON.stringify(recovery)).not.toContain(secret);
    expect(await getMyExplorerRunSnapshot(run.shareToken!)).toBeNull();
    expect(await getMyExplorerRunSnapshot("original")).toBeNull();
    session.player = "other-profile";
    expect(await getMyExplorerRunSnapshot(id)).toBeNull();
    session.player = null;
    expect(await getMyExplorerRunSnapshot(id)).toBeNull();
  });

  it("denies every personal and public projection when an imported owner or objective linkage disagrees", async () => {
    const input = await makeLegacy({ challenge: true });
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const shared = success(await setExplorerRunShared({ id, revision: 1, shared: true }));
    const ref = { id, revision: shared.revision };
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "ARCHIVED" } });
    for (const [playerId, scopeKey] of [["other-profile", input.scopeKey], ["player", "base"]]) {
      await prisma.explorerQuestRun.update({ where: { id }, data: { playerId, scopeKey } });
      session.player = playerId;
      expect(await getMyExplorerRunSnapshot(id)).toBeNull();
      expect(await listMyExplorerRuns()).toEqual([]);
      expect(await listMyArchivedExplorerRuns()).toEqual([]);
      expect(await getRunWorkspace(source, { run: id })).toBeNull();
      expect(await getRunWorkspace(source, { share: shared.shareToken! })).toBeNull();
      expect(await getRunWorkspace(source, { legacy: "original" })).toBeNull();
      expect(await getPublicLegacyRunSummary("original")).toBeNull();
      const denied = { ok: false, code: "unavailable" };
      expect(await revokeExplorerRunShare(ref)).toMatchObject(denied);
      expect(await setExplorerRunShared({ ...ref, shared: false })).toMatchObject(denied);
      expect(await setExplorerRunShared({ ...ref, shared: true })).toMatchObject(denied);
      expect(await saveExplorerRun({ ...draft, profileId: playerId, scopeKey, ...ref })).toMatchObject(denied);
      expect(await saveExplorerRun({ ...draft, profileId: playerId, scopeKey, copyOf: ref })).toMatchObject(denied);
      expect(await prisma.explorerQuestRun.findUnique({ where: { id } }))
        .toMatchObject({ revision: shared.revision, shareToken: shared.shareToken });
    }
    // Both scope strings now agree, but the original still points at a challenge.
    await prisma.playerQuestPlan.update({ where: { id: "original" }, data: { scopeKey: "base" } });
    expect(await getMyExplorerRunSnapshot(id)).toBeNull();
    expect(await setExplorerRunShared({ ...ref, shared: false })).toMatchObject({ ok: false, code: "unavailable" });
    expect(await prisma.explorerQuestRun.count()).toBe(1);
  });

  it("pins a copied challenge's active route and never discloses a private continuation after an endpoint edit", async () => {
    const input = await makeLegacy({ challenge: true, partial: true });
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    const original = success(await setExplorerRunShared({ id, revision: 1, shared: true }));
    const content = {
      ...draft, title: "Short challenge", choices: input.choices, inactiveChoices: input.inactiveChoices,
      scopeKey: input.scopeKey, selections: input.selections, synergyChampionIds: input.synergyChampionIds,
    };
    const duplicate = success(await saveExplorerRun({ ...content, copyOf: { id, revision: original.revision } }));
    const copy = success(await setExplorerRunShared({ id: duplicate.id, revision: 1, shared: true }));
    expect((await getMyExplorerRunSnapshot(copy.id, true))?.route?.fights).toMatchObject([{ id: "boss", number: null }]);
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { isVisible: false } });
    vi.mocked(loadPlanSource).mockClear();
    expect(await getMyExplorerRunSnapshot(copy.id, true)).toEqual(await getMyExplorerRunSnapshot(copy.id));
    expect(loadPlanSource).not.toHaveBeenCalled();
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { isVisible: true } });
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { title: "Clarified wording" } });
    await prisma.questEncounter.update({ where: { id: "old-fight" }, data: { tips: "New tip" } });
    for (const run of [original, copy]) {
      expect((await getRunWorkspace(source, { run: run.id }))?.run?.selections.boss.revivesUsed).toBe(7);
      const read = await getRunWorkspace(source, { share: run.shareToken! });
      expect(read?.run?.selections).toEqual({});
      expect(JSON.stringify(read)).not.toContain("ruleDigest");
    }

    await prisma.questObjective.update({ where: { id: "challenge" }, data: { endpointEncounterId: null } });
    for (const run of [original, copy]) {
      const ref = { id: run.id, revision: run.revision };
      expect(await getRunWorkspace(source, { run: run.id })).toBeNull();
      expect(await getRunWorkspace(source, { share: run.shareToken! })).toBeNull();
      expect(await saveExplorerRun({ ...content, ...ref })).toMatchObject({ ok: false });
      expect(await saveExplorerRun({ ...content, copyOf: ref })).toMatchObject({ ok: false });
      expect(await setExplorerRunShared({ ...ref, shared: true })).toMatchObject({ ok: false });
      const recovery = await getMyExplorerRunSnapshot(run.id);
      expect(recovery?.selections.boss.revivesUsed).toBe(7);
      expect(JSON.stringify(recovery)).not.toContain("ruleDigest");
      expect(success(await setExplorerRunShared({ ...ref, shared: false })).shareToken).toBeNull();
    }
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    await prisma.questObjective.update({ where: { id: "challenge" }, data: { endpointEncounterId: "old-start" } });
    for (const run of [original, copy]) {
      expect(await getRunWorkspace(source, { share: run.shareToken! })).toBeNull();
      expect((await getRunWorkspace(source, { run: run.id }))?.run?.selections.boss.revivesUsed).toBe(7);
    }
  });

  it("locks the parent definition and player plan together and releases both on rollback", async () => {
    const input = await makeLegacy();
    await expect(prisma.$transaction(async tx => {
      await importExplorerRun(tx, input);
      await expect(prisma.$queryRaw`SELECT id FROM "QuestPlan" WHERE id = 'run-legacy' FOR UPDATE NOWAIT`)
        .rejects.toMatchObject({ meta: { code: "55P03" } });
      await expect(prisma.$queryRaw`SELECT id FROM "PlayerQuestPlan" WHERE id = 'original' FOR UPDATE NOWAIT`)
        .rejects.toMatchObject({ meta: { code: "55P03" } });
      throw new Error("Intentional rollback");
    })).rejects.toThrow("Intentional rollback");
    expect(await prisma.explorerQuestRun.count()).toBe(0);
    expect(await prisma.playerQuestEncounter.count()).toBe(1);
    expect(await prisma.$transaction(tx => importExplorerRun(tx, input))).toMatchObject({ created: true });
  });

  it("reloads tag requirements after projection before validating or writing a legacy import", async () => {
    const input = await makeLegacy();
    const binding = session.binding!;
    const projected = (await loadBoundPlanGuides(source, binding, prisma))!;
    const changed = await prisma.tag.create({ data: { name: "New restriction", category: "Organization" } });
    await prisma.questEncounter.update({
      where: { id: "old-fight" }, data: { requiredTags: { set: [{ id: changed.id }] } },
    });
    for (const migration of [validateExplorerRunImport, importExplorerRun]) {
      await expect(prisma.$transaction(async tx => {
        await migration(tx, input, projected, binding);
      })).rejects.toMatchObject({ code: "stale" });
    }
    expect(await prisma.explorerQuestRun.count()).toBe(0);
    expect(await prisma.playerQuestEncounter.count()).toBe(1);
    await prisma.questEncounter.update({
      where: { id: "old-fight" }, data: { requiredTags: { set: [] }, tips: "Only the wording changed" },
    });
    const imported = await prisma.$transaction(tx => importExplorerRun(tx, input, projected, binding));
    expect(imported.created).toBe(true);
    expect((await getRunWorkspace(source, { run: imported.id }))?.run?.selections).toEqual(input.selections);
  });

  it("rejects unpublished, changed or detached originals without losing progress", async () => {
    const input = await makeLegacy();
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "DRAFT" } });
    await expect(prisma.$transaction(tx => importExplorerRun(tx, input))).rejects.toThrow();
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "VISIBLE" } });
    const { id } = await prisma.$transaction(tx => importExplorerRun(tx, input));
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { title: "Updated display title" } });
    expect(await getPublicLegacyRunSummary("original")).toMatchObject({ id });
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "ARCHIVED" } });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    await prisma.questPlan.update({ where: { id: "run-legacy" }, data: { status: "VISIBLE" } });
    const binding = session.binding;
    session.binding = null;
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    session.binding = binding;
    await prisma.playerQuestEncounter.updateMany({ where: { playerQuestPlanId: "original" }, data: { revivesUsed: 8 } });
    expect(await getPublicLegacyRunSummary("original")).toBeNull();
    expect(await getRunWorkspace(source, { run: id })).toBeNull();
    expect(await saveExplorerRun({ ...draft, id, revision: 1 })).toMatchObject({ ok: false, code: "unavailable" });
    await expect(prisma.$transaction(tx => importExplorerRun(tx, input))).rejects.toThrow();
    expect(await prisma.explorerQuestRun.count()).toBe(1);
    expect(await prisma.playerQuestPlan.count()).toBe(1);
  });
});

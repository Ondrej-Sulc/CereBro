import type { PrismaClient } from "@prisma/client";
import { findQuest, loadQuestMap } from "@cerebro/core/data/game-quests";
import { describe, expect, it, vi } from "vitest";
import { projectQuestSource } from "../explorer-planning/graph";
import { basePlanGuide } from "../explorer-planning/guide-rules";
import { resolveRoute } from "../explorer-planning/route";
import { loadPlanSource } from "../explorer-planning/source";
import { getRunChampions } from "./catalog";
import { readCurrentRun, ruleDigest, type RunRecord } from "./records";
import { encodeState } from "./state";
import { saveRun, setRunShared } from "./store";
import { champions } from "./test-fixtures";
import type { RunProgress } from "./types";

vi.mock("../explorer-planning/source", () => ({ loadPlanSource: vi.fn() }));
vi.mock("./catalog", () => ({ getRunChampions: vi.fn() }));

// Simulate rows saved before route checks. Keep the actual input parsers,
// guide resolution, active projection, digest and validation in the write path.
async function fixture(questId: string) {
  const quest = findQuest(questId), map = await loadQuestMap(questId);
  if (!quest || !map) throw new Error("Missing quest " + questId);
  const source = projectQuestSource(quest, map);
  const route = resolveRoute(source, { pathIndex: 0 });
  const guide = basePlanGuide(source);
  const counter = { championId: 1, stars: 7 };
  const fight = { counter, prefight: null, revivesUsed: 2 };
  const progress: RunProgress = {
    choices: route.choices, inactiveChoices: {}, synergyChampionIds: [],
    selections: { [route.encounters[0].id]: fight, [route.encounters[1].id]: fight },
  };
  const row: RunRecord = {
    id: "original", playerId: "owner", revision: 1, updatedAt: new Date(), shareToken: null,
    sourceKey: source.key, sourceRef: source.ref, sourceVersion: source.version,
    scopeKey: "base", title: "Previous run", importedFromId: null, importedFrom: null, sourceDigest: null,
    state: { ...encodeState(progress), ruleDigest: ruleDigest(source, guide, route) },
  };
  const input = {
    ...progress, title: row.title, profileId: row.playerId, ref: source.ref, scopeKey: row.scopeKey,
    sourceVersion: row.sourceVersion,
  };
  const original = { id: row.id, revision: row.revision };
  const copy = { ...input, copyOf: original, createKey: "a8691be8-a366-4ac4-a37f-6bed8d12b9ae" };
  vi.mocked(loadPlanSource).mockResolvedValue(source);
  vi.mocked(getRunChampions).mockResolvedValue(champions);
  const explorerQuestRun = {
    findUnique: vi.fn(({ where }) => where.id === row.id ? row : null),
    findUniqueOrThrow: vi.fn(() => row),
    updateMany: vi.fn(() => ({ count: 1 })),
    create: vi.fn(({ data }) => ({ ...row, ...data, shareToken: null })),
  };
  const tx = { explorerQuestRun, $executeRaw: vi.fn(), $queryRaw: vi.fn() };
  const db = { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) } as unknown as PrismaClient;
  return { db, row, source, original, input, copy, explorerQuestRun };
}

describe("eligibility at the persistence boundary", () => {
  it.each([
    ["me_wheelfate2025_1", /2024/],
    ["me_crucible_ch02_q02", /same champion rarity/],
  ] as const)("rechecks a copy and a new share of %s without losing old progress", async (questId, error) => {
    const { db, row, source, original, input, copy, explorerQuestRun } = await fixture(questId);
    await expect(saveRun(db, row.playerId, copy)).rejects.toThrow(error);
    await expect(setRunShared(db, row.playerId, { ...original, shared: true })).rejects.toThrow(error);
    expect(explorerQuestRun.create).not.toHaveBeenCalled();
    expect(explorerQuestRun.updateMany).not.toHaveBeenCalled();

    await expect(saveRun(db, row.playerId, { ...input, ...original, title: "Rename" }))
      .resolves.toMatchObject({ selections: input.selections });
    expect(explorerQuestRun.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ state: row.state, title: "Rename" }),
    }));
    await expect(saveRun(db, row.playerId, { ...copy, selections: {} }))
      .resolves.toMatchObject({ selections: {}, shareToken: null });

    row.shareToken = "x".repeat(43);
    await expect(readCurrentRun(db, source, row, true)).resolves.toMatchObject({
      id: "shared", shareToken: null, inactiveChoices: {}, selections: input.selections,
    });
    await expect(setRunShared(db, row.playerId, { ...original, shared: false }))
      .resolves.toMatchObject({ shareToken: null });
    expect(explorerQuestRun.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ shareToken: null }),
    }));
  });
});

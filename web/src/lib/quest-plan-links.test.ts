import { describe, expect, it } from "vitest";
import { explorerPlanHref, hasExactLegacyScope, importedPlanHref, personalQuestHref } from "./quest-plan-links";

const ref = { kind: "tower", towerId: "challenge", blockNumber: 3 } as const;
const objective = {
  id: "objective", slug: "challenge", title: "Challenge", questPlanId: "quest", isVisible: true,
};
const identity = {
  id: "original", playerId: "player", questPlanId: "quest", scopeKey: "objective:objective",
  questObjectiveId: "objective", questObjective: objective,
};
const linked = {
  id: "private-run", playerId: "player", importedFromId: "original", scopeKey: "objective:objective",
  sourceKey: "tower:challenge:block:3", sourceRef: ref, sourceVersion: "v1",
};
const plan = { ...identity, explorerRun: linked };
const base = { ...plan, scopeKey: "base", questObjectiveId: null, questObjective: null, explorerRun: { ...linked, scopeKey: "base" } };
const shared = { id: linked.id, ref, scopeKey: "base", sourceVersion: "v1", title: "Run", revision: 1, updatedAt: "" };

describe("legacy plan addresses", () => {
  it("uses only the exact original for a public link and the owner's run ID for a personal link", () => {
    expect(importedPlanHref(plan, { shared: { ...shared, scopeKey: plan.scopeKey } })).toBeNull();
    expect(importedPlanHref(base, { shared })).toBe("/quests/towers/challenge?block=3&plan=1&legacy=original");
    expect(importedPlanHref(plan, { owner: "player" })).toBe("/quests/towers/challenge?block=3&plan=1&run=private-run");
    expect(importedPlanHref(base, { shared: null })).toBeNull();
    expect(importedPlanHref(plan, { owner: "other-profile" })).toBeNull();
    expect(personalQuestHref("q", "choice & 2")).toBe("/planning/quests/q?objective=choice%20%26%202");
    expect(explorerPlanHref({ kind: "quest", questId: "a quest" }, { run: "x&share=bad" }))
      .toBe("/quests/a%20quest?plan=1&run=x%26share%3Dbad");
  });

  it("rejects a changed objective or mismatched base identity", () => {
    expect(hasExactLegacyScope({ ...identity, scopeKey: "base", questObjective: null, questObjectiveId: null })).toBe(true);
    for (const mismatch of [
      { scopeKey: "base" }, { questPlanId: "other" }, { questObjectiveId: "other" }, { questObjective: null },
      { questObjective: { ...objective, isVisible: false } }, { questObjectiveId: null, scopeKey: "base" },
    ]) expect(hasExactLegacyScope({ ...identity, ...mismatch })).toBe(false);
  });

  it("rejects malformed or mismatched stored linkage and never interprets it as base", () => {
    for (const mismatch of [
      { id: "" }, { playerId: "other" }, { importedFromId: "another" }, { sourceKey: "quest:challenge" },
      { scopeKey: "base" }, { sourceRef: null }, { sourceRef: { ...ref, blockNumber: "3" } },
      { sourceRef: { ...ref, blockNumber: -1 } }, { sourceRef: { ...ref, blockNumber: 4 } },
      { sourceRef: { ...ref, questId: "extra" } }, { sourceRef: { kind: "quest", questId: ".." }, sourceKey: "quest:.." },
    ]) {
      const row = { ...plan, explorerRun: { ...linked, ...mismatch } };
      expect(importedPlanHref(row, { owner: "player" })).toBeNull();
      expect(importedPlanHref(row, { shared })).toBeNull();
    }
  });

  it("requires the revalidated public summary to identify this exact run, version and block", () => {
    for (const mismatch of [
      { id: "other" }, { scopeKey: plan.scopeKey }, { sourceVersion: "v2" }, { ref: { ...ref, blockNumber: 4 } },
    ]) expect(importedPlanHref(base, { shared: { ...shared, ...mismatch } })).toBeNull();
  });
});

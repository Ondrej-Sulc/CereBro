import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMyRunPreviews } from "./portraits";
import { resolveRoute } from "../explorer-planning/route";
import { ruleDigest } from "./records";
import { guide, objective, progress, source } from "./test-fixtures";
import type { RunSummary } from "./types";

const mocks = vi.hoisted(() => ({ source: vi.fn(), guides: vi.fn(), profile: vi.fn(), project: vi.fn(), champions: vi.fn() }));
vi.mock("../explorer-planning/source", () => ({ loadPlanSource: mocks.source }));
vi.mock("../explorer-planning/guides", () => ({ loadPlanGuides: mocks.guides }));
vi.mock("../auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.profile }));
vi.mock("../prisma", () => ({ prisma: {
  $queryRaw: mocks.project,
  champion: { findMany: mocks.champions },
} }));

const run: RunSummary = {
  id: "run-a", revision: 3, ref: source.ref, scopeKey: "base",
  title: "Private title", sourceVersion: source.version, updatedAt: "2026-03-08T10:00:00Z",
};
const row = {
  id: run.id, revision: run.revision, choices: progress.choices,
  ruleDigest: ruleDigest(source, guide, resolveRoute(source, { choices: progress.choices })),
  assignments: { a: [2, 7], boss: [9, 9], d: [1, 2], b: [5, 1] }, synergies: [5, 7],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.source.mockResolvedValue(source);
  mocks.guides.mockResolvedValue([guide]);
  mocks.profile.mockResolvedValue({ id: "owner" });
  mocks.project.mockResolvedValue([row]);
  mocks.champions.mockResolvedValue([1, 2, 5, 7, 9].map(id => ({
    id, name: "Champ " + id, images: { p_64: "/icons/" + id + ".png" },
  })));
});

describe("My Plans portrait projection", () => {
  it("does no reads for an empty list and skips guest and invalid requests", async () => {
    expect(await getMyRunPreviews([])).toEqual(new Map());
    expect(mocks.profile).not.toHaveBeenCalled();
    mocks.profile.mockResolvedValueOnce(null);
    expect(await getMyRunPreviews([run])).toEqual(new Map());
    expect(await getMyRunPreviews([{ ...run, revision: -1 }, { ...run, id: "" }])).toEqual(new Map());
    expect(mocks.project).not.toHaveBeenCalled();
    expect(mocks.champions).not.toHaveBeenCalled();
  });

  it("shares a map and guide lookup, counts repeated picks and excludes other paths from the team", async () => {
    const second = { ...run, id: "run-b", revision: 1 };
    mocks.project.mockResolvedValue([row, {
      ...row, id: second.id, revision: 1, assignments: { a: [7, 9], boss: [7, null] }, synergies: [2],
    }]);
    const teams = await getMyRunPreviews([run, second, run]);
    expect(teams.get(run.id)?.picks.map(p => p.id)).toEqual([2, 9, 7, 5]);
    expect(teams.get(run.id)?.otherPicks.map(p => p.id)).toEqual([1]);
    expect(teams.get(second.id)?.picks.map(p => p.id)).toEqual([7, 9, 2]);
    expect(teams.get(second.id)?.progress).toEqual({ picked: 2, total: 2 });
    expect(mocks.source).toHaveBeenCalledExactlyOnceWith(source.ref, { portraits: false });
    expect(mocks.guides).toHaveBeenCalledTimes(1);
    expect(mocks.project).toHaveBeenCalledTimes(1);
    const [, boundRuns, owner] = mocks.project.mock.calls[0];
    expect(owner).toBe("owner");
    expect(JSON.parse(boundRuns)).toMatchObject([{ id: run.id, revision: 3 }, { id: second.id, revision: 1 }]);
    expect(mocks.champions).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: [2, 9, 7, 5, 1] }, isPlayable: true },
      select: { id: true, name: true, images: true },
    });
  });

  it("uses the current guide endpoint and omits unavailable or changed guides", async () => {
    const challenge = { ...run, scopeKey: objective.scopeKey };
    const route = resolveRoute(source, { rules: objective.rules });
    mocks.project.mockResolvedValue([{
      ...row, choices: route.choices, ruleDigest: ruleDigest(source, objective, route),
      assignments: { c: [null, 2], boss: [9, 5] }, synergies: [],
    }]);
    expect(await getMyRunPreviews([challenge])).toEqual(new Map());
    mocks.guides.mockResolvedValueOnce([{ ...objective, teamLimit: 3 }]);
    expect(await getMyRunPreviews([challenge])).toEqual(new Map());
    mocks.guides.mockResolvedValueOnce([objective]);
    expect((await getMyRunPreviews([challenge])).get(run.id)).toMatchObject({
      progress: { picked: 0, total: 1 }, picks: [{ id: 2 }], otherPicks: [{ id: 5 }, { id: 9 }],
    });
  });

  it("isolates failed maps and invalid choices from other runs", async () => {
    const missing: RunSummary = { ...run, id: "missing", ref: { kind: "quest", questId: "missing" } };
    const broken = { ...run, id: "broken" };
    mocks.source.mockRejectedValueOnce(new Error("Unavailable map"));
    mocks.project.mockResolvedValue([{ ...row, id: missing.id }, { ...row, id: broken.id, choices: {} }, row]);
    expect([...(await getMyRunPreviews([missing, broken, run])).keys()]).toEqual([run.id]);
  });

  it("ignores stale, unrequested and malformed IDs before looking up champions", async () => {
    mocks.project.mockResolvedValue([
      { ...row, revision: 4 }, { ...row, id: "other" },
      { ...row, assignments: { a: ["2", null] } }, { ...row, assignments: { gone: [1, 2] } },
      { ...row, synergies: [0, -1, 2.5, 2147483648, "2", null] },
      { ...row, ruleDigest: "0".repeat(64) },
    ]);
    expect(await getMyRunPreviews([run])).toEqual(new Map());
    mocks.project.mockResolvedValue([row]);
    expect(await getMyRunPreviews([{ ...run, sourceVersion: "old" }])).toEqual(new Map());
    expect(mocks.champions).not.toHaveBeenCalled();
  });

  it("retains names for missing or unsafe artwork, without leaking any other fields", async () => {
    mocks.champions.mockResolvedValue([
      { id: 2, name: "Local", images: { p_64: "/local.png", p_128: "/larger.png" }, extra: "private" },
      { id: 9, name: "Missing", images: {} },
      { id: 7, name: "Unsafe", images: { p_64: "//unexpected.invalid/" } },
      { id: 5, name: "Remote", images: { p_128: "https://storage.googleapis.com/icons/5.png" } },
    ]);
    expect((await getMyRunPreviews([run])).get(run.id)?.picks).toEqual([
      { id: 2, name: "Local", imageUrl: "/local.png" },
      { id: 9, name: "Missing", imageUrl: null },
      { id: 7, name: "Unsafe", imageUrl: null },
      { id: 5, name: "Remote", imageUrl: "https://storage.googleapis.com/icons/5.png" },
    ]);
  });

  it("keeps verified progress if artwork lookup fails", async () => {
    mocks.champions.mockRejectedValue(new Error("unavailable"));
    expect((await getMyRunPreviews([run])).get(run.id)).toEqual({
      progress: { picked: 2, total: 2 }, picks: [], otherPicks: [],
    });
  });

  it.each(["profile", "project", "source", "guides"] as const)("keeps runs accessible on %s failure", async key => {
    mocks[key].mockRejectedValue(new Error("unavailable"));
    expect(await getMyRunPreviews([run])).toEqual(new Map());
  });
});

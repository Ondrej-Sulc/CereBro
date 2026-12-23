import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMyRunPortraits } from "./portraits";
import type { RunSummary } from "./types";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), project: vi.fn(), champions: vi.fn() }));
vi.mock("../auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.profile }));
vi.mock("../prisma", () => ({ prisma: {
  $queryRaw: mocks.project,
  champion: { findMany: mocks.champions },
} }));

const run: RunSummary = {
  id: "run-a", revision: 3, ref: { kind: "quest", questId: "quest" }, scopeKey: "base",
  title: "Private title", sourceVersion: "private-version", updatedAt: "2026-03-08T10:00:00Z",
};
const row = { id: run.id, revision: run.revision, counters: [9, 2, 9], prefights: [7, 9], synergies: [5, 1, 7] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.profile.mockResolvedValue({ id: "owner" });
  mocks.project.mockResolvedValue([row]);
  mocks.champions.mockResolvedValue([1, 2, 5, 7, 9].map(id => ({
    id, name: "Champ " + id, images: { p_64: "/icons/" + id + ".png" },
  })));
});

describe("My Plans portrait projection", () => {
  it("does no reads for an empty list and skips guest and invalid requests", async () => {
    expect(await getMyRunPortraits([])).toEqual(new Map());
    expect(mocks.profile).not.toHaveBeenCalled();
    mocks.profile.mockResolvedValueOnce(null);
    expect(await getMyRunPortraits([run])).toEqual(new Map());
    expect(await getMyRunPortraits([{ ...run, revision: -1 }, { ...run, id: "" }])).toEqual(new Map());
    expect(mocks.project).not.toHaveBeenCalled();
    expect(mocks.champions).not.toHaveBeenCalled();
  });

  it("batches exact revisions and ranks distinct counters before pre-fights and saved synergies", async () => {
    const second = { ...run, id: "run-b", revision: 1 };
    mocks.project.mockResolvedValue([row, {
      id: second.id, revision: 1, counters: [7], prefights: [9], synergies: [2],
    }]);
    const teams = await getMyRunPortraits([run, second, run]);
    expect(teams.get(run.id)?.map(p => p.id)).toEqual([2, 9, 7, 5, 1]);
    expect(teams.get(second.id)?.map(p => p.id)).toEqual([7, 9, 2]);
    expect(mocks.project).toHaveBeenCalledTimes(1);
    const [, boundRuns, owner] = mocks.project.mock.calls[0];
    expect(owner).toBe("owner");
    expect(JSON.parse(boundRuns)).toEqual([{ id: run.id, revision: 3 }, { id: second.id, revision: 1 }]);
    expect(mocks.champions).toHaveBeenCalledTimes(1);
    expect(mocks.champions).toHaveBeenCalledWith({
      where: { id: { in: [2, 9, 7, 5, 1] }, isPlayable: true },
      select: { id: true, name: true, images: true },
    });
  });

  it("ignores stale, unrequested and malformed IDs before looking up champions", async () => {
    mocks.project.mockResolvedValue([
      { ...row, revision: 4 }, { ...row, id: "other" },
      { ...row, counters: [0, -1, 2.5, 2147483648, "2", null], prefights: {}, synergies: null },
    ]);
    expect(await getMyRunPortraits([run])).toEqual(new Map());
    expect(mocks.champions).not.toHaveBeenCalled();
  });

  it("retains names for missing or unsafe artwork, without leaking any other fields", async () => {
    mocks.champions.mockResolvedValue([
      { id: 2, name: "Local", images: { p_64: "/local.png", p_128: "/larger.png" }, extra: "private" },
      { id: 9, name: "Missing", images: {} },
      { id: 7, name: "Unsafe", images: { p_64: "//unexpected.invalid/" } },
      { id: 5, name: "Remote", images: { p_128: "https://storage.googleapis.com/icons/5.png" } },
    ]);
    expect((await getMyRunPortraits([run])).get(run.id)).toEqual([
      { id: 2, name: "Local", imageUrl: "/local.png" },
      { id: 9, name: "Missing", imageUrl: null },
      { id: 7, name: "Unsafe", imageUrl: null },
      { id: 5, name: "Remote", imageUrl: "https://storage.googleapis.com/icons/5.png" },
    ]);
  });

  it.each(["profile", "project", "champions"] as const)("keeps runs accessible on %s failure", async key => {
    mocks[key].mockRejectedValue(new Error("unavailable"));
    expect(await getMyRunPortraits([run])).toEqual(new Map());
  });
});

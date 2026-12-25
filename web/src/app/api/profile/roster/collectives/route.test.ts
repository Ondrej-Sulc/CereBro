import { beforeEach, expect, it, vi } from "vitest";
import { readCollectives } from "@/lib/strongest-team/settings";
import { PATCH } from "./route";

const { requester, upsert } = vi.hoisted(() => ({ requester: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: requester }));
vi.mock("@/lib/prisma", () => ({ prisma: { playerCollectiveSettings: { upsert } } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const auto = { cosmic: null, tech: null, skill: null, mutant: null, science: null, mystic: null };
beforeEach(() => {
  vi.clearAllMocks();
  requester.mockResolvedValue({ id: "owner" });
  upsert.mockImplementation(({ update }) => ({ ...auto, enabled: true, cosmic: 12, ...update }));
});

function patch(change: unknown, playerId = "owner") {
  return PATCH(new Request("http://localhost/api/profile/roster/collectives", {
    method: "PATCH",
    body: JSON.stringify({ playerId, change }),
  }));
}

it("rejects a stale profile or signed-out request before writing", async () => {
  expect((await patch({ reset: true }, "other")).status).toBe(409);
  requester.mockResolvedValueOnce(null);
  expect((await patch({ enabled: false })).status).toBe(401);
  expect(upsert).not.toHaveBeenCalled();
});

it("validates the class, rank range and one change per request", async () => {
  for (const change of [
    { className: "SUPERIOR", rank: 5 }, { className: "TECH", rank: 26 },
    { className: "SCIENCE", rank: -1 }, { className: "TECH", rank: 1.5 },
    { enabled: "true" }, { reset: true, enabled: true },
  ]) expect((await patch(change)).status).toBe(400);
  expect(upsert).not.toHaveBeenCalled();
});

it("patches only the requested rank, distinguishing off from auto", async () => {
  expect(readCollectives(null)).toEqual({ enabled: true, overrides: {} });
  for (const rank of [25, 0, null]) {
    const response = await patch({ className: "TECH", rank });
    expect(upsert).toHaveBeenLastCalledWith({
      where: { playerId: "owner" }, create: { playerId: "owner", tech: rank }, update: { tech: rank },
    });
    expect(await response.json()).toEqual({
      enabled: true, overrides: rank === null ? { COSMIC: 12 } : { COSMIC: 12, TECH: rank },
    });
  }
});

it("keeps ranks while disabled and clears all six on reset", async () => {
  expect(await (await patch({ enabled: false })).json()).toEqual({ enabled: false, overrides: { COSMIC: 12 } });
  expect(await (await patch({ reset: true })).json()).toEqual({ enabled: true, overrides: {} });
  expect(upsert.mock.lastCall?.[0].update).toEqual(auto);
});

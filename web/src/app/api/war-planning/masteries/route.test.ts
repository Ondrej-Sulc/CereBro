import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), war: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: { war: { findFirst: mocks.war } } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const read = (bg = 1) => GET(new NextRequest("https://example.com/api/war-planning/masteries?warId=w&battlegroup=" + bg));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue({ id: "p", allianceId: "ours" });
});

it("limits setups to current members of the viewer's own alliance and war", async () => {
  mocks.actor.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "p", isBotAdmin: true });
  expect((await read()).status).toBe(401);
  expect((await read()).status).toBe(403);
  expect((await read(4)).status).toBe(400);
  expect(mocks.war).not.toHaveBeenCalled();
  mocks.war.mockResolvedValueOnce(null);
  expect((await read()).status).toBe(404);
  expect(mocks.war).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "w", allianceId: "ours", alliance: { members: { some: { id: "p" } } } },
  }));
});

it("returns only saved setup fields and other groups' assignment rules", async () => {
  const ranks = { recoil: 0 };
  const masteryRequirements = [{ id: "recoil", rank: 0, mode: "disabled" }];
  mocks.war.mockResolvedValueOnce({
    alliance: { members: [{ id: "p", masteryPresets: [{
      id: "private", name: "One", slot: 1, ranks, updatedAt: new Date(), revision: 3, isDefense: true,
    }] }] },
    fights: [{ playerId: "p", node: { nodeNumber: 8 }, battlegroup: 2, masteryRequirements }],
  });
  const result = await read();
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(mocks.war.mock.calls[0][0].select.fights.where).toMatchObject({ attemptOfId: null, battlegroup: { not: 1 } });
  expect(await result.json()).toEqual({
    setups: [{ playerId: "p", name: "One", slot: 1, ranks }],
    assignments: [{ playerId: "p", node: 8, battlegroup: 2, masteryRequirements }],
  });
});

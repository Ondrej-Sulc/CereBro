import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { viewer, findMany } = vi.hoisted(() => ({ viewer: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: viewer }));
vi.mock("@/lib/prisma", () => ({ prisma: { playerMasteryPreset: { findMany } } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const url = "https://example.com/api/alliance/masteries";
const member = { id: "viewer", allianceId: "home", isOfficer: false, isBotAdmin: false };

beforeEach(() => {
  vi.resetAllMocks();
  viewer.mockResolvedValue(member);
  findMany.mockResolvedValue([]);
});

it.each([
  { profile: null, status: 401 },
  { profile: { ...member, allianceId: null }, status: 403 },
  { profile: { ...member, isBotAdmin: true, allianceId: null }, status: 403 },
])("denies access without an active alliance membership ($profile)", async ({ profile, status }) => {
  viewer.mockResolvedValue(profile);
  const response = await GET(new Request(url));
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(findMany).not.toHaveBeenCalled();
});

it.each([false, true])("scopes defense reads to current membership regardless of query parameters or elevated roles (%s)", async elevated => {
  viewer.mockResolvedValue({ ...member, isOfficer: elevated, isBotAdmin: elevated });
  const response = await GET(new Request(url + "?allianceId=other&playerId=outsider&isDefense=false"));
  expect(findMany).toHaveBeenCalledWith({
    where: {
      isDefense: true,
      player: {
        allianceId: "home",
        alliance: { members: { some: { id: "viewer" } } },
      },
    },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ allianceId: "home", setups: [] });
});

it("returns only comparison data, preserving sparse ranks and explicit zeroes", async () => {
  const updatedAt = new Date("2026-12-26T14:00:00Z");
  const row = {
    playerId: "teammate", id: "internal", name: "Defense", slot: 2, revision: 3,
    catalogVersion: "v1", isDefense: true, updatedAt, ranks: { limber: 0, strength: 1 },
  };
  findMany.mockResolvedValue([row, { ...row, playerId: member.id, ranks: {} }]);
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    allianceId: "home",
    setups: [
      { playerId: "teammate", ranks: row.ranks, updatedAt: updatedAt.toISOString() },
      { playerId: member.id, ranks: {}, updatedAt: updatedAt.toISOString() },
    ],
  });
});

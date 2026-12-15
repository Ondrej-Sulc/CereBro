import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), war: vi.fn(), create: vi.fn(), players: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.profile }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findFirst: mocks.war }, uploadToken: { create: mocks.create },
  champion: { findMany: async () => [] }, warNode: { findMany: async () => [] }, player: { findMany: mocks.players },
} }));

const player = { id: "p", allianceId: "ours", isBotAdmin: false };
const fight = { id: "f", nodeId: 107, node: 7, attackerId: 1, defenderId: 2, notes: null,
  prefights: [{ championId: 4, playerId: "p", provider: "Me" }] };
const snapshot = {
  tier: 1, mapType: "STANDARD", season: 69, warNumber: 2, enemy: "Test", tasks: [], extras: [],
  fights: [fight, { ...fight, id: "two", node: 16, nodeId: 116 }, { ...fight, id: "pending", attackerId: null }],
};
const briefings = [{ battlegroup: 2, snapshot }];
const video = { id: "v", status: "PUBLISHED", visibility: "public", description: "My solo", url: "https://youtu.be/123456789ab?t=4" };
const live = { ...fight, battlegroup: 2, death: 1, notes: "draft", prefightChampions: [{ championId: 4 }],
  recordings: [{ position: 0, video }, { position: 1, video: { ...video, id: "private", status: "UPLOADED", url: "https://youtu.be/hidden12345" } }] };
const load = () => POST(new Request("https://example.test/api/upload-session/my-war?warId=w", { method: "POST" }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile.mockResolvedValue(player);
  mocks.create.mockResolvedValue({ token: "form" });
  mocks.players.mockResolvedValue([player]);
});

it("prefills only the active player's complete published fights in order and includes visible existing attempts", async () => {
  mocks.war.mockResolvedValue({ briefings, fights: [
    { ...live, id: "draft-only" }, { ...live, id: "two", nodeId: 116 }, live,
  ] });
  const result = await load();
  expect(result.status).toBe(200);
  expect(mocks.war.mock.calls[0][0]).toMatchObject({
    where: { id: "w", allianceId: "ours", status: "PLANNING", briefings: { some: { playerId: "p" } } },
    select: { fights: { where: { playerId: "p" } }, briefings: { where: { playerId: "p" } } },
  });
  const body = await result.json();
  expect(body.fights.map((f: { id: string }) => f.id)).toEqual(["f", "two"]);
  expect(body.fights[0]).toMatchObject({
    war: { season: 69, warNumber: 2, warTier: 1 }, player: { id: "p" }, death: 1, battlegroup: 2,
    attackerId: 1, defenderId: 2, nodeId: 107, prefightChampions: [{ id: 4 }],
    existingRecordings: [{ id: "v", description: "My solo", key: "youtube:123456789ab" }],
  });
  expect(JSON.stringify(body)).not.toContain("draft");
  expect(JSON.stringify(body)).not.toContain("hidden12345");
  expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ playerId: "p" }) });
});

it("doesn't issue a token for signed-out, unavailable or support-only plans", async () => {
  mocks.profile.mockResolvedValueOnce(null);
  expect((await load()).status).toBe(401);
  expect(mocks.war).not.toHaveBeenCalled();
  mocks.war.mockResolvedValueOnce(null);
  expect((await load()).status).toBe(404);
  mocks.war.mockResolvedValueOnce({ briefings: [{ battlegroup: 2, snapshot: { ...snapshot, fights: [] } }], fights: [] });
  expect((await load()).status).toBe(404);
  expect(mocks.create).not.toHaveBeenCalled();
});

it.each([null, { ...live, attackerId: 3 }, { ...live, prefightChampions: [] }, { ...live, battlegroup: 1 }])(
  "blocks reassigned or changed matchups before issuing a token (%#)", async (changed) => {
    mocks.war.mockResolvedValue({ briefings, fights: [{ ...live, id: "two", nodeId: 116 }, ...(changed ? [changed] : [])] });
    expect((await load()).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  }
);

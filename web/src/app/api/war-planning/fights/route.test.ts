import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { clearCache } from "@/lib/cache";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  db: {
    war: { findUnique: vi.fn() },
    warFight: { findMany: vi.fn() },
    champion: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

import { GET } from "./route";

const champion = { id: 8, name: "Test", images: { p_64: "portrait" }, class: "SCIENCE", tags: [{ id: 1, name: "Hero" }] };
const viewer = { id: "viewer", allianceId: "alliance" };
const fight = {
  id: "fight", node: { nodeNumber: 1 }, attackerId: 8, defenderId: null, death: 0,
  prefightChampions: [{ id: "prefight", championId: 8, player: null }],
  video: { id: "video", status: "PLANNING", visibility: "alliance", submittedById: viewer.id },
  recordings: [],
};
function read(validator?: string) {
  return GET(new NextRequest("https://cerebro.example/api/war-planning/fights?warId=w&battlegroup=1", {
    headers: validator ? { "If-None-Match": validator } : {},
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  clearCache("", true);
  mocks.actor.mockResolvedValue(viewer);
  mocks.db.war.findUnique.mockResolvedValue({ allianceId: viewer.allianceId });
  mocks.db.warFight.findMany.mockResolvedValue([fight]);
  mocks.db.champion.findMany.mockResolvedValue([champion]);
});

it("returns a bodyless private 304 only for a matching authorized representation", async () => {
  const first = await read();
  expect(first.status).toBe(200);
  expect(first.headers.get("cache-control")).toBe("private, no-store");
  expect(await first.json()).toMatchObject([{
    attacker: champion, defender: null, videoIds: ["video"],
    prefightChampions: [{ id: 8, fightPrefightId: "prefight", images: champion.images }],
  }]);
  const tag = first.headers.get("etag")!;
  expect(tag).toMatch(/^W\/"[^"]+"$/);
  const repeated = await read(tag);
  expect(repeated.status).toBe(304);
  expect(repeated.headers.get("etag")).toBe(tag);
  expect(repeated.headers.get("cache-control")).toBe("private, no-store");
  expect(repeated.body).toBeNull();
  expect(mocks.db.warFight.findMany).toHaveBeenCalledTimes(2);
  expect(mocks.db.champion.findMany).toHaveBeenCalledOnce();
  expect(mocks.db.champion.findMany.mock.calls[0][0].select).not.toHaveProperty("abilities");
  mocks.db.warFight.findMany.mockResolvedValue([{ ...fight, death: 1 }]);
  const changed = await read(tag);
  expect(changed.status).toBe(200);
  expect(changed.headers.get("etag")).not.toBe(tag);
  expect(await changed.json()).toMatchObject([{ death: 1 }]);
});

it("refreshes mastery rules on the next poll and normalizes legacy fights", async () => {
  const first = await read();
  expect(await first.json()).toMatchObject([{ masteryRequirements: [] }]);
  const masteryRequirements = [{ id: "recoil", rank: 0, mode: "disabled" }];
  mocks.db.warFight.findMany.mockResolvedValue([{ ...fight, masteryRequirements }]);
  const changed = await read(first.headers.get("etag")!);
  expect(changed.status).toBe(200);
  expect(await changed.json()).toMatchObject([{ masteryRequirements }]);
});

it("rechecks recording visibility and alliance membership before considering the validator", async () => {
  const tag = (await read()).headers.get("etag")!;
  mocks.actor.mockResolvedValue({ ...viewer, id: "teammate" });
  const other = await read(tag);
  expect(other.status).toBe(200);
  expect(other.headers.get("etag")).not.toBe(tag);
  expect(await other.json()).toMatchObject([{ videoId: null, videoIds: [] }]);
  mocks.actor.mockResolvedValue({ ...viewer, allianceId: "other" });
  expect((await read(tag)).status).toBe(404);
  mocks.actor.mockResolvedValue(null);
  expect((await read(tag)).status).toBe(401);
  expect(mocks.db.warFight.findMany).toHaveBeenCalledTimes(2);
});

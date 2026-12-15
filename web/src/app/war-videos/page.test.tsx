import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Archive from "./page";
import { GET as previewCount } from "../api/war-videos/count/route";

const mocks = vi.hoisted(() => ({ fights: vi.fn(), viewer: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findMany: async () => [{ season: 65 }] },
  warTactic: { findMany: async () => [] },
  warFight: { findMany: mocks.fights, count: mocks.count },
} }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.viewer }));
vi.mock("@/lib/data/champions", () => ({ getCachedChampionOptions: async () => [] }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn() } }));
vi.mock("@/components/SearchFilters", () => ({ SearchFilters: () => null }));
vi.mock("@/components/UploadFightButton", () => ({ UploadFightButton: () => <button>Attach recording</button> }));

const fight = {
  id: "fight-1", node: { nodeNumber: 7 }, death: 0, playerId: "owner", player: { id: "owner", ingameName: "Tester" },
  war: { season: 65, warNumber: null, warTier: 1, allianceId: "team", alliance: { name: "Team" } },
  attacker: { id: 1, name: "Silk", class: "SCIENCE", images: {} },
  defender: { id: 2, name: "Nova", class: "COSMIC", images: {} },
  prefightChampions: [], createdAt: new Date("2026-03-13"),
};
const publicClip = { id: "public", visibility: "public", status: "PUBLISHED" };
const search = async () => renderToStaticMarkup(await Archive({
  searchParams: Promise.resolve({ defender: "Nova", node: "7", hasVideo: "true" }),
}));

it("links to the first visible recording at the right fight and hides other attempts", async () => {
  mocks.viewer.mockResolvedValue(null);
  mocks.fights.mockResolvedValue([{ ...fight, recordings: [
    { position: 0, video: { id: "secret", visibility: "alliance", status: "PUBLISHED" } },
    { position: 1, video: publicClip },
  ] }]);
  const html = await search();
  expect(html).toContain("/war-videos/public?fight=fight-1");
  expect(html).not.toMatch(/secret|2 videos|Attach recording/);
  expect(html).toContain("/player/owner");
  expect(html).toContain("Offseason");
  expect(html).toContain("Solo");
  expect(mocks.fights.mock.calls[0][0].where.AND).toEqual(expect.arrayContaining([
    { node: { nodeNumber: 7 } }, { defender: { name: { contains: "Nova", mode: "insensitive" } } },
  ]));
});

it("shows one actionable row per fight, including authorized uploads for fights without a video", async () => {
  mocks.viewer.mockResolvedValue({ id: "owner", allianceId: "team" });
  mocks.fights.mockResolvedValue([{ ...fight, video: null, recordings: [], death: 2 }]);
  const html = renderToStaticMarkup(await Archive({ searchParams: Promise.resolve({}) }));
  expect(html.match(/Attach recording/g)).toHaveLength(1);
  expect(html).toContain("2 deaths");
  expect(html).not.toContain('href="#"');
});

it("provides an archive reset when nothing matches", async () => {
  mocks.fights.mockResolvedValue([]);
  expect(await search()).toContain("View all fights");
});

it("uses identical viewer restrictions, filters and display limit for the draft count and results", async () => {
  const filters = { map: "BIG_THING", season: ["69", "67"], war: "0", tier: "1", battlegroup: "0", outcome: "deaths" };
  mocks.viewer.mockResolvedValue({ id: "owner", allianceId: "team" });
  mocks.count.mockResolvedValue(17);
  mocks.fights.mockResolvedValue([]);
  await Archive({ searchParams: Promise.resolve(filters) });
  const url = "https://example.test/api/war-videos/count?map=BIG_THING&season=69&season=67&war=0&tier=1&battlegroup=0&outcome=deaths";
  const response = await previewCount(new Request(url));
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ count: 17 });
  const { where, take } = mocks.fights.mock.lastCall![0];
  expect(mocks.count).toHaveBeenLastCalledWith({ where, take });
  expect(where.AND).toEqual(expect.arrayContaining([
    { war: { status: "FINISHED", mapType: "BIG_THING" } }, { war: { season: { in: [69, 67] } } },
    { war: { warNumber: null } }, { battlegroup: 0 }, { death: { gt: 0 } },
    { OR: expect.arrayContaining([{ war: { allianceId: "team" } }]) },
  ]));
  mocks.viewer.mockResolvedValue(null);
  await previewCount(new Request(url));
  const publicQuery = JSON.stringify(mocks.count.mock.lastCall![0]);
  expect(publicQuery).toContain('"visibility":"public"');
  expect(publicQuery).not.toContain("team");
});

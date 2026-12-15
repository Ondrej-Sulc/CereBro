import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Archive from "./page";

const mocks = vi.hoisted(() => ({ fights: vi.fn(), viewer: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findMany: async () => [{ season: 65 }] },
  warTactic: { findMany: async () => [] },
  warFight: { findMany: mocks.fights },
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

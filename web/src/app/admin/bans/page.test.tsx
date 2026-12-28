import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import AdminBansPage from "./page";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  bans: vi.fn(),
  champions: vi.fn(),
  manager: vi.fn().mockReturnValue(null),
}));
vi.mock("../actions", () => ({ ensureAdmin: mocks.authorize }));
vi.mock("../components/admin-header", () => ({ AdminHeader: () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  seasonBan: { findMany: mocks.bans },
  champion: { findMany: mocks.champions },
} }));
vi.mock("@/components/admin/admin-bans-manager-client", () => ({ default: mocks.manager }));

beforeEach(() => {
  vi.clearAllMocks();
  clearCache("all-champions-", true);
});

it("requires war configuration access before loading bans or picker options", async () => {
  mocks.authorize.mockRejectedValueOnce(new Error("denied"));
  await expect(AdminBansPage()).rejects.toThrow("denied");
  expect(mocks.authorize).toHaveBeenCalledWith("MANAGE_WAR_CONFIG");
  expect(mocks.bans).not.toHaveBeenCalled();
  expect(mocks.champions).not.toHaveBeenCalled();
});

it("passes existing bans through and sends only playable picker fields with resolved portraits", async () => {
  const bans = [{ id: "ban", season: 50, champion: { id: 8, name: "Legacy", images: null } }];
  mocks.bans.mockResolvedValueOnce(bans);
  mocks.champions.mockResolvedValueOnce([
    { id: 7, name: "Alpha", class: "TECH", images: { p_64: "/64.png", p_128: "/128.png", hero: "/hero.png" } },
    { id: 3, name: "Beta", class: "SKILL", images: { p_128: "/other.png" } },
    { id: 8, name: "Delta", class: "COSMIC", images: { p_64: "/small.png", full_primary: "/full.png" } },
    { id: 9, name: "Gamma", class: "MYSTIC", images: null },
  ]);
  renderToStaticMarkup(await AdminBansPage());
  expect(mocks.champions).toHaveBeenCalledWith({
    where: { isPlayable: true }, orderBy: { name: "asc" },
    select: { id: true, name: true, class: true, images: true },
  });
  expect(mocks.manager.mock.calls[0][0]).toStrictEqual({
    initialBans: bans,
    champions: [
      { id: 7, name: "Alpha", class: "TECH", images: { p_64: "/64.png", p_128: "/128.png" } },
      { id: 3, name: "Beta", class: "SKILL", images: { p_64: "/other.png", p_128: "/other.png" } },
      { id: 8, name: "Delta", class: "COSMIC", images: { p_64: "/small.png", p_128: "/full.png" } },
      { id: 9, name: "Gamma", class: "MYSTIC", images: {
        p_64: expect.stringMatching(/^data:image\/gif;/),
        p_128: expect.stringMatching(/^data:image\/gif;/),
      } },
    ],
  });
});

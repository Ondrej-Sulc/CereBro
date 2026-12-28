import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import WarDetailsPage from "./page";

const boundary = vi.hoisted(() => ({
  viewer: vi.fn(),
  members: vi.fn(),
  client: vi.fn((_props: { players: PlayerWithRoster[] }) => null),
}));

vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: boundary.viewer }));
vi.mock("@/lib/prisma", () => {
  const empty = { findMany: async () => [] };
  return { prisma: {
    player: { findMany: boundary.members },
    war: { ...empty, findUnique: async () => ({ allianceId: "a", alliance: {}, season: 1 }) },
    alliance: { findUnique: async () => null },
    champion: empty, championAbilityResistance: empty, warBan: empty, seasonBan: empty,
  } };
});
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn() } }));
vi.mock("@/lib/war-defense-import-access", () => ({ getWarDefenseImportAccess: vi.fn() }));
vi.mock("../actions", () => ({ updateWarFight: vi.fn(), updateWarStatus: vi.fn() }));
vi.mock("@/components/war-planning/war-details-client", () => ({ default: boundary.client }));

it("sends only large rosters as text and filters preferences per viewer before transport", async () => {
  const createdAt = new Date();
  const roster = Array.from({ length: 720 }, (_, i) => ({
    id: `row-${i}`, championId: i % 300 + 1, stars: 7 - Math.floor(i / 300), rank: 3,
    isAscended: false, ascensionLevel: 0, isAwakened: true, sigLevel: i % 201, reservedForAttack: i % 2 === 0,
  }));
  const self = { id: "self", createdAt, roster: roster.slice(0, 1), attackPreferences: [{ championId: 1 }] };
  const other = { id: "other", createdAt, roster, attackPreferences: [{ championId: 2 }] };
  boundary.members.mockResolvedValue([self, other]);
  const page = () => WarDetailsPage({ params: Promise.resolve({ warId: "war" }) });
  boundary.viewer.mockResolvedValue({ id: "self", allianceId: "a", isOfficer: false });
  const memberPage = await page();
  const [first, second] = memberPage.props.players;
  expect(first).toEqual(self);
  expect(second.createdAt).toBe(createdAt);
  expect(second.attackPreferences).toBeUndefined();
  expect(typeof second.roster).toBe("string");
  expect(JSON.parse(second.roster)).toEqual(roster);
  renderToStaticMarkup(memberPage);
  expect(boundary.client.mock.calls[0][0].players).toEqual([self, { ...other, attackPreferences: undefined }]);

  boundary.viewer.mockResolvedValue({ id: "self", allianceId: "a", isOfficer: true });
  renderToStaticMarkup(await page());
  expect(boundary.members).toHaveBeenCalledOnce();
  expect(boundary.client.mock.calls[1][0].players).toEqual([self, other]);
});

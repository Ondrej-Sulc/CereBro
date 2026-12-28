import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const boundary = vi.hoisted(() => ({
  player: { findMany: vi.fn() },
  war: { findMany: vi.fn() },
  warDefensePlan: { findFirst: vi.fn() },
  tag: { findMany: vi.fn() },
  getUserPlayerWithAlliance: vi.fn(),
  client: vi.fn(({ players }: { players: Array<{ ingameName: string }> }) =>
    players.map(player => player.ingameName).join(", ")),
}));
vi.mock("@/lib/prisma", () => ({ prisma: boundary }));
vi.mock("@/lib/auth-helpers", () => boundary);
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/alliance-permissions", () => import("../../../../lib/alliance-permissions"));
vi.mock("@/lib/cache", () => import("../../../../lib/cache"));
vi.mock("@/lib/data/champions", () => ({ getWarPlannerChampions: async () => [] }));
vi.mock("../../defense-actions", () => ({ updateDefensePlacement: vi.fn() }));
vi.mock("@/components/FormPageBackground", () => ({ default: () => null }));
vi.mock("@/components/war-planning/defense-details-client", () => ({
  default: boundary.client,
}));

import DefenseDetailsPage from "./page";
import { clearCache } from "../../../../lib/cache";

beforeEach(() => {
  vi.clearAllMocks();
  clearCache("alliance-members-", true);
  clearCache("distinct-seasons-", true);
  boundary.war.findMany.mockResolvedValue([]);
  boundary.getUserPlayerWithAlliance.mockResolvedValue({ allianceId: "alliance-1", battlegroup: 1, isOfficer: true, isBotAdmin: false });
  boundary.warDefensePlan.findFirst.mockResolvedValue({ id: "plan", allianceId: "alliance-1", alliance: {} });
  boundary.tag.findMany.mockResolvedValue([]);
});

it("loads current members on reopening defense after a bot-side removal and replacement", async () => {
  boundary.player.findMany.mockResolvedValue([{ ingameName: "Departing", roster: [] }]);
  const page = () => DefenseDetailsPage({ params: Promise.resolve({ id: "plan" }) });
  expect(renderToStaticMarkup(await page())).toContain("Departing");

  // A separate bot process changes the shared database without web cache access.
  boundary.player.findMany.mockResolvedValue([{ ingameName: "Replacement", roster: [] }]);
  const reopened = renderToStaticMarkup(await page());
  expect(reopened).toContain("Replacement");
  expect(reopened).not.toContain("Departing");
});

it("restores defense rosters before rendering the existing details client", async () => {
  const roster = Array.from({ length: 10 }, (_, championId) => ({
    id: `row-${championId}`, championId, stars: 7, rank: 4, isAscended: true,
    ascensionLevel: 1, isAwakened: true, sigLevel: 200, reservedForAttack: false,
  }));
  const member = { ingameName: "Defender", createdAt: new Date(), roster };
  boundary.player.findMany.mockResolvedValue([member]);
  renderToStaticMarkup(await DefenseDetailsPage({ params: Promise.resolve({ id: "plan" }) }));
  expect(boundary.client.mock.calls[0][0].players).toEqual([member]);
  expect(member.roster).toBe(roster);
});

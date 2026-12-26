import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { actor, entries, donation, lifetime } = vi.hoisted(() => ({
  actor: vi.fn(), entries: vi.fn(), donation: vi.fn(), lifetime: vi.fn(),
}));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: actor }));
vi.mock("@/lib/data/roster-collection", () => ({ loadRosterEntries: entries }));
vi.mock("@/lib/prisma", () => ({ prisma: { supportDonation: { findFirst: donation, aggregate: lifetime } } }));

const get = (query = "playerId=one&rank=3&stars=7") =>
  GET(new Request("http://localhost/api/profile/roster/coverage-ideas?" + query));

beforeEach(() => {
  vi.clearAllMocks();
  actor.mockResolvedValue({ id: "one", botUserId: "bot", discordId: "discord", allianceId: "alliance" });
  donation.mockResolvedValue(null);
  lifetime.mockResolvedValue({ _sum: { amountMinor: 999 } });
  const champion = { id: 1, name: "Alpha", slug: "alpha", class: "TECH", tags: [], images: {},
    obtainable: ["7"], abilities: [{ type: "IMMUNITY", source: "", synergyChampions: [],
      ability: { name: "Bleed", categories: [] } }] };
  entries.mockResolvedValue({
    roster: [{ id: "copy", championId: 1, playerId: "one", stars: 7, rank: 2, sigLevel: 0, champion }],
    allChampions: [champion, ...Array.from({ length: 10 }, (_, i) => ({
      ...champion, id: i + 2, name: "Threat " + i,
      abilities: [
        { ...champion.abilities[0], type: "ABILITY", source: "Inflict" },
        ...(i < 4 ? champion.abilities : []),
      ],
    }))],
  });
});

it("checks session, active player and valid filters before any support or roster lookup", async () => {
  actor.mockResolvedValueOnce(null);
  expect((await get()).status).toBe(401);
  expect((await get("playerId=another&rank=3&stars=7")).status).toBe(403);
  expect((await get("playerId=one&rank=3.5&stars=7")).status).toBe(400);
  expect((await get("playerId=one&rank=1&stars=8")).status).toBe(400);
  expect(donation).not.toHaveBeenCalled();
  expect(entries).not.toHaveBeenCalled();
});

it("returns only a private locked state without personal support", async () => {
  const response = await get("playerId=one&rank=3&stars=7&supporter=true");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ access: "locked" });
  expect(entries).not.toHaveBeenCalled();
  expect(donation.mock.calls[0][0].where.OR).toEqual([{ playerId: "one" }, { botUserId: "bot" }, { discordId: "discord" }]);
});

it.each(["monthly", "lifetime"])("sends only the scoped plan for %s supporters", async kind => {
  if (kind === "monthly") donation.mockResolvedValue({ id: "donation" });
  else lifetime.mockResolvedValue({ _sum: { amountMinor: 1000 } });
  const response = await get();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body = await response.json();
  expect(entries).toHaveBeenCalledWith({ id: "one", canManageAttackReservations: false });
  expect(body).toMatchObject({ access: "unlocked", plans: { owned: [
    { targetRank: 3, gaps: 1, changes: [{ before: 0, source: "Bleed", row: { eligible: 5 } }] },
  ] } });
  expect(body.plans.targets).toHaveLength(4);
  const [plan] = body.plans.owned;
  expect(plan.entry).not.toHaveProperty("playerId");
  expect(plan.entry.champion).not.toHaveProperty("abilities");
  expect(plan.changes[0].row).not.toHaveProperty("alternatives");
});

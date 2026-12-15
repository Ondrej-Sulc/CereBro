import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), plan: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.profile }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findFirst: mocks.plan }, warFight: { findMany: mocks.history },
  champion: { findMany: async () => [silk, dragon, warlock] },
} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(url); } }));

import MyWarPage from "./page";
import { getMyWar } from "@/lib/data/my-war";

const player = { id: "p", allianceId: "ours", isBotAdmin: false };
const silk = { id: 1, name: "Silk", class: "SCIENCE", images: {} };
const dragon = { id: 2, name: "Dragon Man", class: "MYSTIC", images: {} };
const warlock = { id: 3, name: "Warlock", class: "TECH", images: {} };
const fight = {
  id: "first", node: 4, nodeId: 104, attackerId: silk.id, defenderId: dragon.id,
  notes: "Wait for the link", prefights: [],
};
const snapshot = {
  tier: 1, mapType: "STANDARD", season: 64, warNumber: 7, enemy: "Opponent",
  fights: [fight, { ...fight, id: "second", node: 50, nodeId: 150 }], tasks: [], extras: [],
};
const published = { battlegroup: 2, publishedAt: new Date(), snapshot };
const plan = {
  id: "war", briefings: [published], alliance: { activeDefensePlan: null },
};

async function render(fight?: string) {
  const page = await MyWarPage({ params: Promise.resolve({ warId: "war" }), searchParams: Promise.resolve({ fight }) });
  return new JSDOM(renderToStaticMarkup(page)).window.document;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile.mockResolvedValue(player);
  mocks.plan.mockResolvedValue(plan);
  mocks.history.mockResolvedValue([]);
});

it("requires sign-in and never uses an administrator bypass for a personal briefing", async () => {
  mocks.profile.mockResolvedValueOnce(null);
  await expect(render()).rejects.toThrow("discord-login");
  mocks.profile.mockResolvedValueOnce({ ...player, isBotAdmin: true, allianceId: null });
  expect((await render()).body.textContent).toContain("No active assignments");
  expect(mocks.plan).not.toHaveBeenCalled();
  mocks.profile.mockResolvedValueOnce({ ...player, isBotAdmin: true });
  mocks.plan.mockResolvedValueOnce(null);
  expect((await render("first")).body.textContent).not.toContain("Opponent");
  expect(mocks.plan).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "war", status: "PLANNING", allianceId: "ours" },
    select: expect.objectContaining({ briefings: expect.objectContaining({
      where: { playerId: "p" },
    }) }),
  }));
  expect(mocks.history).not.toHaveBeenCalled();
});

it("suppresses an empty current plan and keeps support tasks separate from attacks", async () => {
  mocks.plan.mockResolvedValueOnce({ ...plan, briefings: [], fights: [fight] });
  expect(await getMyWar(player)).toBeNull();
  expect(mocks.plan.mock.calls[0][0].orderBy[0]).toEqual({ createdAt: "desc" });
  mocks.plan.mockResolvedValueOnce({
    ...plan, briefings: [{ ...published, snapshot: { ...snapshot, fights: [],
      tasks: [{ championId: warlock.id, node: 4, target: "Nova" }], extras: [warlock.id] } }],
    alliance: { activeDefensePlan: { placements: [{ defenderId: warlock.id }] } },
  });
  const doc = await render("first");
  expect(doc.body.textContent).toContain("Warlock for Nova");
  expect(doc.body.textContent).toContain("Also assigned on defense");
  expect(doc.body.textContent).toContain("No attacks assigned");
  expect(doc.body.textContent).not.toContain(fight.notes);
  expect(mocks.history).not.toHaveBeenCalled();
});

it("deduplicates attackers, shows routes and only links assigned nodes", async () => {
  const doc = await render("other-players-fight");
  expect(doc.querySelectorAll("li")).toHaveLength(1);
  expect(doc.body.textContent).toContain("Section 1 · Path 4");
  expect(doc.body.textContent).toContain("Boss");
  expect(doc.body.textContent).toContain("no longer assigned");
  expect(doc.querySelectorAll('a[id^="fight-"]')).toHaveLength(2);
  expect(mocks.history).toHaveBeenCalledTimes(1);
});

it("pairs the route with its first matchup and preserves the list on direct fight links", async () => {
  const overview = await render();
  expect(overview.querySelector('[data-detail="false"] #matchup-title')?.textContent).toBe("Node 4");
  expect(overview.querySelector('[aria-current="true"]')?.id).toBe("fight-first");
  expect(overview.querySelector('nav a[aria-label="Next fight, node 50"]')?.getAttribute("href"))
    .toBe("/planning/war/my-war?fight=second#matchup");

  const detail = await render("second");
  expect(detail.querySelector('[data-detail="true"] #matchup-title')?.textContent).toBe("Node 50");
  expect(detail.querySelector('[aria-current="true"]')?.id).toBe("fight-second");
  expect(detail.querySelectorAll('a[id^="fight-"]')).toHaveLength(2);
  expect(detail.querySelector('a[href="/planning/war/my-war#fight-second"]')).not.toBeNull();
  expect(detail.querySelector('nav a[aria-label="Previous fight, node 4"]')).not.toBeNull();
});

it("uses node IDs and tier for history and removes hidden siblings and duplicate recordings", async () => {
  const video = { id: "visible", visibility: "public", status: "PUBLISHED" };
  mocks.history.mockResolvedValue([{
    war: { allianceId: "theirs", season: 63, warNumber: 2 }, nodeId: 104, attackerId: 1, defenderId: 2,
    video, recordings: [
      { position: 0, video }, { position: 1, video: { ...video, id: "hidden", visibility: "alliance" } },
      { position: 2, video: { ...video, id: "pending", status: "PLANNING" } },
    ],
  }]);
  const doc = await render("first");
  expect(mocks.history.mock.calls[0][0].where).toMatchObject({
    war: { status: "FINISHED", warTier: 1 },
    AND: [ { OR: [
      { nodeId: 104, attackerId: 1, defenderId: 2 }, { nodeId: 150, attackerId: 1, defenderId: 2 },
    ] }, expect.anything() ],
  });
  expect(doc.body.textContent).toContain(fight.notes);
  expect(doc.querySelectorAll('a[href^="/war-videos/"]')).toHaveLength(1);
  expect(doc.querySelector('a[href="/war-videos/visible"]')).not.toBeNull();
  expect(doc.querySelector('a[href*="?fight=second"]')).not.toBeNull();
});

it("handles an incomplete Big Thing assignment without suggesting a standard path or videos", async () => {
  mocks.plan.mockResolvedValueOnce({ ...plan, briefings: [{ ...published, snapshot: {
    ...snapshot, mapType: "BIG_THING", fights: [{ ...fight, attackerId: null }],
  } }] });
  const doc = await render("first");
  expect(doc.body.textContent).toContain("Big Thing");
  expect(doc.body.textContent).not.toContain("Path 4");
  expect(doc.body.textContent).toContain("Waiting for both champions");
  expect(mocks.history).not.toHaveBeenCalled();
});

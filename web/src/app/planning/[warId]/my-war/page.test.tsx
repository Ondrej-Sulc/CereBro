import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), plan: vi.fn(), history: vi.fn(), roster: vi.fn(), nodes: vi.fn(), presets: vi.fn() }));
vi.mock("@/lib/masteries/storage", () => ({ listMasteryPresets: mocks.presets }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.profile }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  war: { findFirst: mocks.plan }, warFight: { findMany: mocks.history },
  roster: { findMany: mocks.roster }, warNode: { findMany: mocks.nodes },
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
  mocks.roster.mockResolvedValue([]);
  mocks.nodes.mockResolvedValue([]);
});

it("checks only published rules against the viewer's latest saved setups", async () => {
  await render();
  expect(mocks.presets).not.toHaveBeenCalled();
  mocks.plan.mockResolvedValue({ ...plan, briefings: [{ ...published, snapshot: { ...snapshot, fights: [
    { ...fight, masteryRequirements: [{ id: "recoil", rank: 0, mode: "disabled" }] },
    { ...fight, id: "second", node: 50, masteryRequirements: [{ id: "deep-wounds", rank: 5, mode: "required" }] },
  ] } }] });
  const ranks = { strength: 9, "greater-strength": 6, despair: 1, "deep-wounds": 5, "glass-cannon": 1, recoil: 0 };
  const invalid = { slot: 1, name: "Unfinished", ranks: { ...ranks, despair: 0 } };
  mocks.presets.mockResolvedValue([invalid]);
  const unfinished = await render();
  expect(unfinished.body.textContent).toContain("Despair");
  expect(unfinished.querySelector('[data-tone="match"]')).toBeNull();
  expect(unfinished.body.textContent).toContain("Deep Wounds R5");
  mocks.presets.mockResolvedValue([invalid, { slot: 2, name: "Normal", ranks }]);
  const page = await render();
  expect(mocks.presets).toHaveBeenCalledWith("p");
  expect(page.body.textContent).toContain("Setup 2 · Normal");
  expect(page.querySelector("#fight-first")?.textContent).toContain("Recoil off");
  expect(page.querySelector("#fight-second")?.textContent).toContain("Deep Wounds R5");
  mocks.presets.mockResolvedValue([{ slot: 2, name: "Normal", ranks: { ...ranks, recoil: 1 } }]);
  expect((await render()).body.textContent).toContain("Node 4 · Recoil off · Saved R1");
  mocks.presets.mockRejectedValueOnce(new Error("offline"));
  expect((await render()).body.textContent).toContain("Couldn’t load saved setups");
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
  expect(doc.querySelector('a[href*="/upload"]')).toBeNull();
  expect(doc.body.textContent).not.toContain(fight.notes);
  expect(mocks.history).not.toHaveBeenCalled();
});

it("deduplicates attackers, shows routes and only links assigned nodes", async () => {
  const doc = await render("other-players-fight");
  expect(doc.querySelectorAll("li")).toHaveLength(1);
  expect(doc.body.textContent).toContain("Section 1 · Path 4");
  expect(doc.body.textContent).toContain("Boss");
  expect(doc.body.textContent).toContain("no longer assigned");
  expect(doc.querySelectorAll('article[id^="fight-"]')).toHaveLength(2);
  expect(mocks.history).toHaveBeenCalledTimes(1);
});

it("shows every matchup and note inline and keeps old deep links on the requested fight", async () => {
  mocks.plan.mockResolvedValue({ ...plan, briefings: [{ ...published, snapshot: { ...snapshot,
    fights: [fight, { ...snapshot.fights[1], notes: "Save the boost", prefights: [
      { championId: 3, playerId: "other", provider: "Nova" },
    ] }],
  } }] });
  const doc = await render();
  expect(doc.querySelectorAll('a[href="/war-videos/upload?myWar=war"]')).toHaveLength(1);
  expect(doc.querySelectorAll('nav[aria-label="Jump to node"] a')).toHaveLength(2);
  expect(doc.querySelector('a[href="#fight-second"]')).not.toBeNull();
  for (const card of doc.querySelectorAll("article")) {
    expect(card.textContent).toContain("VS");
    expect(card.textContent).toContain("Silk");
    expect(card.textContent).toContain("Dragon Man");
    expect(card.textContent).not.toContain("No videos");
    expect(card.querySelector("a")).toBeNull();
  }
  expect(doc.querySelector("#fight-first")?.textContent).toContain("Wait for the link");
  expect(doc.querySelector("#fight-second")?.textContent).toContain("Save the boost");
  expect(doc.querySelector("#fight-second")?.textContent).toContain("Warlock · Nova");
  const detail = await render("second");
  expect(detail.querySelector("#matchup")?.closest("article")?.id).toBe("fight-second");
  expect(detail.querySelectorAll("article")).toHaveLength(2);
});

it("connects nodes on the same path and keeps repeated routes in different battlegroups separate", async () => {
  const followup = { ...fight, id: "followup", node: 13, nodeId: 113 };
  const next = { ...fight, id: "next", node: 22, nodeId: 122 };
  mocks.plan.mockResolvedValueOnce({ ...plan, briefings: [
    { ...published, snapshot: { ...snapshot, fights: [fight, followup, next] } },
    { ...published, battlegroup: 3, snapshot: { ...snapshot, fights: [{ ...fight, id: "other" }] } },
  ] });
  const doc = await render();
  const routes = [...doc.querySelectorAll("h3")];
  expect(routes.map(h => h.textContent)).toEqual(["BG 2 · Section 1 · Path 4", "BG 2 · Section 2 · Path 4", "BG 3 · Section 1 · Path 4"]);
  expect(routes.map(h => h.parentElement?.querySelectorAll("article").length)).toEqual([2, 1, 1]);
  expect(doc.querySelector("#fight-followup h4")?.textContent).toBe("Node 13");
  expect(doc.querySelector("aside li")?.textContent).toContain("BG2 · 4, BG2 · 13, BG2 · 22, BG3 · 4");
});

it("uses the signed-in roster and published map settings without exposing live edits", async () => {
  const rank = { championId: 1, stars: 7, rank: 4, isAwakened: true, sigLevel: 90, isAscended: true, ascensionLevel: 1 };
  mocks.roster.mockResolvedValue([ { ...rank, stars: 6, rank: 5 }, rank ]);
  const allocation = { minTier: 1, maxTier: 2, season: 64, mapType: "STANDARD", nodeModifier: { id: "m", name: "Second Wind", description: "Test" } };
  const hidden = { ...allocation, nodeModifier: { id: "h", name: "Wrong effect" } };
  mocks.nodes.mockResolvedValue([{ id: 104, allocations: [
    allocation, allocation, { ...hidden, season: 65 }, { ...hidden, minTier: 2 }, { ...hidden, mapType: "BIG_THING" },
  ] }]);
  mocks.plan.mockResolvedValueOnce({ ...plan, fights: [{ ...fight, notes: "Unpublished edit" }] });
  const doc = await render();
  expect(mocks.roster.mock.calls[0][0].where).toEqual({ playerId: "p", championId: { in: [1] } });
  expect(mocks.nodes.mock.calls[0][0].where).toEqual({ id: { in: [104, 150] } });
  expect(doc.querySelector("aside")?.textContent).toContain("7R4S90A1");
  expect(doc.querySelectorAll("#fight-first button")).toHaveLength(1);
  expect(doc.querySelector("#fight-first button")?.textContent).toBe("Second Wind");
  expect(doc.querySelector("#fight-second button")).toBeNull();
  expect(doc.body.textContent).not.toContain("Unpublished edit");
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
  expect(doc.querySelectorAll('article a[href^="/war-videos/"]')).toHaveLength(1);
  expect(doc.querySelector('a[href="/war-videos/visible"]')?.textContent).toContain("Watch fight");
  expect(doc.querySelector('#fight-first a[href="/war-videos/visible"]')).not.toBeNull();
});

it("handles an incomplete Big Thing assignment without suggesting a standard path or videos", async () => {
  mocks.plan.mockResolvedValueOnce({ ...plan, briefings: [{ ...published, snapshot: {
    ...snapshot, mapType: "BIG_THING", fights: [{ ...fight, attackerId: null }],
  } }] });
  const doc = await render("first");
  expect(doc.body.textContent).toContain("Big Thing");
  expect(doc.body.textContent).not.toContain("Path 4");
  expect(doc.body.textContent).toContain("Attacker pending");
  expect(doc.querySelector('a[href*="/upload"]')).toBeNull();
  expect(mocks.history).not.toHaveBeenCalled();
});

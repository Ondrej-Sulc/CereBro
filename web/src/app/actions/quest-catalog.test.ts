import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  questPlan: { findMany: vi.fn() },
  account: { findMany: vi.fn() },
  playerQuestPlan: { findMany: vi.fn() },
}));
const cache = vi.hoisted(() => new Map<string, unknown>());

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/with-request-context", () => ({
  withActionContext: (_name: string, fn: unknown) => fn,
}));
vi.mock("next/cache", () => ({
  unstable_cache: vi.fn((load: () => Promise<unknown>, parts: string[]) => async () => {
    const key = JSON.stringify(parts);
    if (!cache.has(key)) cache.set(key, await load());
    return cache.get(key);
  }),
}));

import { unstable_cache } from "next/cache";
import { getQuestPlans } from "./quest-catalog";

const creator = { id: "c1", discordId: "101", profiles: [{ ingameName: "First" }] };
const plan = { id: "q1", creators: [creator], playerPlans: [] };
const account = { providerAccountId: "101", user: { name: "One", image: "one.png" } };

describe("getQuestPlans", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cache.clear();
    db.questPlan.findMany.mockResolvedValue([plan]);
    db.account.findMany.mockResolvedValue([account]);
    db.playerQuestPlan.findMany.mockResolvedValue([]);
  });

  it("looks up distinct Discord IDs once and preserves plan, creator and featured player order", async () => {
    const profiles = [
      { id: "p1", ingameName: "First" },
      { id: "p2", ingameName: "Selected" },
      { id: "p3", ingameName: "Active", isActive: true, alliance: { name: "A" } },
    ];
    const second = { id: "c2", discordId: "102", activeProfileId: "p2", profiles };
    const third = { id: "c3", discordId: "103", activeProfileId: "p2", profiles: profiles.slice(0, 2) };
    db.questPlan.findMany.mockResolvedValueOnce([
      {
        id: "q2",
        creators: [creator, second, third],
        playerPlans: [
          { player: { id: "b", botUserId: "other" } },
          { player: { id: "a", botUserId: "c3" } },
          { player: { id: "d", botUserId: null } },
        ],
      },
      { ...plan, creators: [third, creator, { id: "c4", discordId: "104", profiles: [] }] },
    ]);
    db.account.findMany.mockResolvedValueOnce([
      { providerAccountId: "102", user: { name: null, image: "two.png" } },
      account,
    ]);

    const plans = await getQuestPlans("story", "VISIBLE");

    expect(db.questPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { categoryId: "story", status: "VISIBLE" },
      orderBy: { createdAt: "desc" },
    }));
    expect(db.account.findMany).toHaveBeenCalledTimes(1);
    expect(db.account.findMany).toHaveBeenCalledWith({
      where: { provider: "discord", providerAccountId: { in: ["101", "102", "103", "104"] } },
      select: { providerAccountId: true, user: { select: { name: true, image: true } } },
    });
    const one = { id: "c1", discordId: "101", name: "One", image: "one.png", allianceTag: null };
    const three = { id: "c3", discordId: "103", name: "Selected", image: null, allianceTag: null };
    expect(plans.map(p => p.id)).toEqual(["q2", "q1"]);
    expect(plans[0].creators).toEqual([
      one,
      { id: "c2", discordId: "102", name: "Active", image: "two.png", allianceTag: "A" },
      three,
    ]);
    expect(plans[1].creators).toEqual([
      three, one, { id: "c4", discordId: "104", name: "Unknown", image: null, allianceTag: null },
    ]);
    expect(plans[0].featuredPlayers).toEqual([{ id: "b" }, { id: "d" }]);
    expect(db.playerQuestPlan.findMany).not.toHaveBeenCalled();
  });

  it("skips account reads when the catalog has no creators", async () => {
    db.questPlan.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...plan, creators: [] }]);
    expect(await getQuestPlans()).toEqual([]);
    expect(await getQuestPlans("story")).toMatchObject([{ creators: [] }]);
    expect(db.account.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the first profile when no Discord accounts match", async () => {
    db.account.findMany.mockResolvedValueOnce([]);
    await expect(getQuestPlans()).resolves.toMatchObject([
      { creators: [{ name: "First", image: null, allianceTag: null }] },
    ]);
  });

  it("shares creator data on cache hits while fetching progress for each player", async () => {
    db.playerQuestPlan.findMany.mockResolvedValueOnce([{ questPlanId: "q1", _count: { encounters: 2 } }]);
    const [first] = await getQuestPlans("story", "VISIBLE", "a");
    const [second] = await getQuestPlans("story", "VISIBLE", "b");

    expect(unstable_cache).toHaveBeenCalledWith(
      expect.any(Function), ["quest-plans", "story", "VISIBLE"], { tags: ["quest-plans"] },
    );
    expect(db.questPlan.findMany).toHaveBeenCalledTimes(1);
    expect(db.account.findMany).toHaveBeenCalledTimes(1);
    expect(second.creators).toEqual(first.creators);
    expect(db.playerQuestPlan.findMany.mock.calls.map(([args]) => args.where.playerId)).toEqual(["a", "b"]);
    expect([first.personalProgress, second.personalProgress]).toEqual([2, 0]);
  });

  it("waits for the account read and propagates a dropped connection without caching partial data", async () => {
    let rejectRead!: (error: Error) => void;
    db.account.findMany.mockReturnValueOnce(new Promise((_, reject) => { rejectRead = reject; }));
    const pending = getQuestPlans(undefined, "VISIBLE", "a");
    await vi.waitFor(() => expect(db.account.findMany).toHaveBeenCalledTimes(1));
    expect(db.playerQuestPlan.findMany).not.toHaveBeenCalled();
    const error = new Error("Connection dropped");
    rejectRead(error);
    await expect(pending).rejects.toBe(error);
    expect(db.playerQuestPlan.findMany).not.toHaveBeenCalled();
    await expect(getQuestPlans(undefined, "VISIBLE", "a")).resolves.toMatchObject([
      { creators: [{ name: "One" }] },
    ]);
    expect(db.account.findMany).toHaveBeenCalledTimes(2);
  });
});

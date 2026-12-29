import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { prestigeProjectionSelect, prestigeProjectionSigs } from "@/lib/mcoc-prestige";
import { GET } from "./route";

const { user, player, roster, champions, prestige } = vi.hoisted(() => ({
  user: vi.fn(), player: vi.fn(), roster: vi.fn(), champions: vi.fn(), prestige: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: user }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    player: { findUnique: player },
    roster: { findMany: roster },
    champion: { findMany: champions },
    championPrestige: { findMany: prestige },
  },
}));

function get(query = "") {
  return GET(new NextRequest(`http://localhost/api/profile/roster/global-prestige?${query}`));
}

function champion(id: number) {
  return {
    id, gameId: `c${id}`, name: `Champion ${id}`, slug: null, class: "TECH",
    images: {}, tags: [], isPlayable: true, obtainable: ["6", "7"],
  };
}

function owned(championId: number, stars: number, rank: number) {
  return { id: `${championId}-${stars}`, championId, stars, rank, sigLevel: 0 };
}

function row(championId: number, rarity: number, rank: number) {
  return { championId, rarity, rank, sig: 0, prestige: rank * 1000 + championId * 10 };
}

beforeEach(() => {
  vi.resetAllMocks();
  user.mockResolvedValue({ id: "self", allianceId: "ours" });
  roster.mockResolvedValue([]);
  champions.mockResolvedValue([champion(1)]);
  prestige.mockResolvedValue([]);
});

it("loads every target and only the owned off-target ranks at the requested rarity", async () => {
  roster.mockResolvedValue([
    owned(1, 6, 2), owned(2, 6, 5), owned(3, 6, 2), owned(4, 7, 1), owned(5, 6, 4),
  ]);
  champions.mockResolvedValue([1, 2, 3, 4, 5].map(champion));
  prestige.mockResolvedValue([
    ...[1, 2, 3, 4, 5].map(id => row(id, 6, 5)), row(1, 6, 2), row(3, 6, 2), row(5, 6, 4),
  ]);

  const response = await get("rarity=6&rank=99&sig=0&ownership=owned");
  expect(prestige).toHaveBeenCalledExactlyOnceWith({
    where: {
      rarity: 6,
      sig: { in: prestigeProjectionSigs },
      OR: [{ rank: 5 }, { rank: 2, championId: { in: [1, 3] } }, { rank: 4, championId: { in: [5] } }],
    },
    select: prestigeProjectionSelect,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    options: {
      rarity: 6, rank: 5, sig: 0, ascensionLevel: 0, classFilter: [], ownership: "owned",
      sagaOnly: false, search: "", limit: 100,
    },
    totalMatching: 4,
    entries: [[5, 1, 4], [3, 3, 2], [2, 4, 5], [1, 5, 2]].map(([id, globalRank, rank]) => ({
      globalRank, championId: id, championName: `Champion ${id}`, championClass: "TECH",
      championImage: {}, championSlug: null, targetRarity: 6, targetRank: 5, targetSig: 0,
      targetAscensionLevel: 0, targetPrestige: 5000 + id * 10, isOwned: true,
      ownership: {
        rosterId: `${id}-6`, rank, sigLevel: 0, ascensionLevel: 0, currentPrestige: rank * 1000 + id * 10,
      },
      ownedGapLabel: `Owned R${rank} S0 A0`,
    })),
  });
});

it("still ranks missing champions for an empty roster after a slow read", async () => {
  let resolve!: (rows: ReturnType<typeof row>[]) => void;
  prestige.mockReturnValue(new Promise(done => { resolve = done; }));
  const pending = get();
  await vi.waitFor(() => expect(prestige).toHaveBeenCalledWith({
    where: { rarity: 7, sig: { in: prestigeProjectionSigs }, OR: [{ rank: 3 }] },
    select: prestigeProjectionSelect,
  }));
  resolve([row(1, 7, 3)]);
  expect(await (await pending).json()).toMatchObject({
    totalMatching: 1, entries: [{ globalRank: 1, targetPrestige: 3010, ownership: null }],
  });
});

it("keeps all owned IDs and computes totals and ranks before limiting a large list", async () => {
  const ids = Array.from({ length: 330 }, (_, i) => i + 1);
  roster.mockResolvedValue(ids.flatMap(id => [owned(id, 6, 3), owned(id, 7, 2)]));
  champions.mockResolvedValue(ids.map(champion));
  prestige.mockResolvedValue(ids.flatMap(id => [row(id, 7, 5), row(id, 7, 2)]));
  const result = await (await get("rank=5&limit=30")).json();
  expect(prestige.mock.calls[0][0].where.OR).toEqual([{ rank: 5 }, { rank: 2, championId: { in: ids } }]);
  expect(result.totalMatching).toBe(330);
  expect(result.entries).toHaveLength(30);
  expect(result.entries[0]).toMatchObject({ championId: 330, globalRank: 1, ownership: { currentPrestige: 5300 } });
});

it("denies unsigned and cross-alliance reads before loading prestige", async () => {
  user.mockResolvedValueOnce(null);
  expect((await get()).status).toBe(401);
  player.mockResolvedValue({ allianceId: "other" });
  expect((await get("playerId=other")).status).toBe(403);
  expect(roster).not.toHaveBeenCalled();
  expect(prestige).not.toHaveBeenCalled();
});

it("returns the existing error if the prestige connection drops", async () => {
  prestige.mockRejectedValue(new Error("Connection terminated unexpectedly"));
  const response = await get();
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "Failed to load global prestige list" });
});

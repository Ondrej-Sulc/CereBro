import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requester: vi.fn(), player: vi.fn(), roster: vi.fn(), preferences: vi.fn() }));
vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue({ user: { id: "user" } }) }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.requester }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  player: { findUnique: mocks.player },
  roster: { findMany: mocks.roster },
  playerAttackPreference: { findMany: mocks.preferences },
} }));
vi.mock("@/lib/discord-alert", () => ({ sendErrorToDiscord: vi.fn() }));
vi.mock("@/lib/observability/server", () => ({ captureServerException: vi.fn(), captureServerOperation: vi.fn() }));
vi.mock("@cerebro/core/services/mapImageService", () => ({ MapImageService: {} }));

import { getOwnersOfChampion, getPlayerRoster } from "./actions";

const planner = { id: "planner", allianceId: "alliance", isPlanner: true, isBotAdmin: false };
const owner = { id: "owner", allianceId: planner.allianceId };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requester.mockResolvedValue(planner);
  mocks.player.mockResolvedValue(owner);
});

const ghost = { id: 1, name: "Ghost", class: "TECH", tags: [{ name: "Tactic" }] };
const champion = { ...ghost, images: { p_64: "/ghost.png", full_primary: "/large.png" } };

it("loads only the planning fields in roster order and resolves one portrait", async () => {
  const entry = {
    id: "copy", championId: 1, stars: 7, rank: 3, isAscended: true, ascensionLevel: 2,
    isAwakened: true, sigLevel: 90, reservedForAttack: true,
  };
  mocks.roster.mockResolvedValue([{ ...entry, champion }]);
  mocks.preferences.mockResolvedValue([]);

  await expect(getPlayerRoster(owner.id)).resolves.toEqual([{
    ...entry, champion: { ...ghost, portrait: "/ghost.png" }, preferAvoidOnAttack: false,
  }]);
  expect(mocks.roster).toHaveBeenCalledWith({
    where: { playerId: owner.id },
    select: {
      id: true, championId: true, stars: true, rank: true, isAscended: true, ascensionLevel: true,
      isAwakened: true, sigLevel: true, reservedForAttack: true,
      champion: { select: { id: true, name: true, class: true, images: true, tags: { select: { name: true } } } },
    },
    orderBy: [
      { stars: "desc" }, { rank: "desc" }, { isAscended: "desc" }, { isAwakened: "desc" },
      { sigLevel: "desc" }, { champion: { name: "asc" } },
    ],
  });
});

it("shows the preference on every owned rarity of that champion", async () => {
  const sixStar = { championId: 1, stars: 6, champion };
  const sevenStar = { championId: 1, stars: 7, champion };
  const anotherChampion = { championId: 2, stars: 7, champion: { id: 2, images: { p_128: "/fallback.png" } } };
  mocks.roster.mockResolvedValue([sevenStar, sixStar, anotherChampion]);
  mocks.preferences.mockResolvedValue([{ championId: 1 }]);

  await expect(getPlayerRoster(owner.id)).resolves.toEqual([
    { ...sevenStar, champion: { ...ghost, portrait: "/ghost.png" }, preferAvoidOnAttack: true },
    { ...sixStar, champion: { ...ghost, portrait: "/ghost.png" }, preferAvoidOnAttack: true },
    { ...anotherChampion, champion: { id: 2, portrait: "/fallback.png" }, preferAvoidOnAttack: false },
  ]);
});

it("does not show a teammate's preference to a member without planning access", async () => {
  mocks.requester.mockResolvedValue({ ...planner, isPlanner: false });
  mocks.roster.mockResolvedValue([{ championId: 1, champion }]);

  await expect(getPlayerRoster(owner.id)).resolves.toMatchObject([{ championId: 1, preferAvoidOnAttack: false }]);
  expect(mocks.preferences).not.toHaveBeenCalled();
});

it("does not treat two unaffiliated profiles as teammates", async () => {
  mocks.requester.mockResolvedValue({ ...planner, allianceId: null });
  mocks.player.mockResolvedValue({ ...owner, allianceId: null });
  await expect(getPlayerRoster(owner.id)).resolves.toEqual([]);
  await expect(getOwnersOfChampion(1, null as never)).resolves.toEqual([]);
  expect(mocks.roster).not.toHaveBeenCalled();
  expect(mocks.preferences).not.toHaveBeenCalled();
  mocks.roster.mockResolvedValue([]);
  await getPlayerRoster(planner.id);
  expect(mocks.roster).toHaveBeenCalledOnce();
});

it("does not read rosters or preferences before authorizing access", async () => {
  mocks.requester.mockResolvedValueOnce(null);
  await expect(getPlayerRoster(owner.id)).resolves.toEqual([]);
  expect(mocks.player).not.toHaveBeenCalled();
  mocks.player.mockResolvedValueOnce(null).mockResolvedValueOnce({ allianceId: "other" });
  await expect(getPlayerRoster(owner.id)).resolves.toEqual([]);
  await expect(getPlayerRoster(owner.id)).resolves.toEqual([]);
  expect(mocks.roster).not.toHaveBeenCalled();
  expect(mocks.preferences).not.toHaveBeenCalled();
});

it.each([
  { ...owner, isPlanner: false, isBotAdmin: false },
  { ...planner, allianceId: "other", isBotAdmin: true },
])("retains preference access for the owner and bot admins ($id)", async requester => {
  mocks.requester.mockResolvedValue(requester);
  mocks.roster.mockResolvedValue([{ championId: 1, champion }]);
  mocks.preferences.mockResolvedValue([{ championId: 1 }]);
  await expect(getPlayerRoster(owner.id)).resolves.toMatchObject([{ championId: 1, preferAvoidOnAttack: true }]);
});

it("shows preferences for the matching owners when looking up a champion", async () => {
  const flagged = { playerId: owner.id, championId: 1 };
  const unflagged = { playerId: "teammate", championId: 1 };
  mocks.roster.mockResolvedValue([flagged, unflagged]);
  mocks.preferences.mockResolvedValue([{ playerId: owner.id }]);

  await expect(getOwnersOfChampion(1, planner.allianceId)).resolves.toEqual([
    { ...flagged, preferAvoidOnAttack: true },
    { ...unflagged, preferAvoidOnAttack: false },
  ]);
});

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

it("shows the preference on every owned rarity of that champion", async () => {
  const sixStar = { championId: 1, stars: 6 };
  const sevenStar = { championId: 1, stars: 7 };
  const anotherChampion = { championId: 2, stars: 7 };
  mocks.roster.mockResolvedValue([sevenStar, sixStar, anotherChampion]);
  mocks.preferences.mockResolvedValue([{ championId: 1 }]);

  await expect(getPlayerRoster(owner.id)).resolves.toEqual([
    { ...sevenStar, preferAvoidOnAttack: true },
    { ...sixStar, preferAvoidOnAttack: true },
    { ...anotherChampion, preferAvoidOnAttack: false },
  ]);
});

it("does not show a teammate's preference to a member without planning access", async () => {
  mocks.requester.mockResolvedValue({ ...planner, isPlanner: false });
  mocks.roster.mockResolvedValue([{ championId: 1 }]);

  await expect(getPlayerRoster(owner.id)).resolves.toEqual([{ championId: 1, preferAvoidOnAttack: false }]);
  expect(mocks.preferences).not.toHaveBeenCalled();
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

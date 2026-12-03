import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requester: vi.fn(), findRoster: vi.fn(), updateRoster: vi.fn(),
  createPreference: vi.fn(), deletePreference: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue({ user: { id: "user" } }) }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.requester }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    roster: { findUnique: mocks.findRoster, update: mocks.updateRoster },
    playerAttackPreference: { createMany: mocks.createPreference, deleteMany: mocks.deletePreference },
  },
}));
vi.mock("@/lib/discord-alert", () => ({ sendErrorToDiscord: vi.fn() }));
vi.mock("@/lib/observability/server", () => ({ captureServerException: vi.fn(), captureServerOperation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { PATCH } from "./route";

const player = { id: "owner", allianceId: "alliance", isBotAdmin: false };
const roster = { id: "roster", playerId: player.id, championId: 1, player, reservedForAttack: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requester.mockResolvedValue(player);
  mocks.findRoster.mockResolvedValue(roster);
  mocks.updateRoster.mockImplementation(async ({ data }) => ({ ...roster, ...data }));
});

function patchRoster(preference: { preferAvoidOnAttack: boolean } | { reservedForAttack: boolean }) {
  return PATCH(new Request("http://localhost/api/profile/roster/reservation", {
    method: "PATCH",
    body: JSON.stringify({ rosterId: roster.id, ...preference }),
  }));
}

it("saves the roster owner's attack preference without changing their reservation", async () => {
  const response = await patchRoster({ preferAvoidOnAttack: true });

  expect(response.status).toBe(200);
  expect(response.headers.get("x-correlation-id")).toBeTruthy();
  await expect(response.json()).resolves.toMatchObject({ preferAvoidOnAttack: true });
  expect(mocks.updateRoster).not.toHaveBeenCalled();
  expect(mocks.createPreference).toHaveBeenCalledWith({
    data: [{ playerId: player.id, championId: roster.championId }], skipDuplicates: true,
  });

  const removed = await patchRoster({ preferAvoidOnAttack: false });
  await expect(removed.json()).resolves.toMatchObject({ preferAvoidOnAttack: false });
  expect(mocks.deletePreference).toHaveBeenCalledWith({ where: { playerId: player.id, championId: roster.championId } });
});

it("allows a planner to change a reservation and leaves the owner's preference alone", async () => {
  mocks.requester.mockResolvedValue({ ...player, id: "planner", isPlanner: true });

  const reservation = await patchRoster({ reservedForAttack: false });
  const preference = await patchRoster({ preferAvoidOnAttack: true });

  expect(reservation.status).toBe(200);
  expect(preference.status).toBe(403);
  expect(mocks.createPreference).not.toHaveBeenCalled();
  expect(mocks.updateRoster).toHaveBeenCalledExactlyOnceWith({
    where: { id: roster.id },
    data: { reservedForAttack: false },
  });
});

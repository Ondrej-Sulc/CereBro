import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { createUploadSession } from "@/app/actions/createUploadSession";
import { getRequestContext } from "@/lib/request-context";
import { GET } from "./route";

const mock = vi.hoisted(() => ({
  session: vi.fn(), create: vi.fn(), remove: vi.fn(), fights: vi.fn(), form: vi.fn(),
  log: vi.fn(), operation: vi.fn(), botUser: vi.fn(), player: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  account: { findFirst: async () => ({ providerAccountId: "discord" }) },
  botUser: { findUnique: mock.botUser }, player: { findUnique: mock.player },
  uploadSession: { findUnique: mock.session, create: mock.create, deleteMany: mock.remove },
  warFight: { findMany: mock.fights, findUnique: async () => ({ playerId: "owner", war: { allianceId: "a" } }) },
} }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "web" } }) }));
vi.mock("@cerebro/core/utils/activeProfileResolver", () => ({ resolveActivePlayerIdForDiscord: async () => "active" }));
vi.mock("@/lib/api/upload-form", () => ({ uploadFormData: mock.form }));
vi.mock("@/lib/logger", () => ({ default: { error: mock.log, warn: mock.log, debug: mock.log } }));
vi.mock("@/lib/observability/server", () => ({ captureServerOperation: mock.operation, captureServerException: vi.fn() }));
vi.mock("@/lib/discord-alert", () => ({ sendErrorToDiscord: vi.fn() }));

const token = "secret-credential";
const session = { id: "s", fightIds: ["f"], expiresAt: new Date(Date.now() + 60000), playerId: "owner" };
const fight = { id: "f", player: { id: "owner", allianceId: "a" }, war: { allianceId: "a", season: 69 }, prefightChampions: [] };
const read = () => GET(new NextRequest("https://example.test/api/upload-session/" + token), { params: Promise.resolve({ token }) });

beforeEach(() => {
  vi.resetAllMocks();
  mock.player.mockResolvedValue({ id: "active", allianceId: "other", isBotAdmin: true });
  mock.botUser.mockResolvedValue({ isBotAdmin: false });
  mock.session.mockResolvedValue(session);
  mock.fights.mockResolvedValue([fight]);
  mock.form.mockResolvedValue({ token: "form" });
});

it("denies a demoted global admin even when the legacy player flag is true", async () => {
  await expect(createUploadSession("f")).rejects.toThrow("Permission denied");
  expect(mock.create).not.toHaveBeenCalled();
});

it.each([{ id: "owner" }, { id: "officer", allianceId: "a", isOfficer: true }, { id: "admin" }])(
  "binds authorized $id sessions to the fighter", async player => {
    mock.player.mockResolvedValue(player);
    mock.botUser.mockResolvedValue({ isBotAdmin: player.id === "admin" });
    await createUploadSession("f");
    expect(mock.create).toHaveBeenCalledWith({ data: expect.objectContaining({ playerId: "owner", fightIds: ["f"] }) });
  },
);

it("uses the route template for context, logs and telemetry and restricts projection", async () => {
  mock.session.mockImplementation(async () => {
    expect(getRequestContext()?.path).toBe("/api/upload-session/[token]");
    return session;
  });
  const result = await read();
  expect(result.headers.get("Cache-Control")).toContain("no-store");
  expect(await result.json()).toMatchObject({ user: fight.player, token: "form" });
  expect(mock.fights.mock.calls[0][0].select.player).toEqual({ select: { id: true, allianceId: true } });
  expect(mock.fights.mock.calls[0][0].where).toEqual({ id: { in: ["f"] }, playerId: "owner" });
  expect(mock.operation).toHaveBeenCalledWith(expect.objectContaining({ name: "/api/upload-session/[token]" }));
  expect(JSON.stringify(mock.log.mock.calls)).not.toContain(token);
});

it("keeps database errors out of the token response and logs", async () => {
  mock.session.mockRejectedValue(new Error(token));
  const result = await read();
  expect(result.status).toBe(500);
  expect(await result.text()).not.toContain(token);
  expect(JSON.stringify(mock.log.mock.calls)).not.toContain(token);
});

it("won't issue credentials for unbound, mixed, missing or reassigned fights", async () => {
  mock.session.mockResolvedValueOnce({ ...session, playerId: null })
    .mockResolvedValueOnce({ ...session, fightIds: ["f", "g"] });
  expect((await read()).status).toBe(404);
  expect((await read()).status).toBe(409);
  mock.fights.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...fight, player: { id: "other" } }]);
  expect((await read()).status).toBe(409);
  expect((await read()).status).toBe(409);
  expect(mock.form).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from "vitest";
import { getActivePlayer } from "../utils/playerHelper";
import { modalSubmission } from "../utils/modalSubmission";
import { core } from "./prestige/core";
import { handleBotAdminAdd, handleBotAdminRemove } from "./admin/bot-admin/handlers";
import "./roster/delete";
import { handleAllianceLink } from "./alliance/link";
import { handleScan } from "./roster/scan";

const m = vi.hoisted(() => {
  const tx = {
    alliance: { findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    player: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    botUser: { findUnique: vi.fn(), update: vi.fn() },
  };
  return { tx, save: vi.fn(), remove: vi.fn(), buttons: new Map(), process: vi.fn() };
});
vi.mock("../services/prismaService", () => ({
  prisma: { ...m.tx, $transaction: (fn: (tx: typeof m.tx) => unknown) => fn(m.tx) },
}));
vi.mock("../utils/errorHandler", () => ({ safeReply: vi.fn() }));
vi.mock("./prestige/updatePrestige", () => ({ updatePrestige: m.save }));
vi.mock("./alliance/sync-roles", () => ({ syncRolesForGuild: vi.fn() }));
vi.mock("./roster/ocr/process", () => ({ processBGViewScreenshot: m.process }));
vi.mock("../utils/emojiResolver", () => ({ createEmojiResolver: vi.fn() }));
vi.mock("../config", () => ({ config: {} }));
vi.mock("../services/loggerService", () => ({ default: { info: vi.fn(), error: vi.fn() } }));
vi.mock("../services/rosterUploadTrackingService", () => ({ recordRosterUploadEvent: vi.fn() }));
vi.mock("../services/rosterScreenshotQuotaService", () => ({ getRosterScreenshotQuota: vi.fn() }));
vi.mock("../services/rosterService", () => ({ deleteRoster: m.remove }));
vi.mock("../utils/buttonHandlerRegistry", () => ({
  registerButtonHandler: (key: string, fn: unknown) => m.buttons.set(key, fn),
}));
const { botUser, player } = m.tx;
const me = { id: "a", discordId: "user", allianceId: "team", isOfficer: false, isBotAdmin: true };
const other = { id: "b", discordId: "other", allianceId: "team" };

beforeEach(() => {
  vi.resetAllMocks();
  botUser.findUnique.mockResolvedValue({ activeProfileId: "a", isBotAdmin: false });
  player.findFirst.mockResolvedValue(me);
  player.findUnique.mockResolvedValue(other);
});

it("scopes the profile pointer to its owner and ignores legacy admin flags", async () => {
  botUser.findUnique.mockResolvedValue({ activeProfileId: "foreign", isBotAdmin: false });
  player.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  expect(await getActivePlayer("user")).toMatchObject({ id: "a", isBotAdmin: false });
  expect(player.findFirst.mock.calls.map(([q]) => q.where)).toEqual([
    { id: "foreign", discordId: "user" }, { discordId: "user", isActive: true }, { discordId: "user" },
  ]);
  expect(player.findFirst.mock.calls[2][0].orderBy).toEqual({ updatedAt: "desc" });
});

it.each([[false, "team", false], [true, "other-team", false], [true, "team", true]] as const)(
  "checks prestige edits for officer %s and target alliance %s", async (isOfficer, allianceId, allowed) => {
    player.findFirst.mockResolvedValueOnce({ ...me, isOfficer }).mockResolvedValueOnce({ ...other, allianceId });
    await core({ userId: "user", targetUserId: "other", imageUrl: "local", interaction: {} as never });
    expect(m.save).toHaveBeenCalledTimes(Number(allowed));
  });

it("binds delete confirmations to the requester and checks current officer status", async () => {
  const confirm = m.buttons.get("roster_delete_all_confirm");
  const button = { customId: "roster_delete_all_confirm:b:user", reply: vi.fn(), update: vi.fn() };
  await confirm({ ...button, user: { id: "other" } });
  expect(player.findFirst).not.toHaveBeenCalled();
  await confirm({ ...button, user: { id: "user" } });
  expect(m.remove).not.toHaveBeenCalled();
  player.findFirst.mockResolvedValueOnce({ ...me, isOfficer: true });
  await confirm({ ...button, user: { id: "user" } });
  expect(m.remove).toHaveBeenCalledExactlyOnceWith({ playerId: "b" });
});

it("isolates overlapping Discord forms by user and interaction", () => {
  const { filter } = modalSubmission("user", "rename:1");
  const matches = (id: string, customId: string) => filter({ user: { id } as never, customId });
  expect(matches("other", "rename:1")).toBe(false);
  expect(matches("user", "rename:2")).toBe(false);
  expect(matches("user", "rename:1")).toBe(true);
});

it.each([true, false])("updates global and legacy admin access together (%s)", async isBotAdmin => {
  botUser.findUnique.mockResolvedValue({ id: "global" });
  player.updateMany.mockResolvedValue({ count: 2 });
  await (isBotAdmin ? handleBotAdminAdd : handleBotAdminRemove)({ options: { getUser: () => me } } as never);
  expect(botUser.update).toHaveBeenCalledWith({ where: { id: "global" }, data: { isBotAdmin } });
  expect(player.updateMany).toHaveBeenCalledWith({ where: { discordId: me.id }, data: { isBotAdmin } });
});

it("stops a running roster scan after the officer loses permission", async () => {
  const handlers = new Map();
  const collector = { on: (key: string, handler: unknown) => handlers.set(key, handler), stop: vi.fn() };
  player.findFirst.mockResolvedValueOnce({ ...me, isOfficer: true }).mockResolvedValueOnce(other)
    .mockResolvedValueOnce(me).mockResolvedValueOnce(other);
  await handleScan({
    user: { id: "user" }, isChatInputCommand: () => true,
    options: { get: () => ({ type: 6, user: { id: "other" } }) },
    channel: { createMessageCollector: () => collector }, deferReply: vi.fn(), editReply: vi.fn(),
  } as never);
  await handlers.get("collect")({ attachments: new Map(), reply: vi.fn() });
  expect(collector.stop).toHaveBeenCalledWith("access-changed");
  expect(m.process).not.toHaveBeenCalled();
  await handlers.get("end")([], "access-changed");
});

it("links only the officer's authorized alliance without cleaning up unrelated alliances", async () => {
  const interaction = { guildId: "guild", guild: {}, user: { tag: "officer" },
    options: { getString: () => "code" }, editReply: vi.fn() } as never;
  const { alliance } = m.tx;
  alliance.findFirst.mockResolvedValue({ id: "target", name: "Team" });
  await handleAllianceLink(interaction, { id: "other" } as never);
  expect(alliance.update).not.toHaveBeenCalled();
  await handleAllianceLink(interaction, { id: "target" } as never);
  expect(alliance.update).toHaveBeenCalledWith({
    where: { id: "target", linkCode: "CODE", linkCodeExpires: { gt: expect.any(Date) } },
    data: { guildId: "guild", linkCode: null, linkCodeExpires: null },
  });
  expect(alliance.delete).not.toHaveBeenCalled();
});

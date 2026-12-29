import { ChannelType, MessageFlags, ThreadChannel, type ButtonInteraction, type ChatInputCommandInteraction } from "discord.js";
import { beforeEach, expect, it, vi } from "vitest";
import { command } from "../commands/summarize";
import { registerSetupHandlers } from "../commands/setup/handlers";
import { handleAllianceManageList } from "../commands/alliance/manage/list";

const mocks = vi.hoisted(() => ({
  summarize: vi.fn(),
  updateMany: vi.fn(),
  findUnique: vi.fn(),
  buttons: new Map<string, (i: ButtonInteraction) => Promise<void>>(),
}));
vi.mock("../commands/summarize/handlers", () => ({ handleSummarize: mocks.summarize }));
vi.mock("../commands/alliance/sync-roles", () => ({ syncRolesForGuild: vi.fn() }));
vi.mock("../utils/allianceHelper", () => ({ getAlliance: async () => ({ id: "ali" }) }));
vi.mock("../utils/buttonHandlerRegistry", () => ({
  registerButtonHandler: (key: string, handler: (i: ButtonInteraction) => Promise<void>) => mocks.buttons.set(key, handler),
}));
vi.mock("../utils/selectMenuHandlerRegistry", () => ({ registerSelectMenuHandler: vi.fn() }));
vi.mock("../services/prismaService", () => ({
  prisma: { alliance: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } },
}));
vi.mock("../services/loggerService", () => ({ default: { error: vi.fn() } }));
vi.mock("../utils/errorHandler", () => ({ safeReply: vi.fn(), handleError: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.summarize.mockResolvedValue({ content: "done" });
});

it.each([
  ["another server", "other", true, true, false],
  ["missing history permission", "server", false, true, false],
  ["private nonmember", "server", true, false, false],
  ["private member", "server", true, true, true],
] as const)("checks the reader before sending messages to the summarizer (%s)", async (_, guildId, canRead, joined, allowed) => {
  const thread = Object.create(ThreadChannel.prototype, {
    guildId: { value: guildId },
    type: { value: ChannelType.PrivateThread },
    permissionsFor: { value: () => ({ has: (flags: string[]) => Array.isArray(flags) && flags.includes("ReadMessageHistory") && canRead }) },
    members: { value: { fetch: async () => new Set(joined ? ["user"] : []) } },
  });
  const editReply = vi.fn();
  await command.execute({
    guildId: "server", guild: { members: { fetch: async () => ({ id: "user" }) } }, user: { id: "user" },
    deferReply: vi.fn(), editReply, options: { getString: () => "4h", getChannel: () => thread },
  } as unknown as ChatInputCommandInteraction);
  expect(mocks.summarize).toHaveBeenCalledTimes(allowed ? 1 : 0);
  expect(editReply).toHaveBeenCalledWith({ content: allowed ? "done" : expect.stringContaining("access") });
});

it("keeps every chunk of a long member list private", async () => {
  mocks.findUnique.mockResolvedValue({ name: "alliance", members: Array.from({ length: 60 }, (_, i) => ({
    ingameName: "Summoner " + i, discordId: String(i),
  })) });
  const followUp = vi.fn();
  await handleAllianceManageList({ guildId: "server", editReply: vi.fn(), followUp } as unknown as ChatInputCommandInteraction);
  expect(followUp.mock.calls.length).toBeGreaterThan(1);
  for (const [chunk] of followUp.mock.calls) {
    expect(chunk.flags).toBe(MessageFlags.Ephemeral);
    expect(chunk.content.length).toBeLessThanOrEqual(2000);
  }
});

it.each([1, 2, 3])("only an explicit admin clear removes the BG%i mapping", async bg => {
  registerSetupHandlers();
  async function click(action: string, admin: boolean) {
    const key = "setup:action:" + action + "_bg" + bg + ":";
    const update = vi.fn();
    await mocks.buttons.get(key)!({
      customId: key + "ali", guildId: "server", memberPermissions: { has: () => admin }, reply: vi.fn(), update,
    } as unknown as ButtonInteraction);
    expect(update).toHaveBeenCalledTimes(admin ? 1 : 0);
  }
  await click("skip", true);
  await click("clear", false);
  expect(mocks.updateMany).not.toHaveBeenCalled();
  await click("clear", true);
  expect(mocks.updateMany).toHaveBeenCalledExactlyOnceWith({
    where: { guildId: "server", id: "ali" }, data: { ["battlegroup" + bg + "Role"]: null },
  });
});

it("blocks a setup sync when the person who opened the menu lost administrator access", async () => {
  registerSetupHandlers();
  const reply = vi.fn();
  await mocks.buttons.get("setup:action:trigger_sync")!({
    customId: "setup:action:trigger_sync:ali", guildId: "server", guild: {},
    memberPermissions: { has: () => false }, reply,
  } as unknown as ButtonInteraction);
  expect(reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
});

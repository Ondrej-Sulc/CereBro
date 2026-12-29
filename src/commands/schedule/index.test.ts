import type { ChatInputCommandInteraction } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { command } from "./index";

const db = vi.hoisted(() => ({ create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() }));
vi.mock("../../services/prismaService", () => ({ prisma: { schedule: db } }));
vi.mock("../../utils/errorHandler", () => ({ safeReply: vi.fn() }));
vi.mock("../../services/schedulerService", async () => {
  const { deactivateSchedule } = await import("../../services/scheduleDbService");
  return {
    startScheduler: vi.fn(),
    resolveScheduleTarget: vi.fn().mockResolvedValue({}),
    prepareScheduledCommand: vi.fn().mockResolvedValue(null),
    cancelSchedule: deactivateSchedule,
  };
});

const owner = { guildId: "guild", creatorId: "creator" };
const active = { ...owner, is_active: true };
const channelId = "123456789012345678";

function invoke(subcommand: string, options: Record<string, string | number> = {}) {
  return command.execute({
    guildId: owner.guildId, channelId, user: { id: owner.creatorId },
    inGuild: () => true, deferReply: vi.fn(), editReply: vi.fn(),
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => options[name] ?? null,
      getInteger: (name: string) => options[name] ?? null,
    },
  } as unknown as ChatInputCommandInteraction);
}

describe("schedule ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.findMany.mockResolvedValue([]);
    db.updateMany.mockResolvedValue({ count: 0 });
  });

  const daily = { frequency: "daily", message: "private", name: "test", time: "09:30" };
  it("binds the caller and server on creation and scopes the list", async () => {
    await invoke("add", daily);
    expect(db.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      ...owner, ...daily, target_channel_id: channelId,
    }) });
    await invoke("list");
    expect(db.findMany).toHaveBeenCalledWith({ where: active, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  });

  it.each([
    { frequency: "every" }, { frequency: "weekly", day: "32" }, { frequency: "monthly", day: "32" },
    { frequency: "every", interval: "0", unit: "days" }, { time: "24:00" }, { time: "09:30,bad" },
    { message: "", command: "/admin" },
  ])("rejects invalid or unauthorized schedules %o before saving", async options => {
    await invoke("add", { ...daily, ...options });
    expect(db.create).not.toHaveBeenCalled();
  });

  it("restricts removal by ID or number to the creator's active schedules in this server", async () => {
    await invoke("remove", { id: "someone-elses-id" });
    db.findMany.mockResolvedValueOnce([{ id: "my-id" }]);
    await invoke("remove", { number: 1 });
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: active }));
    for (const id of ["someone-elses-id", "my-id"]) {
      expect(db.updateMany).toHaveBeenCalledWith({
        where: { ...active, id }, data: { is_active: false },
      });
    }
  });
});

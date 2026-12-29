import type { ButtonInteraction } from "discord.js";
import { expect, it, vi } from "vitest";
import { handleGenerateUploadLink } from "./buttonHandlers";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), create: vi.fn() }));
vi.mock("../../services/prismaService", () => ({
  prisma: { warFight: { findMany: mocks.findMany }, uploadSession: { create: mocks.create } },
}));

it("restricts the upload button to the assigned Discord user and binds the session to that profile", async () => {
  vi.stubEnv("BOT_BASE_URL", "https://example.com");
  try {
    const click = (id: string) => handleGenerateUploadLink({ customId: "upload:war:profile",
      user: { id }, deferReply: vi.fn(), editReply: vi.fn() } as unknown as ButtonInteraction);
    mocks.findMany.mockImplementation(({ where }) => where.player?.discordId === "owner" ? [{ id: "fight" }] : []);
    mocks.create.mockResolvedValue({ token: "fixture" });
    await click("other");
    expect(mocks.create).not.toHaveBeenCalled();
    await click("owner");
    expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { warId: "war", playerId: "profile", player: { discordId: "owner" } },
    }));
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ playerId: "profile", fightIds: ["fight"] }) });
  } finally { vi.unstubAllEnvs(); }
});

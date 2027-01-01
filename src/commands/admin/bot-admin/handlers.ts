
import { ChatInputCommandInteraction } from "discord.js";
import { prisma } from "../../../services/prismaService";
import { safeReply } from "../../../utils/errorHandler";

async function setBotAdmin(interaction: ChatInputCommandInteraction, isBotAdmin: boolean) {
  const user = interaction.options.getUser("user", true);
  const updated = await prisma.$transaction(async tx => {
    const target = await tx.botUser.findUnique({
      where: { discordId: user.id },
      select: { id: true },
    });
    if (!target) return false;
    // Keep legacy profile checks in sync with the global command permission.
    const profiles = await tx.player.updateMany({
      where: { discordId: user.id },
      data: { isBotAdmin },
    });
    if (!profiles.count && isBotAdmin) return false;
    await tx.botUser.update({ where: { id: target.id }, data: { isBotAdmin } });
    return true;
  });
  if (!updated) {
    await safeReply(interaction, user.username + " has no registered account with a profile.");
    return;
  }
  await safeReply(interaction, "Bot administrator access " + (isBotAdmin ? "granted to " : "revoked from ") + user.username + ".");
}

export function handleBotAdminAdd(interaction: ChatInputCommandInteraction) {
  return setBotAdmin(interaction, true);
}

export function handleBotAdminRemove(interaction: ChatInputCommandInteraction) {
  return setBotAdmin(interaction, false);
}

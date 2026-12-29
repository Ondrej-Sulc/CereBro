import type { ChatInputCommandInteraction } from "discord.js";
import { Command, CommandAccess } from "../types/command";
import { prisma } from "../services/prismaService";
import { getPlayer } from "./playerHelper";
import { getAlliance } from "./allianceHelper";
import { safeReply } from "./errorHandler";

export function canScheduleCommand(command: Command) {
  return command.data.name !== "schedule" &&
    command.access !== CommandAccess.BOT_ADMIN &&
    command.access !== CommandAccess.ALLIANCE_ADMIN;
}

export async function canExecuteCommand(command: Command, interaction: ChatInputCommandInteraction) {
  switch (command.access) {
    case CommandAccess.PUBLIC:
      return true;
    case CommandAccess.USER:
      return !!await getPlayer(interaction);
    case CommandAccess.ALLIANCE_ADMIN: {
      if (!interaction.inGuild()) {
        await safeReply(
          interaction,
          "This command can only be used in a server."
        );
        return false;
      }
      if (!interaction.memberPermissions?.has("Administrator")) {
        await safeReply(
          interaction,
          "You must be an administrator to use this command."
        );
        return false;
      }
      return true;
    }
    case CommandAccess.BOT_ADMIN: {
      const botUser = await prisma.botUser.findUnique({
        where: { discordId: interaction.user.id },
      });

      if (!botUser?.isBotAdmin) {
        await safeReply(
          interaction,
          "You are not authorized to use this command."
        );
        return false;
      }
      return true;
    }
    case CommandAccess.FEATURE: {
      if (!interaction.inGuild()) {
        await safeReply(
          interaction,
          "This command can only be used in a server."
        );
        return false;
      }
      const alliance = await getAlliance(interaction);
      if (!alliance || !alliance.enabledFeatureCommands.includes(interaction.commandName)) {
        await safeReply(
          interaction,
          "This feature is not enabled for this alliance."
        );
        return false;
      }
      return true;
    }
  }
  return false;
}

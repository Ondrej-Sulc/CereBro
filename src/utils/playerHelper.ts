import { resolveOwnedProfile } from "./activeProfileResolver";
import { User, ChatInputCommandInteraction, ButtonInteraction, ApplicationCommandOptionType } from "discord.js";
import { Player } from "@prisma/client";
import { safeReply } from "./errorHandler";
import { prisma } from "../services/prismaService.js";

import { Prisma } from "@prisma/client";

export type ActivePlayerWithAlliance = Omit<Prisma.PlayerGetPayload<{
  include: { alliance: true }
}>, "isBotAdmin"> & { isBotAdmin: boolean };

export async function getActivePlayer(discordId: string): Promise<ActivePlayerWithAlliance | null> {
  const botUser = await prisma.botUser.findUnique({
    where: { discordId },
    select: { isBotAdmin: true, activeProfileId: true },
  });
  if (!botUser) return null;
  const player = await resolveOwnedProfile(discordId, botUser.activeProfileId,
    (where, orderBy) => prisma.player.findFirst({ where, orderBy, include: { alliance: true } })
  );
  return player && { ...player, isBotAdmin: botUser.isBotAdmin };
}

/**
 * Checks if the caller is authorized to manage (update/delete) the target player's data.
 * Authorization rules:
 * 1. Bot Admins can manage anyone.
 * 2. Players can manage their own profiles.
 * 3. Alliance Officers can manage members of their own alliance.
 */
export function isAuthorizedToManage(caller: ActivePlayerWithAlliance, target: Pick<Player, "id" | "allianceId">): boolean {
  if (caller.isBotAdmin) return true;
  if (caller.id === target.id) return true;
  if (caller.allianceId && caller.allianceId === target.allianceId && caller.isOfficer) return true;
  return false;
}

export async function getPlayer(
  interaction: ChatInputCommandInteraction | ButtonInteraction
): Promise<ActivePlayerWithAlliance | null> {
  let targetUser: User;
  if (interaction.isChatInputCommand()) {
    const playerOption = interaction.options.get("player");
    if (playerOption && playerOption.type === ApplicationCommandOptionType.User) {
        targetUser = playerOption.user!;
    } else {
        targetUser = interaction.user;
    }
  } else {
    targetUser = interaction.user;
  }

  const activePlayer = await getActivePlayer(targetUser.id);

  if (!activePlayer) {
    await safeReply(interaction, `Player ${targetUser.username} has no registered profiles. Please use the /register command.`);
    return null;
  }
  
  return activePlayer;
}

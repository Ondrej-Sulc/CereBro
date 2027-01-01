import { getAlliance } from "../../../utils/allianceHelper";
import type { Alliance } from "@prisma/client";
import { ChatInputCommandInteraction, EmbedBuilder } from 'discord.js';
import loggerService from '../../../services/loggerService';
import { checkAndCleanupAlliance } from '../../../services/allianceService.js';
import { changePlayerAlliance } from '../../../services/allianceMembershipService.js';

export async function handleAllianceManageRemove(interaction: ChatInputCommandInteraction, officerAlliance?: Alliance) {
  const { prisma } = await import('../../../services/prismaService.js');
  const userToRemove = interaction.options.getUser('user', true);

  if (!interaction.guildId) {
    await interaction.editReply('This command can only be used in a server.');
    return;
  }

  try {
    const selected = officerAlliance ?? await getAlliance(interaction);
    if (!selected || selected.guildId !== interaction.guildId) {
      await interaction.editReply("Choose a profile in the intended alliance first.");
      return;
    }
    const matches = await prisma.player.findMany({
      where: { discordId: userToRemove.id, allianceId: selected.id },
      take: 2,
    });
    if (matches.length > 1) {
      await interaction.editReply("This user has multiple profiles in this alliance. Remove the intended profile on the website.");
      return;
    }
    const [player] = matches;
    if (!player) {
      await interaction.editReply({ content: `The user <@${userToRemove.id}> is not registered in this alliance.` });
      return;
    }

    const allianceId = selected.id;

    await prisma.$transaction(async (tx) => {
      await changePlayerAlliance(tx, player.id, allianceId, null);
    });

    // Cleanup empty alliance
    await checkAndCleanupAlliance(allianceId);

    const embed = new EmbedBuilder()
      .setColor(0x00FF00)
      .setTitle('Player Removed')
      .setDescription(`Successfully removed <@${userToRemove.id}> (${player.ingameName}) from the alliance.`)
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
    loggerService.info({
      guildId: interaction.guildId,
      admin: interaction.user.tag,
      removedUser: userToRemove.tag,
    }, `Player ${userToRemove.tag} removed from alliance`);

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    loggerService.error({ error: errorMessage, guildId: interaction.guildId }, 'Error removing player from alliance');
    await interaction.editReply('An error occurred while removing the player.');
  }
}

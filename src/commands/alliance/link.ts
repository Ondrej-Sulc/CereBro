import type { Alliance } from "@prisma/client";
import { ChatInputCommandInteraction, EmbedBuilder } from 'discord.js';
import { prisma } from '../../services/prismaService';
import loggerService from '../../services/loggerService';
import { syncRolesForGuild } from './sync-roles';

export async function handleAllianceLink(interaction: ChatInputCommandInteraction, officerAlliance?: Alliance) {
  if (!interaction.guildId || !interaction.guild) {
    await interaction.editReply('This command can only be used in a server.');
    return;
  }

  const code = interaction.options.getString('code', true).toUpperCase();

  try {
    const targetAlliance = await prisma.alliance.findFirst({
      where: {
        linkCode: code,
        linkCodeExpires: {
          gt: new Date(),
        },
      },
    });

    if (!targetAlliance || (officerAlliance && officerAlliance.id !== targetAlliance.id)) {
      await interaction.editReply('❌ Invalid or expired link code. Please generate a new one on the CereBro website.');
      return;
    }

    // Consume this code once. Other alliances in this server are independent.
    await prisma.alliance.update({
        where: { id: targetAlliance.id, linkCode: code, linkCodeExpires: { gt: new Date() } },
        data: { 
            guildId: interaction.guildId,
            linkCode: null,
            linkCodeExpires: null
        }
    });

    await syncRolesForGuild(interaction.guild, targetAlliance.id);

    const embed = new EmbedBuilder()
      .setColor(0x00FF00)
      .setTitle('Alliance Linked Successfully')
      .setDescription(`The alliance **${targetAlliance.name}** is now linked to this Discord server.\n\nAutomatic role synchronization has been triggered.`) 
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
    loggerService.info({
      guildId: interaction.guildId,
      allianceId: targetAlliance.id,
      linkedBy: interaction.user.tag,
    }, `Alliance ${targetAlliance.name} linked to guild`);

  } catch (error) {
    loggerService.error({ errorType: error instanceof Error ? error.name : 'unknown', guildId: interaction.guildId }, 'Error linking alliance');
    await interaction.editReply('An error occurred while linking the alliance.');
  }
}

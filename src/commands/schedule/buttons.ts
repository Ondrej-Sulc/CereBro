import { ButtonInteraction, MessageFlags } from "discord.js";
import { cancelSchedule } from "../../services/schedulerService";
import { registerButtonHandler } from "../../utils/buttonHandlerRegistry";

/**
 * Handles the button interaction for removing a schedule.
 * @param interaction - The button interaction object.
 */
export async function handleRemoveScheduleButton(
  interaction: ButtonInteraction
) {
  const scheduleId = interaction.customId.replace("remove-schedule-", "");
  const removed = interaction.guildId && await cancelSchedule(
    scheduleId, { guildId: interaction.guildId, creatorId: interaction.user.id }, interaction.client
  );
  await interaction.reply({
    content: removed ? "Schedule removed." : "Active schedule not found.",
    flags: [MessageFlags.Ephemeral],
  });
}

export function registerScheduleHandlers() {
  registerButtonHandler("remove-schedule-", handleRemoveScheduleButton);
}

import { ChatInputCommandInteraction } from "discord.js";
import { getOwnedSchedules } from "../../services/scheduleDbService";
import { cancelSchedule } from "../../services/schedulerService";
import { safeReply } from "../../utils/errorHandler";

export async function handleScheduleRemove(interaction: ChatInputCommandInteraction<"cached" | "raw">) {
    const owner = { guildId: interaction.guildId, creatorId: interaction.user.id };
    let id = interaction.options.getString("id");
    const number = interaction.options.getInteger("number");
    if (!id && number) {
      const schedules = await getOwnedSchedules(owner);
      if (number < 1 || number > schedules.length) {
        await safeReply(
          interaction,
          `❌ Invalid schedule number. Use /schedule list to see numbers.`
        );
        return;
      }
      id = schedules[number - 1].id;
    }
    if (!id) {
      await safeReply(
        interaction,
        `❌ Please provide either an ID or a list number.`
      );
      return;
    }
    const removed = await cancelSchedule(id, owner, interaction.client);
    await safeReply(interaction, removed ? "Schedule removed." : "Active schedule not found.");
}

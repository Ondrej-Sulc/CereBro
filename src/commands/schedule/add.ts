import { ChatInputCommandInteraction } from "discord.js";
import { addSchedule, ScheduleFrequency } from "../../services/scheduleDbService";
import { startScheduler, resolveScheduleTarget, prepareScheduledCommand } from "../../services/schedulerService";
import { safeReply } from "../../utils/errorHandler";

export async function handleScheduleAdd(interaction: ChatInputCommandInteraction<"cached" | "raw">) {
    const owner = { guildId: interaction.guildId, creatorId: interaction.user.id };
    const name = interaction.options.getString("name", true);
    const frequency = interaction.options.getString(
      "frequency",
      true
    ) as keyof typeof ScheduleFrequency;
    const time = interaction.options.getString("time", true);
    const command = interaction.options.getString("command") || null;
    const message = interaction.options.getString("message") || null;
    const target_user_id = interaction.options.getString("target_user_id") || null;
    const target_channel_id = interaction.options.getString("target_channel_id") ||
      (target_user_id ? null : interaction.channelId);
    const day = interaction.options.getString("day") || null;
    const interval = interaction.options.getString("interval") || null;
    const rawUnit = interaction.options.getString("unit");
    const unit = rawUnit === "days" || rawUnit === "weeks" ? rawUnit : null;

    // Require at least one of command or message
    if (!command && !message) {
      await safeReply(
        interaction,
        "❌ Please provide either a command or a message to schedule."
      );
      return;
    }

    const weekday = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
    const validTime = time.split(",").every(value => /^([01]?\d|2[0-3]):[0-5]\d$/.test(value.trim()));
    const validFrequency = frequency === "daily" ||
      (frequency === "weekly" && weekday.test(day ?? "")) ||
      (frequency === "monthly" && /^(?:[1-9]|[12]\d|3[01])$/.test(day ?? "")) ||
      (frequency === "every" && Number.isSafeInteger(Number(interval ?? "1")) && Number(interval ?? "1") > 0 &&
        (unit === "days" || (unit === "weeks" && weekday.test(day ?? ""))));
    if (!validTime || !validFrequency) {
      await safeReply(interaction, "Use HH:mm times. Choose a weekday for weekly schedules or a date (1-31) for monthly schedules. For intervals, choose a positive number of days or weeks and a weekday for weeks.");
      return;
    }
    if (target_channel_id && !/^\d{1,20}$/.test(target_channel_id)) {
      await safeReply(interaction, "Enter a valid Discord channel ID.");
      return;
    }
    const target = await resolveScheduleTarget(interaction.client, {
      ...owner, target_channel_id, target_user_id, command: message ? null : command,
    });
    if (!target) {
      await safeReply(interaction, "Choose your own Discord ID or one channel in this server where you can post.");
      return;
    }

    if (command && !message && !await prepareScheduledCommand(interaction.client, command, target)) {
      await safeReply(interaction, "That command is unavailable or you do not have permission to schedule it.");
      return;
    }

    await addSchedule({
      ...owner,
      name,
      frequency,
      time,
      command: message ? null : command,
      message,
      target_channel_id,
      target_user_id,
      day,
      interval,
      unit,
    });
    await startScheduler(interaction.client);
    await safeReply(
      interaction,
      `✅ Scheduled task:
- Name: **${name}**
- Frequency: **${frequency}**
- Time: **${time}**
- ${ 
        message
          ? `Message: 

${message}`
          : `Command: 

${command}`
      }
${ 
  day
    ? `- Day: ${day}\n`
    : "" 
}${ 
        interval
          ? `- Interval: ${interval}\n`
          : "" 
}${ 
        unit
          ? `- Unit: ${unit}\n`
          : "" 
}${ 
        target_channel_id
          ? `- Channel: <#${target_channel_id}>\n`
          : "" 
}${ 
        target_user_id
          ? `- User: <@${target_user_id}>\n`
          : "" 
}`
    );
}
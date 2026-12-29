import cron, { ScheduledTask } from "node-cron";
import { DateTime } from "luxon";
import {
  deactivateSchedule, getActiveSchedule, getSchedulerJobs, recordScheduleRun,
  type NewSchedulePayload, type Schedule, type ScheduleOwner,
} from "./scheduleDbService";
import { canExecuteCommand, canScheduleCommand } from "../utils/commandAccess";
import {
  Client,
  ChannelType,
  MessageFlagsBitField,
  MessageFlags,
  type InteractionReplyOptions,
  ChatInputCommandInteraction,
  InteractionType,
  ApplicationCommandOptionType,
} from "discord.js";
import { config } from "../config";
import { commands } from "../utils/commandHandler";
import { getPosthogClient } from "./posthogService";
import loggerService from "./loggerService";
import { syncRolesForGuild } from "../commands/alliance/sync-roles";

type ScheduleJob = { client: Client; task: ScheduledTask; schedule: Schedule };
let jobs = new Map<string, ScheduleJob>();
let hourlySync: { client: Client; task: ScheduledTask } | undefined;
let reloadId = 0;

export async function syncAllAllianceRoles(client: Client) {
  const { prisma } = await import("./prismaService.js");
  loggerService.info('Starting hourly alliance role sync...');
  const alliances = await prisma.alliance.findMany({
    where: {
      syncRolesFromDiscord: true,
      OR: [
        { officerRole: { not: null } },
        { plannerRole: { not: null } },
        { battlegroup1Role: { not: null } },
        { battlegroup2Role: { not: null } },
        { battlegroup3Role: { not: null } },
      ],
    },
  });

  for (const alliance of alliances) {
    try {
      if (!alliance.guildId) continue;
      
      let guild = client.guilds.cache.get(alliance.guildId);
      if (!guild) {
        try {
          guild = await client.guilds.fetch(alliance.guildId);
        } catch (fetchError: any) {
          if (fetchError.code === 10004) { // Unknown Guild
            loggerService.warn({ allianceId: alliance.id, guildId: alliance.guildId }, `Bot is not in guild for alliance ${alliance.name}. Clearing guildId association.`);
            await prisma.alliance.update({
              where: { id: alliance.id },
              data: { guildId: null }
            });
            continue;
          }
          throw fetchError;
        }
      }

      await syncRolesForGuild(guild, alliance.id);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      loggerService.error({ error: errorMessage, allianceId: alliance.id, guildId: alliance.guildId }, `Error syncing roles for alliance ${alliance.name}`);
    }
  }
  loggerService.info('Finished hourly alliance role sync.');
}

function getCronExpressions(schedule: Schedule): string[] {
  const times = (schedule.time || "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const crons: string[] = [];

  for (const time of times) {
    const [hour, minute] = time.split(":").map(Number);
    if (isNaN(hour) || isNaN(minute)) continue;

    const dayOfMonth = schedule.day ? parseInt(schedule.day, 10) : 1;
    const dayOfWeekMap: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };
    const dayOfWeek = schedule.day
      ? dayOfWeekMap[schedule.day.toLowerCase()] ?? 1
      : 1;

    switch (schedule.frequency) {
      case "daily":
        crons.push(`${minute} ${hour} * * *`);
        break;
      case "weekly":
        crons.push(`${minute} ${hour} * * ${dayOfWeek}`);
        break;
      case "monthly":
        crons.push(`${minute} ${hour} ${dayOfMonth} * *`);
        break;
      case "every":
        if (schedule.unit === "days") {
          crons.push(`${minute} ${hour} * * *`);
        } else if (schedule.unit === "weeks") {
          crons.push(`${minute} ${hour} * * ${dayOfWeek}`);
        }
        break;
    }
  }
  return crons;
}

function parseArgs(argsString: string): Map<string, string | null> {
  const args = new Map<string, string | null>();
  if (!argsString) return args;

  const parts = argsString.split(/\s+(?=[\w-]+:)(?=(?:[^"]*"[^"]*")*[^"]*$)/g);
  for (const part of parts) {
    const [key, ...valueParts] = part.split(":");
    if (key && valueParts.length > 0) {
      let value = valueParts.join(":").trim();
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.substring(1, value.length - 1);
      }
      args.set(key, value);
    }
  }
  return args;
}

type ScheduleDestination = Pick<NewSchedulePayload,
  "guildId" | "creatorId" | "target_channel_id" | "target_user_id" | "command"
>;

export async function resolveScheduleTarget(client: Client, schedule: ScheduleDestination) {
  const { creatorId, guildId, target_channel_id: channelId, target_user_id: userId } = schedule;
  if (!guildId || !creatorId || Boolean(channelId) === Boolean(userId)) return null;
  if (userId && userId !== creatorId) return null;

  try {
    const guild = await client.guilds.fetch(guildId);
    const member = await guild.members.fetch({ user: creatorId, force: true });
    if (member.isCommunicationDisabled()) return null;

    if (userId) {
      if (schedule.command && !member.permissions.has("UseApplicationCommands")) return null;
      return { guild, member, memberPermissions: member.permissions, channel: null, target: member.user };
    }

    const channel = await client.channels.fetch(channelId!, { force: true });
    if (!channel || (channel.type !== ChannelType.GuildText &&
        channel.type !== ChannelType.PublicThread && channel.type !== ChannelType.PrivateThread) ||
        channel.guildId !== guildId) return null;

    const memberPermissions = channel.permissionsFor(member);
    if (!memberPermissions?.has(["ViewChannel", channel.isThread() ? "SendMessagesInThreads" : "SendMessages"]) ||
        (schedule.command && !memberPermissions.has("UseApplicationCommands"))) return null;
    if (channel.type === ChannelType.PrivateThread && !memberPermissions.has("ManageThreads") &&
        !(await channel.members.fetch()).has(creatorId)) return null;
    return { guild, member, memberPermissions, channel, target: channel };
  } catch {
    loggerService.warn("[Scheduler] Could not verify the creator or destination.");
    return null;
  }
}

type ScheduledResponse = Omit<InteractionReplyOptions, "flags"> & {
  flags?: ConstructorParameters<typeof MessageFlagsBitField>[0];
};

type VerifiedTarget = NonNullable<Awaited<ReturnType<typeof resolveScheduleTarget>>>;

export async function prepareScheduledCommand(
  client: Client, commandText: string, destination: VerifiedTarget
) {
  const { guild, channel, member, memberPermissions, target } = destination;
  const user = member.user;
  const commandParts = commandText.trim().replace(/^\//, "").split(/\s+/);
  const commandName = commandParts.shift()!;
  const command = commands.get(commandName);
  if (!command || !canScheduleCommand(command)) return null;

  const definition = command.data.toJSON();
  const required = definition.default_member_permissions;
  if (required != null && !memberPermissions.has(required === "0" ? "Administrator" : BigInt(required))) {
    return null;
  }
  const options = definition.options ?? [];
  const groupOption = options.find(option =>
    option.type === ApplicationCommandOptionType.SubcommandGroup && option.name === commandParts[0]);
  const group = groupOption ? commandParts.shift() : null;
  const children = groupOption?.type === ApplicationCommandOptionType.SubcommandGroup
    ? groupOption.options ?? [] : options;
  const sub = children.find(option =>
    option.type === ApplicationCommandOptionType.Subcommand && option.name === commandParts[0]);
  if (!sub && options.some(option => option.type === ApplicationCommandOptionType.Subcommand ||
      option.type === ApplicationCommandOptionType.SubcommandGroup)) return null;

  const subcommand = sub ? commandParts.shift() : null;
  const args = parseArgs(commandParts.join(" "));
  const parameters = sub?.type === ApplicationCommandOptionType.Subcommand ? sub.options ?? [] : options;
  const channels = new Map<string, VerifiedTarget["channel"]>();
  for (const option of parameters) {
    const value = args.get(option.name);
    if (!value) {
      if ("required" in option && option.required) return null;
      continue;
    }
    if (option.type === ApplicationCommandOptionType.Channel) {
      // Commands such as /aq start can post to an option channel instead.
      const id = /^\d{1,20}$/.test(value) ? value :
        guild.channels.cache.find(c => c.name === value.replace(/^#/, ""))?.id;
      if (!id) return null;
      const verified = await resolveScheduleTarget(client, {
        creatorId: user.id, guildId: guild.id, target_channel_id: id,
        target_user_id: null, command: commandText,
      });
      if (!verified?.channel || (commandName === "summarize" &&
          !verified.memberPermissions.has("ReadMessageHistory"))) return null;
      channels.set(option.name, verified.channel);
    }
    if (option.type === ApplicationCommandOptionType.User ||
        option.type === ApplicationCommandOptionType.Attachment ||
        option.type === ApplicationCommandOptionType.Mentionable) return null;
  }
  if (commandName === "summarize" && !channels.has("channel") &&
      (!channel || !memberPermissions.has("ReadMessageHistory"))) return null;

  let authorized = false;
  let privateReply = false;
  const isPrivate = (options?: ScheduledResponse) =>
    options?.ephemeral || new MessageFlagsBitField(options?.flags).has(MessageFlags.Ephemeral);
  const reply = async (options: string | ScheduledResponse) => {
    if (!authorized) return;
    const payload = typeof options === "string" ? { content: options } : options;
    privateReply ||= isPrivate(payload);
    const recipient = privateReply ? user : target;
    const flags = new MessageFlagsBitField(payload.flags).remove(MessageFlags.Ephemeral);
    return recipient.send({ ...payload, flags: flags.bitfield, allowedMentions: { parse: [] } });
  };
  const mockInteraction = {
    client, channel, user, guild, member, memberPermissions, commandName,
    guildId: guild.id,
    channelId: channel?.id,
    type: InteractionType.ApplicationCommand,
    applicationId: client.application?.id || "",
    inGuild: () => true,
    inCachedGuild: () => true,
    isChatInputCommand: () => true,
    isRepliable: () => authorized,
    isMessageComponent: () => false,
    deferReply: async (options?: ScheduledResponse) => {
      privateReply = isPrivate(options);
      mockInteraction.deferred = true;
    },
    editReply: reply,
    reply,
    followUp: reply,
    options: {
      data: [],
      _group: group,
      _subcommand: subcommand,
      _hoistedOptions: [],
      get: () => null,
      getSubcommandGroup: () => group,
      getSubcommand: () => subcommand,
      getString: (name: string) => {
        const value = args.get(name);
        if (!value) return null;
        if (name === "role" && guild) {
          const role = guild.roles.cache.find(
            (r) => r.name === value || r.id === value
          );
          return role ? role.id : null;
        }
        return value;
      },
      getInteger: (name: string) => args.has(name) ? parseInt(args.get(name)!, 10) : null,
      getBoolean: (name: string) => args.has(name) ? args.get(name) === "true" : null,
      getUser: (name: string) => null,
      getMember: (name: string) => null,
      getChannel: (name: string) => channels.get(name) ?? null,
      getRole: (name: string) => {
        const value = args.get(name);
        if (!value) return null;
        if (!guild) return null;
        return (
          guild.roles.cache.get(value) ||
          guild.roles.cache.find((r) => r.name === value) ||
          null
        );
      },
      getMentionable: (name: string) => null,
      getAttachment: (name: string) => null,
      getNumber: (name: string) => args.has(name) ? parseFloat(args.get(name)!) : null,
    },
  } as unknown as ChatInputCommandInteraction;

  if (!await canExecuteCommand(command, mockInteraction)) return null;
  return async () => {
    authorized = true;
    await command.execute(mockInteraction);
  };
}

export async function cancelSchedule(id: string, owner: ScheduleOwner, client: Client) {
  if (!await deactivateSchedule(id, owner)) return false;
  for (const [key, job] of jobs) {
    if (job.schedule.id !== id) continue;
    job.task.destroy();
    jobs.delete(key);
  }
  // Invalidate any older reload, even if its query was already in flight.
  await startScheduler(client);
  return true;
}

function isDue(schedule: Schedule, now: Date) {
  if (schedule.frequency !== "every") return true;
  const interval = Number(schedule.interval || 1);
  if (!Number.isSafeInteger(interval) || interval < 1) return false;
  const anchor = schedule.last_run ?? schedule.createdAt;
  // Calendar days avoid DST changes, cron jitter and month-boundary resets.
  const day = (date: Date) => DateTime.fromJSDate(date, { zone: config.TIMEZONE }).startOf("day");
  const elapsedDays = day(now).diff(day(anchor), "days").days;
  // Other configured times on the same eligible day should still run.
  return (elapsedDays === 0 && !!schedule.last_run) ||
    elapsedDays >= interval * (schedule.unit === "weeks" ? 7 : 1);
}

export async function startScheduler(client: Client) {
  const requestId = ++reloadId;
  const schedules = await getSchedulerJobs();
  if (requestId !== reloadId) return;

  // Inline node-cron tasks start and destroy synchronously. Keep the last
  // working set until all replacements have started, without yielding here.
  const nextJobs = new Map<string, ScheduleJob>();
  const created: ScheduledTask[] = [];
  let replacementSync: ScheduledTask | undefined;
  try {
    prepareScheduleJobs(client, schedules, nextJobs, created);
    for (const task of created) task.start();

    if (hourlySync?.client !== client) {
      replacementSync = cron.createTask('0 * * * *', () => syncAllAllianceRoles(client), {
        timezone: config.TIMEZONE,
      });
      replacementSync.start();
      loggerService.info('[Scheduler] Scheduled hourly alliance role sync.');
    }
  } catch (error) {
    for (const task of created) task.destroy();
    replacementSync?.destroy();
    throw error;
  }

  for (const [key, { task }] of jobs) {
    if (nextJobs.get(key)?.task !== task) task.destroy();
  }
  jobs = nextJobs;
  if (replacementSync) {
    hourlySync?.task.destroy();
    hourlySync = { client, task: replacementSync };
  }
}

function canReuseJob(job: ScheduleJob, client: Client, schedule: Schedule) {
  const status = job.task.getStatus();
  if (job.client !== client || (status !== "idle" && status !== "running")) return false;

  const previous = job.schedule;
  return (
    previous.guildId === schedule.guildId &&
    previous.creatorId === schedule.creatorId &&
    previous.name === schedule.name &&
    previous.target_channel_id === schedule.target_channel_id &&
    previous.target_user_id === schedule.target_user_id &&
    previous.message === schedule.message &&
    previous.command === schedule.command &&
    previous.frequency === schedule.frequency &&
    previous.unit === schedule.unit &&
    previous.interval === schedule.interval &&
    (schedule.frequency !== "every" ||
      (previous.last_run ?? previous.createdAt).getTime() ===
        (schedule.last_run ?? schedule.createdAt).getTime())
  );
}

function prepareScheduleJobs(
  client: Client,
  schedules: Schedule[],
  nextJobs: Map<string, ScheduleJob>,
  created: ScheduledTask[]
) {
  const unowned = schedules.filter(row => !row.guildId || !row.creatorId).length;
  if (unowned) {
    loggerService.warn({ count: unowned }, "[Scheduler] Skipping active schedules without a server or creator.");
  }

  for (const schedule of schedules) {
    if (!schedule.guildId || !schedule.creatorId) continue;
    const owner = { guildId: schedule.guildId, creatorId: schedule.creatorId };
    const cronExprs = getCronExpressions(schedule);

    for (const [index, cronExpr] of cronExprs.entries()) {
      // Include the slot so duplicate times still fire independently.
      const key = JSON.stringify([schedule.id, index, cronExpr, config.TIMEZONE]);
      const previous = jobs.get(key);
      if (previous && canReuseJob(previous, client, schedule)) {
        nextJobs.set(key, previous);
        continue;
      }

      if (!cron.validate(cronExpr)) {
        loggerService.warn(`[Scheduler] Invalid cron for schedule: ${schedule.id}`);
        continue;
      }

      const job = cron.createTask(
        cronExpr,
        async () => {
          const now = new Date();
          if (!isDue(schedule, now)) return;
          const isActive = async () => {
            const active = await getActiveSchedule(schedule.id, owner);
            return !!active && isDue({ ...schedule, last_run: active.last_run ?? schedule.last_run }, now);
          };

          try {
            const destination = await resolveScheduleTarget(client, { ...schedule, ...owner });
            if (!destination) return;
            if (schedule.message) {
              if (!await isActive()) return;
              await destination.target.send({ content: schedule.message, allowedMentions: { parse: [] } });
            } else {
              if (!schedule.command) return;
              const run = await prepareScheduledCommand(client, schedule.command, destination);
              if (!run || !await isActive()) return;
              await run();
            }
            await recordScheduleRun(schedule.id, owner, now);
            schedule.last_run = now;
          } catch (error) {
            loggerService.error({ error, scheduleId: schedule.id }, "[Scheduler] Failed scheduled delivery");
            return;
          }

          try {
            const posthogClient = await getPosthogClient();
            if (posthogClient) {
              posthogClient.capture({
                distinctId: `schedule_${schedule.id}`,
                event: 'schedule_triggered',
                properties: {
                  schedule_id: schedule.id,
                  schedule_name: schedule.name,
                  schedule_frequency: schedule.frequency,
                  schedule_type: schedule.command ? 'command' : 'message',
                  schedule_target_channel_id: schedule.target_channel_id,
                  schedule_target_user_id: schedule.target_user_id,
                  command: schedule.command,
                },
              });
            }
          } catch (e) {
            loggerService.error({ error: e }, "Error capturing PostHog event for schedule trigger");
          }
        },
        { timezone: config.TIMEZONE }
      );

      created.push(job);
      nextJobs.set(key, { client, task: job, schedule });
      loggerService.info(
        `[Scheduler] Scheduled: ${schedule.name} (${cronExpr}) [${schedule.id}]`
      );
    }
  }
}

import cron, { ScheduledTask } from "node-cron";
import { getSchedules, updateSchedule, Schedule } from "./scheduleDbService";
import {
  Client,
  ChannelType,
  TextChannel,
  ThreadChannel,
  CommandInteraction,
  ChatInputCommandInteraction,
  InteractionType,
  ApplicationCommandType,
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
        const interval = schedule.interval
          ? parseInt(schedule.interval, 10)
          : 1;
        if (schedule.unit === "days") {
          crons.push(`${minute} ${hour} */${interval} * *`);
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

  const parts = argsString.split(/\s+(?=\w+:)/g);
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

async function executeScheduledCommand(client: Client, schedule: Schedule) {
  if (!schedule.command) return;

  const targetChannelId = schedule.target_channel_id;
  const targetUserId = schedule.target_user_id;

  if (!targetUserId && !targetChannelId) {
    loggerService.warn(
      `[Scheduler] No target specified for schedule: ${schedule.id}`
    );
    return;
  }

  const commandString = schedule.command.replace(/^\//, "");
  const commandParts = commandString.split(/\s+/);
  const commandName = commandParts.shift()!;

  const command = commands.get(commandName);
  if (!command) {
    loggerService.warn(
      `[Scheduler] Command "${commandName}" not found for schedule: ${schedule.id}`
    );
    return;
  }

  const hasSubcommands = command.data
    ?.toJSON()
    .options?.some((o: any) => o.type === 1 || o.type === 2);
  const subcommand = hasSubcommands ? commandParts.shift() : null;

  const argsString = commandParts.join(" ");
  const args = parseArgs(argsString);

  let channel: TextChannel | ThreadChannel | null = null;
  if (targetChannelId) {
    try {
      const fetchedChannel = await client.channels.fetch(targetChannelId);
      if (
        fetchedChannel &&
        (fetchedChannel.type === ChannelType.GuildText ||
          fetchedChannel.type === ChannelType.PublicThread ||
          fetchedChannel.type === ChannelType.PrivateThread)
      ) {
        channel = fetchedChannel as TextChannel | ThreadChannel;
      }
    } catch (error) {
      loggerService.error(
        { error, channelId: targetChannelId },
        `[Scheduler] Could not fetch channel ${targetChannelId}`
      );
      return;
    }
  }
  const guild = channel?.guild;

  const user = targetUserId ? await client.users.fetch(targetUserId) : null;

  const mockInteraction = {
    client,
    channel,
    user,
    guild,
    commandName,
    type: InteractionType.ApplicationCommand,
    applicationId: client.application?.id || "",
    isChatInputCommand: () => true,
    deferReply: async () => {},
    editReply: async (options: any) => {
      const target = channel || user;
      if (target) {
        await target.send(options);
      }
    },
    reply: async (options: any) => {
      const target = channel || user;
      if (target) {
        await target.send(options);
      }
    },
    followUp: async (options: any) => {
      const target = channel || user;
      if (target) {
        await target.send(options);
      }
    },
    options: {
      data: [],
      _group: null,
      _subcommand: subcommand,
      _hoistedOptions: [],
      getSubcommand: (required = false) => subcommand,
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
      getInteger: (name: string) => parseInt(args.get(name) || "0"),
      getBoolean: (name: string) => args.get(name) === "true",
      getUser: (name: string) => null,
      getMember: (name: string) => null,
      getChannel: (name: string) => {
        const value = args.get(name);
        if (!value) return null;
        const channelName = value.replace(/^#/, "");
        if (!guild) return null;
        return (
          guild.channels.cache.find(
            (c) => c.name === channelName || c.id === value
          ) || null
        );
      },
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
      getNumber: (name: string) => parseFloat(args.get(name) || "0"),
    },
  } as unknown as ChatInputCommandInteraction;

  try {
    await command.execute(mockInteraction);
  } catch (error) {
    loggerService.error(
      { error, scheduleId: schedule.id },
      `[Scheduler] Error executing command for schedule ${schedule.id}`
    );
  }
}

async function sendScheduledMessage(client: Client, schedule: Schedule) {
  if (!schedule.message) return;

  const target = schedule.target_user_id
    ? await client.users.fetch(schedule.target_user_id)
    : schedule.target_channel_id
    ? await client.channels.fetch(schedule.target_channel_id)
    : null;

  if (target && "send" in target) {
    await (target as TextChannel).send(schedule.message);
  }
}

export async function startScheduler(client: Client) {
  const requestId = ++reloadId;
  const schedules = await getSchedules();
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

  // The callback keeps its original snapshot, including during a reload.
  // Only every-N-weeks callbacks use last_run or the creation date.
  const previous = job.schedule;
  return (
    previous.name === schedule.name &&
    previous.target_channel_id === schedule.target_channel_id &&
    previous.target_user_id === schedule.target_user_id &&
    previous.message === schedule.message &&
    previous.command === schedule.command &&
    previous.frequency === schedule.frequency &&
    previous.unit === schedule.unit &&
    previous.interval === schedule.interval &&
    (schedule.frequency !== "every" || schedule.unit !== "weeks" ||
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
  for (const schedule of schedules) {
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
          loggerService.info(
            `[Scheduler] Triggering schedule: ${schedule.name} (${schedule.id})`
          );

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

          if (schedule.frequency === "every" && schedule.unit === "weeks") {
            const interval = parseInt(schedule.interval || "1", 10);
            const lastRun = schedule.last_run || schedule.createdAt;
            const weeksSinceLastRun = Math.floor(
              (new Date().getTime() - lastRun.getTime()) /
                (1000 * 60 * 60 * 24 * 7)
            );

            if (weeksSinceLastRun < interval) {
              return;
            }
          }

          if (schedule.message) {
            await sendScheduledMessage(client, schedule);
          } else if (schedule.command) {
            await executeScheduledCommand(client, schedule);
          }

          await updateSchedule(schedule.id, { last_run: new Date() });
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

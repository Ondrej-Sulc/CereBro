import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import { ApplicationCommandOptionType, ChannelType, MessageFlags, PermissionsBitField, type Client } from 'discord.js';
import { startScheduler, syncAllAllianceRoles } from './schedulerService';
import { getSchedulerJobs, getActiveSchedule, recordScheduleRun, deactivateSchedule, type Schedule } from './scheduleDbService';
import { prisma } from './prismaService';
import { syncRolesForGuild } from '../commands/alliance/sync-roles';
import { commands } from '../utils/commandHandler';
import { CommandAccess, type Command } from '../types/command';
import loggerService from './loggerService';
import { handleRemoveScheduleButton } from '../commands/schedule/buttons';

vi.mock('../config', () => ({ config: { TIMEZONE: 'UTC' } }));

vi.mock('./scheduleDbService', () => ({
  getSchedulerJobs: vi.fn(),
  getActiveSchedule: vi.fn(),
  deactivateSchedule: vi.fn(),
  recordScheduleRun: vi.fn(),
}));

vi.mock('../utils/commandHandler', () => ({
  commands: new Map(),
}));

vi.mock('./posthogService', () => ({
  getPosthogClient: vi.fn(),
}));

const findAlliances = vi.hoisted(() => vi.fn());
vi.mock('./prismaService', () => ({
  prisma: {
    botUser: { findUnique: vi.fn() },
    alliance: {
      findMany: findAlliances,
      update: vi.fn(),
    },
    player: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn() },
  },
}));

vi.mock('../commands/alliance/sync-roles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../commands/alliance/sync-roles')>();
  return { syncRolesForGuild: vi.fn(actual.syncRolesForGuild) };
});
vi.mock('./allianceMembershipService', () => ({}));
vi.mock('./allianceService', () => ({
  checkAndCleanupAlliance: vi.fn(),
}));

vi.mock('./loggerService', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('startScheduler', () => {
  const owner = { guildId: 'guild', creatorId: 'creator' };
  const permissions = new PermissionsBitField(['ViewChannel', 'SendMessages', 'UseApplicationCommands']);
  function clientFor(
    fetchUser = async (id: string) => ({ send: vi.fn() }),
    fetchChannel = async (id: string, options: { force: boolean }) => ({ send: vi.fn() }),
    creatorSend?: ReturnType<typeof vi.fn>,
  ) {
    const guild = {
      id: owner.guildId,
      members: { fetch: vi.fn(async ({ user, force }) => {
        if (!force) throw new Error('Permissions must be refreshed');
        return { user: { id: user, ...(creatorSend ? { send: creatorSend } : await fetchUser(user)) },
          permissions, isCommunicationDisabled: () => false };
      }) },
    };
    return {
      guilds: { fetch: async () => guild },
      channels: { fetch: async (id: string, opts: { force: boolean }) => ({
        type: ChannelType.GuildText, guildId: owner.guildId, id, permissionsFor: () => permissions,
        isThread: () => false, ...await fetchChannel(id, opts),
      }) },
    } as unknown as Client;
  }
  const daily = { ...owner, id: 'daily', name: 'Daily', frequency: 'daily', time: '09:30' } as Schedule;
  const tasks = () => [...cron.getTasks().values()];
  const morning = () => tasks().find(task => task.getNextRun()?.getUTCHours() === 9)!;
  const pause = () => {
    let resume!: () => void;
    const waiting = new Promise<void>(resolve => { resume = resolve; });
    return { waiting, resume };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getActiveSchedule).mockResolvedValue({ last_run: null });
    vi.useFakeTimers({ now: new Date('2026-03-04T12:00:00Z') });
  });

  afterEach(() => {
    for (const task of cron.getTasks().values()) task.destroy();
    commands.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps one hourly sync and one daily task after five add/remove pairs', async () => {
    const alliances = Array.from({ length: 10 }, (_, i) => ({
      id: String(i), guildId: String(i), officerRole: 'officer', syncRolesFromDiscord: true,
    }));
    findAlliances.mockImplementation(async ({ where }) =>
      where.id ? alliances.filter(a => a.id === where.id) : alliances);
    const member = { id: 'member', user: { bot: false }, roles: { cache: new Map() } };
    const list = vi.fn().mockResolvedValue(new Map([[member.id, member]]));
    const cache = new Map(alliances.map(({ guildId }) => [
      guildId, { id: guildId, memberCount: 1, members: { list } },
    ]));
    const client = { guilds: { cache } } as unknown as Client;

    vi.mocked(getSchedulerJobs).mockResolvedValue([daily]);
    await startScheduler(client);
    const hourly = tasks().find(task => task.getNextRun()?.getUTCHours() === 13);
    const original = tasks();
    for (let i = 0; i < 5; i++) {
      vi.mocked(getSchedulerJobs).mockResolvedValueOnce([daily, { ...daily, id: 'extra' }]);
      await startScheduler(client);
      await startScheduler(client);
    }

    const hourlyTasks = tasks().filter(task => task.getNextRun()?.getUTCHours() === 13);
    for (const task of hourlyTasks) await task.execute();
    expect(loggerService.error).not.toHaveBeenCalled();
    expect({
      hourly: hourlyTasks.length,
      daily: tasks().filter(task => task.getNextRun()?.toISOString() === '2026-03-05T09:30:00.000Z').length,
      stopped: tasks().filter(task => task.getStatus() === 'stopped').length,
      memberLists: list.mock.calls.length,
    }).toEqual({ hourly: 1, daily: 1, stopped: 0, memberLists: 10 });
    expect(tasks()).toHaveLength(2);
    expect(hourlyTasks[0]).toBe(hourly);
    expect(tasks().map(task => task.id)).toEqual(original.map(task => task.id));
  });

  it('reuses timers across reordered rows and preserves duplicate times', async () => {
    const client = {} as Client;
    const rows = Array.from({ length: 30 }, (_, i) => ({ ...daily, id: String(i) }));
    rows[0].time = '09:30,09:30';
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce(rows);
    await startScheduler(client);
    const original = tasks();
    expect(original).toHaveLength(rows.length + 2); // duplicate time and hourly sync

    const create = vi.spyOn(cron, 'createTask');
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([
      ...rows.slice(1).reverse().map(row => ({ ...row, last_run: new Date() })),
      { ...rows[0], time: '09:30,10:30' },
    ]);
    await startScheduler(client);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toBe('30 10 * * *');
    expect(tasks()).toHaveLength(original.length);
    expect(original.filter(task => task.getStatus() === 'destroyed')).toHaveLength(1);

    vi.mocked(getSchedulerJobs).mockResolvedValueOnce(rows.slice(1));
    await startScheduler(client);
    expect(tasks()).toHaveLength(rows.length);
    expect(original.slice(0, 2).map(task => task.getStatus())).toEqual(['destroyed', 'destroyed']);
  });

  it('skips legacy schedules with no known owner and only logs the count', async () => {
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{ ...daily, creatorId: null }, { ...daily, guildId: null }]);
    await startScheduler(clientFor());
    expect(tasks()).toHaveLength(1);
    expect(loggerService.warn).toHaveBeenCalledWith({ count: 2 }, expect.stringContaining('Skipping'));
  });

  it.each(['weeks', 'days'])('remembers each every-two-%s run across five ticks without reloading', async unit => {
    const send = vi.fn();
    const row = { ...daily, message: 'reminder', target_user_id: 'creator', frequency: 'every', unit,
      interval: '2', createdAt: new Date('2026-03-30T09:30:00Z') } as Schedule;
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([row]);
    await startScheduler(clientFor(async () => ({ send })));
    const task = morning();
    for (let tick = 1; tick <= 5; tick++) {
      vi.setSystemTime(new Date(row.createdAt.getTime() + tick * (unit === 'weeks' ? 7 : 1) * 86400000 + (tick === 2 ? 978 : 0)));
      await task.execute();
      expect(send).toHaveBeenCalledTimes(Math.floor(tick / 2));
    }
  });

  it('rechecks creator access before every command and keeps ephemeral replies private', async () => {
    const send = vi.fn();
    const creatorSend = vi.fn();
    const execute = vi.fn<Command['execute']>(async interaction => {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await interaction.editReply('private');
    });
    commands.set('profile', { access: CommandAccess.USER, data: { name: 'profile', toJSON: () => ({}) }, execute } as Command);
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{ ...daily, command: '/profile', target_channel_id: 'channel' }]);
    vi.mocked(prisma.botUser.findUnique).mockResolvedValueOnce({ isBotAdmin: false } as any).mockResolvedValueOnce(null);
    vi.mocked(prisma.player.findFirst).mockResolvedValueOnce({ id: 'player' } as any).mockResolvedValue(null);
    await startScheduler(clientFor(undefined, async () => ({ send }), creatorSend));
    await morning().execute();
    await morning().execute();
    expect(execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user: expect.objectContaining({ id: 'creator' }), guildId: 'guild' }));
    expect(prisma.botUser.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.botUser.findUnique).toHaveBeenLastCalledWith({
      where: { discordId: 'creator' }, select: { activeProfileId: true, isBotAdmin: true },
    });
    expect(send).not.toHaveBeenCalled();
    expect(creatorSend).toHaveBeenCalledWith(expect.objectContaining({ content: 'private', flags: 0 }));
    expect(recordScheduleRun).toHaveBeenCalledOnce();
  });

  it.each([
    { target_user_id: 'other' },
    { target_user_id: 'creator', target_channel_id: 'channel' },
  ])('does not send to unconsented or ambiguous DM destinations %o', async destination => {
    const send = vi.fn();
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{ ...daily, ...destination, message: 'private' }]);
    await startScheduler(clientFor(async () => ({ send }), async () => ({ send })));
    await morning().execute();
    expect(send).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();
  });

  it.each([CommandAccess.BOT_ADMIN, CommandAccess.ALLIANCE_ADMIN])('does not schedule privileged commands (%s)', async access => {
    const execute = vi.fn();
    commands.set('admin', { access, data: { name: 'admin' }, execute } as unknown as Command);
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{ ...daily, command: '/admin', target_user_id: 'creator' }]);
    await startScheduler(clientFor());
    await morning().execute();
    expect(execute).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();
  });

  it('rechecks explicit command channel options independently of the delivery channel', async () => {
    const execute = vi.fn();
    const data = { name: 'post', toJSON: () => ({ options: [
      { name: 'channel', type: ApplicationCommandOptionType.Channel },
    ] }) };
    commands.set('post', { access: CommandAccess.PUBLIC, data, execute } as unknown as Command);
    const hidden = '123456789012345678';
    const client = clientFor(undefined, async id => ({
      send: vi.fn(), permissionsFor: () => id === hidden ? new PermissionsBitField() : permissions,
    }));
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{
      ...daily, command: `/post channel:${hidden}`, target_channel_id: 'allowed',
    }]);
    await startScheduler(client);
    await morning().execute();
    expect(execute).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();
  });

  it.each(['other server', 'read only', 'private thread', 'inactive'])('does not deliver to %s', async reason => {
    const send = vi.fn();
    const client = clientFor(undefined, async () => ({
      send, guildId: reason === 'other server' ? 'other' : owner.guildId,
      permissionsFor: () => reason === 'read only' ? new PermissionsBitField(['ViewChannel']) :
        new PermissionsBitField(['ViewChannel', 'SendMessages', 'SendMessagesInThreads']),
      type: reason === 'private thread' ? ChannelType.PrivateThread : ChannelType.GuildText,
      isThread: () => reason === 'private thread', members: { fetch: async () => new Map() },
    }));
    if (reason === 'inactive') vi.mocked(getActiveSchedule).mockResolvedValueOnce(null);
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([{ ...daily, message: 'hello', target_channel_id: 'channel' }]);
    await startScheduler(client);
    await morning().execute();
    expect(send).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();
  });

  it('cancels every slot by button only for the current owner and blocks an already queued delivery', async () => {
    const send = vi.fn();
    const waiting = pause();
    const client = clientFor(async () => { await waiting.waiting; return { send }; });
    const row = { ...daily, time: '09:30,12:30', target_user_id: 'creator', message: 'cancelled' };
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    vi.mocked(deactivateSchedule).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await startScheduler(client);
    const task = morning();
    const button = { client, guildId: 'guild', customId: 'remove-schedule-daily', reply: vi.fn() };
    await handleRemoveScheduleButton({ ...button, user: { id: 'other' } } as any);
    expect(task.getStatus()).toBe('idle');
    expect(deactivateSchedule).toHaveBeenCalledWith('daily', { ...owner, creatorId: 'other' });
    const queued = task.execute();
    await handleRemoveScheduleButton({ ...button, user: { id: 'creator' } } as any);
    vi.mocked(getActiveSchedule).mockResolvedValueOnce(null);
    waiting.resume();
    await queued;
    expect(task.getStatus()).toBe('destroyed');
    expect(tasks()).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();
  });

  it('replaces every-weeks timers when the last run or interval changes', async () => {
    const send = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ send });
    const client = clientFor(fetch);
    const schedule = {
      ...daily, frequency: 'every', unit: 'weeks', interval: '2', day: 'Monday',
      message: 'old', target_user_id: 'creator', createdAt: new Date('2026-02-01'),
    } as Schedule;
    const recent = { ...schedule, last_run: new Date('2026-02-24') };
    vi.mocked(getSchedulerJobs)
      .mockResolvedValueOnce([schedule])
      .mockResolvedValueOnce([recent])
      .mockResolvedValueOnce([{ ...recent, interval: '1' }]);
    await startScheduler(client);
    const initial = morning();
    await startScheduler(client);
    const gated = morning();
    expect(initial.getStatus()).toBe('destroyed');
    await gated.execute();
    expect(fetch).not.toHaveBeenCalled();
    expect(recordScheduleRun).not.toHaveBeenCalled();

    await startScheduler(client);
    expect(gated.getStatus()).toBe('destroyed');
    await morning().execute();
    expect(send).toHaveBeenCalledTimes(1);
    expect(recordScheduleRun).toHaveBeenCalledWith(schedule.id, owner, new Date());
  });

  it('runs only the current timer after edits, deletion and identical re-add before the trigger', async () => {
    vi.setSystemTime(new Date('2026-03-04T09:29:59Z'));
    const send = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ send });
    const client = clientFor(undefined, fetch);
    const row = { ...daily, message: 'first', target_channel_id: 'old-channel' };
    const edited = { ...row, message: 'second', target_channel_id: 'new-channel' };
    vi.mocked(getSchedulerJobs)
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ ...row, message: 'second' }])
      .mockResolvedValueOnce([edited])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([edited]);
    await startScheduler(client);
    const first = morning();
    await startScheduler(client);
    const second = morning();
    expect(first.getStatus()).toBe('destroyed');
    await startScheduler(client);
    const third = morning();
    expect(second.getStatus()).toBe('destroyed');
    await startScheduler(client);
    expect(third.getStatus()).toBe('destroyed');
    await startScheduler(client);
    await vi.advanceTimersByTimeAsync(1010);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('new-channel', { force: true });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: 'second' }));
    expect(recordScheduleRun).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['queued', 'edit'],
    ['fetch', 'edit'],
    ['send', 'remove'],
    ['send', 'unchanged'],
  ])('finishes the original delivery across a reload (%s, %s)', async (phase, change) => {
    vi.setSystemTime(new Date('2026-03-04T09:29:59Z'));
    const pending = pause();
    const send = vi.fn(async () => { if (phase === 'send') await pending.waiting; });
    const fetch = vi.fn(async () => {
      if (phase === 'fetch') await pending.waiting;
      return { send };
    });
    const client = clientFor(undefined, fetch);
    const row = { ...daily, message: 'hello', target_channel_id: 'channel' };
    const next = change === 'edit' ? { ...row, message: 'edited', target_channel_id: 'other' } : { ...row };
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([row]).mockResolvedValueOnce(change === 'remove' ? [] : [next]);
    await startScheduler(client);
    const original = morning();
    // node-cron marks the task running before it queues the callback on a zero-delay timer.
    await vi.advanceTimersByTimeAsync(phase === 'queued' ? 1000 : 1010);
    expect(original.getStatus()).toBe('running');
    expect(fetch).toHaveBeenCalledTimes(phase === 'queued' ? 0 : 1);
    expect(send).toHaveBeenCalledTimes(phase === 'send' ? 1 : 0);
    expect(recordScheduleRun).not.toHaveBeenCalled();
    await startScheduler(client);
    if (change === 'unchanged') expect(morning()).toBe(original);
    else expect(original.getStatus()).toBe('destroyed');
    pending.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('channel', { force: true });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: 'hello' }));
    expect(recordScheduleRun).toHaveBeenCalledExactlyOnceWith(row.id, owner, expect.any(Date));
  });

  it('finishes the running command with its original arguments, then uses the edit', async () => {
    const started = pause();
    const pending = pause();
    const send = vi.fn();
    const client = clientFor(async () => ({ send }));
    const execute = vi.fn<Command['execute']>(async interaction => {
      started.resume();
      await pending.waiting;
      await interaction.reply(interaction.options.getString('text', true));
    });
    commands.set('echo', { access: CommandAccess.PUBLIC, data: { toJSON: () => ({}) }, execute } as Command);
    const row = { ...daily, command: '/echo text:first', target_user_id: 'creator' };
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ ...row, command: '/echo text:second' }]);
    await startScheduler(client);
    const old = morning();
    const running = old.execute();
    await started.waiting;
    await startScheduler(client);
    pending.resume();
    await running;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: 'first' }));
    expect(recordScheduleRun).toHaveBeenCalledTimes(1);
    await morning().execute();
    expect(send).toHaveBeenNthCalledWith(2, expect.objectContaining({ content: 'second' }));
    expect(recordScheduleRun).toHaveBeenCalledTimes(2);
  });

  it('replaces stopped and destroyed jobs on the next reload', async () => {
    const client = {} as Client;
    vi.mocked(getSchedulerJobs).mockResolvedValue([daily]);
    await startScheduler(client);
    morning().stop();
    await startScheduler(client);
    expect(morning().getStatus()).toBe('idle');
    morning().destroy();
    await startScheduler(client);
    expect(morning().getStatus()).toBe('idle');
    expect(tasks()).toHaveLength(2);
  });

  it('keeps both reused and edited timers intact when a later task fails to start', async () => {
    const send = vi.fn();
    const client = clientFor(async () => ({ send }));
    const row = { ...daily, message: 'original', target_user_id: 'creator' };
    const unchanged = { ...daily, id: 'unchanged', time: '08:00' };
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([row, unchanged]).mockResolvedValue([
      unchanged, { ...row, message: 'edited' }, { ...daily, id: 'extra', time: '10:00,11:00' },
    ]);
    await startScheduler(client);
    const original = tasks();
    const create = cron.createTask;
    const spy = vi.spyOn(cron, 'createTask').mockImplementation((expression, callback, options) => {
      const task = create(expression, callback, options);
      if (expression === '0 11 * * *') {
        vi.spyOn(task, 'start').mockImplementationOnce(() => { throw new Error('start failed'); });
      }
      return task;
    });
    await expect(startScheduler(client)).rejects.toThrow('start failed');
    expect(tasks()).toEqual(original);
    await original[0].execute();
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ content: 'original' }));
    spy.mockRestore();
    await startScheduler(client);
    expect(tasks()).toHaveLength(5);
    expect(original[0].getStatus()).toBe('destroyed');
    expect(tasks()).toEqual(expect.arrayContaining(original.slice(1)));
    await morning().execute();
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ content: 'edited' }));
  });

  it('routes the next trigger to the replacement client for an identical schedule', async () => {
    vi.setSystemTime(new Date('2026-03-04T09:29:59Z'));
    const send = vi.fn();
    const oldFetch = vi.fn().mockResolvedValue({ send });
    const newFetch = vi.fn().mockResolvedValue({ send });
    vi.mocked(getSchedulerJobs).mockResolvedValue([{ ...daily, message: 'hello', target_channel_id: 'channel' }]);
    await startScheduler(clientFor(undefined, oldFetch));
    const [retired] = tasks();
    await startScheduler(clientFor(undefined, newFetch));
    expect(retired.getStatus()).toBe('destroyed');
    await vi.advanceTimersByTimeAsync(1010);
    expect(oldFetch).not.toHaveBeenCalled();
    expect(newFetch).toHaveBeenCalledWith('channel', { force: true });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('ignores a late read from the previous client and retires its tasks', async () => {
    const previous = {} as Client;
    const get = vi.fn().mockReturnValue({ id: 'guild' });
    const current = { guilds: { cache: { get } } } as unknown as Client;
    vi.mocked(getSchedulerJobs).mockResolvedValueOnce([daily]);
    await startScheduler(previous);
    const retired = tasks();

    let finishRead!: (schedules: Schedule[]) => void;
    vi.mocked(getSchedulerJobs)
      .mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }))
      .mockResolvedValueOnce([]);
    const pending = startScheduler(previous);
    await startScheduler(current);
    finishRead([daily]);
    await pending;

    expect(retired.map(task => task.getStatus())).toEqual(['destroyed', 'destroyed']);
    expect(tasks()).toHaveLength(1);
    findAlliances.mockResolvedValueOnce([{ id: 'alliance', guildId: 'guild' }]).mockResolvedValueOnce([]);
    await tasks()[0].execute();
    expect(get).toHaveBeenCalledWith('guild');
  });

  it('keeps working tasks on read or startup failure and can retry', async () => {
    const client = {} as Client;
    vi.mocked(getSchedulerJobs).mockResolvedValue([daily]);
    await startScheduler(client);
    const original = tasks();

    vi.mocked(getSchedulerJobs).mockRejectedValueOnce(new Error('read failed'));
    await expect(startScheduler(client)).rejects.toThrow('read failed');
    expect(tasks()).toEqual(original);

    const createTask = cron.createTask;
    vi.spyOn(cron, 'createTask').mockImplementation((expression, callback, options) => {
      const task = createTask(expression, callback, options);
      if (expression === '0 * * * *') {
        vi.spyOn(task, 'start').mockImplementationOnce(() => { throw new Error('start failed'); });
      }
      return task;
    });
    const replacement = {} as Client;
    await expect(startScheduler(replacement)).rejects.toThrow('start failed');
    expect(tasks()).toEqual(original);
    expect(original.map(task => task.getStatus())).toEqual(['idle', 'idle']);

    vi.mocked(cron.createTask).mockRestore();
    await startScheduler(replacement);
    expect(tasks()).toHaveLength(2);
    expect(original.map(task => task.getStatus())).toEqual(['destroyed', 'destroyed']);
  });
});

describe('syncAllAllianceRoles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queries only inbound-sync-enabled alliances and includes planner-only role configs', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([]);
    const client = {
      guilds: {
        cache: {
          get: vi.fn(),
        },
        fetch: vi.fn(),
      },
    };

    await syncAllAllianceRoles(client as never);

    expect(prisma.alliance.findMany).toHaveBeenCalledWith({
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
    expect(syncRolesForGuild).not.toHaveBeenCalled();
  });
});

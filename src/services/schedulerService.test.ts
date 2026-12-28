import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import type { Client } from 'discord.js';
import { startScheduler, syncAllAllianceRoles } from './schedulerService';
import { getSchedules, updateSchedule, type Schedule } from './scheduleDbService';
import { prisma } from './prismaService';
import { syncRolesForGuild } from '../commands/alliance/sync-roles';
import { commands } from '../utils/commandHandler';
import type { Command } from '../types/command';
import loggerService from './loggerService';

vi.mock('../config', () => ({ config: { TIMEZONE: 'UTC' } }));

vi.mock('./scheduleDbService', () => ({
  getSchedules: vi.fn(),
  updateSchedule: vi.fn(),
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
    alliance: {
      findMany: findAlliances,
      update: vi.fn(),
    },
    player: { findMany: vi.fn().mockResolvedValue([]) },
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
  const daily = { id: 'daily', name: 'Daily', frequency: 'daily', time: '09:30' } as Schedule;
  const tasks = () => [...cron.getTasks().values()];
  const morning = () => tasks().find(task => task.getNextRun()?.getUTCHours() === 9)!;
  const pause = () => {
    let resume!: () => void;
    const waiting = new Promise<void>(resolve => { resume = resolve; });
    return { waiting, resume };
  };

  beforeEach(() => {
    vi.clearAllMocks();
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

    vi.mocked(getSchedules).mockResolvedValue([daily]);
    await startScheduler(client);
    const hourly = tasks().find(task => task.getNextRun()?.getUTCHours() === 13);
    const original = tasks();
    for (let i = 0; i < 5; i++) {
      vi.mocked(getSchedules).mockResolvedValueOnce([daily, { ...daily, id: 'extra' }]);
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
    vi.mocked(getSchedules).mockResolvedValueOnce(rows);
    await startScheduler(client);
    const original = tasks();
    expect(original).toHaveLength(rows.length + 2); // duplicate time and hourly sync

    const create = vi.spyOn(cron, 'createTask');
    vi.mocked(getSchedules).mockResolvedValueOnce([
      ...rows.slice(1).reverse().map(row => ({ ...row, last_run: new Date() })),
      { ...rows[0], time: '09:30,10:30' },
    ]);
    await startScheduler(client);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toBe('30 10 * * *');
    expect(tasks()).toHaveLength(original.length);
    expect(original.filter(task => task.getStatus() === 'destroyed')).toHaveLength(1);

    vi.mocked(getSchedules).mockResolvedValueOnce(rows.slice(1));
    await startScheduler(client);
    expect(tasks()).toHaveLength(rows.length);
    expect(original.slice(0, 2).map(task => task.getStatus())).toEqual(['destroyed', 'destroyed']);
  });

  it('replaces every-weeks timers when the last run or interval changes', async () => {
    const send = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ send });
    const client = { users: { fetch } } as unknown as Client;
    const schedule = {
      ...daily, frequency: 'every', unit: 'weeks', interval: '2', day: 'Monday',
      message: 'old', target_user_id: 'old-user', createdAt: new Date('2026-02-01'),
    } as Schedule;
    const recent = { ...schedule, last_run: new Date('2026-02-24') };
    vi.mocked(getSchedules)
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
    expect(updateSchedule).not.toHaveBeenCalled();

    await startScheduler(client);
    expect(gated.getStatus()).toBe('destroyed');
    await morning().execute();
    expect(send).toHaveBeenCalledTimes(1);
    expect(updateSchedule).toHaveBeenCalledWith(schedule.id, { last_run: new Date() });
  });

  it('runs only the current timer after edits, deletion and identical re-add before the trigger', async () => {
    vi.setSystemTime(new Date('2026-03-04T09:29:59Z'));
    const send = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ send });
    const client = { users: { fetch } } as unknown as Client;
    const row = { ...daily, message: 'first', target_user_id: 'old-user' };
    const edited = { ...row, message: 'second', target_user_id: 'new-user' };
    vi.mocked(getSchedules)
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
    expect(fetch).toHaveBeenCalledExactlyOnceWith('new-user');
    expect(send).toHaveBeenCalledExactlyOnceWith('second');
    expect(updateSchedule).toHaveBeenCalledTimes(1);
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
    const client = { channels: { fetch } } as unknown as Client;
    const row = { ...daily, message: 'hello', target_channel_id: 'channel' };
    const next = change === 'edit' ? { ...row, message: 'edited', target_channel_id: 'other' } : { ...row };
    vi.mocked(getSchedules).mockResolvedValueOnce([row]).mockResolvedValueOnce(change === 'remove' ? [] : [next]);
    await startScheduler(client);
    const original = morning();
    // node-cron marks the task running before it queues the callback on a zero-delay timer.
    await vi.advanceTimersByTimeAsync(phase === 'queued' ? 1000 : 1010);
    expect(original.getStatus()).toBe('running');
    expect(fetch).toHaveBeenCalledTimes(phase === 'queued' ? 0 : 1);
    expect(send).toHaveBeenCalledTimes(phase === 'send' ? 1 : 0);
    expect(updateSchedule).not.toHaveBeenCalled();
    await startScheduler(client);
    if (change === 'unchanged') expect(morning()).toBe(original);
    else expect(original.getStatus()).toBe('destroyed');
    pending.resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('channel');
    expect(send).toHaveBeenCalledExactlyOnceWith('hello');
    expect(updateSchedule).toHaveBeenCalledExactlyOnceWith(row.id, { last_run: expect.any(Date) });
  });

  it('finishes the running command with its original arguments, then uses the edit', async () => {
    const started = pause();
    const pending = pause();
    const send = vi.fn();
    const client = { users: { fetch: async () => ({ send }) } } as unknown as Client;
    const execute = vi.fn<Command['execute']>(async interaction => {
      started.resume();
      await pending.waiting;
      await interaction.reply(interaction.options.getString('text', true));
    });
    commands.set('echo', { execute } as Command);
    const row = { ...daily, command: '/echo text:first', target_user_id: 'user' };
    vi.mocked(getSchedules).mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ ...row, command: '/echo text:second' }]);
    await startScheduler(client);
    const old = morning();
    const running = old.execute();
    await started.waiting;
    await startScheduler(client);
    pending.resume();
    await running;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledExactlyOnceWith('first');
    expect(updateSchedule).toHaveBeenCalledTimes(1);
    await morning().execute();
    expect(send).toHaveBeenNthCalledWith(2, 'second');
    expect(updateSchedule).toHaveBeenCalledTimes(2);
  });

  it('replaces stopped and destroyed jobs on the next reload', async () => {
    const client = {} as Client;
    vi.mocked(getSchedules).mockResolvedValue([daily]);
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
    const client = { users: { fetch: async () => ({ send }) } } as unknown as Client;
    const row = { ...daily, message: 'original', target_user_id: 'user' };
    const unchanged = { ...daily, id: 'unchanged', time: '08:00' };
    vi.mocked(getSchedules).mockResolvedValueOnce([row, unchanged]).mockResolvedValue([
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
    expect(send).toHaveBeenLastCalledWith('original');
    spy.mockRestore();
    await startScheduler(client);
    expect(tasks()).toHaveLength(5);
    expect(original[0].getStatus()).toBe('destroyed');
    expect(tasks()).toEqual(expect.arrayContaining(original.slice(1)));
    await morning().execute();
    expect(send).toHaveBeenLastCalledWith('edited');
  });

  it('routes the next trigger to the replacement client for an identical schedule', async () => {
    vi.setSystemTime(new Date('2026-03-04T09:29:59Z'));
    const send = vi.fn();
    const oldFetch = vi.fn().mockResolvedValue({ send });
    const newFetch = vi.fn().mockResolvedValue({ send });
    vi.mocked(getSchedules).mockResolvedValue([{ ...daily, message: 'hello', target_channel_id: 'channel' }]);
    await startScheduler({ channels: { fetch: oldFetch } } as unknown as Client);
    const [retired] = tasks();
    await startScheduler({ channels: { fetch: newFetch } } as unknown as Client);
    expect(retired.getStatus()).toBe('destroyed');
    await vi.advanceTimersByTimeAsync(1010);
    expect(oldFetch).not.toHaveBeenCalled();
    expect(newFetch).toHaveBeenCalledWith('channel');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('ignores a late read from the previous client and retires its tasks', async () => {
    const previous = {} as Client;
    const get = vi.fn().mockReturnValue({ id: 'guild' });
    const current = { guilds: { cache: { get } } } as unknown as Client;
    vi.mocked(getSchedules).mockResolvedValueOnce([daily]);
    await startScheduler(previous);
    const retired = tasks();

    let finishRead!: (schedules: Schedule[]) => void;
    vi.mocked(getSchedules)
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
    vi.mocked(getSchedules).mockResolvedValue([daily]);
    await startScheduler(client);
    const original = tasks();

    vi.mocked(getSchedules).mockRejectedValueOnce(new Error('read failed'));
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

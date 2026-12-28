import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import type { Client } from 'discord.js';
import { startScheduler, syncAllAllianceRoles } from './schedulerService';
import { getSchedules, updateSchedule, type Schedule } from './scheduleDbService';
import { prisma } from './prismaService';
import { syncRolesForGuild } from '../commands/alliance/sync-roles';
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

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date('2026-03-04T12:00:00Z') });
  });

  afterEach(() => {
    for (const task of cron.getTasks().values()) task.destroy();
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

  it('reads the latest target, message and every-weeks gate from the committed reload', async () => {
    const send = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ send });
    const client = { users: { fetch } } as unknown as Client;
    const schedule = {
      ...daily, frequency: 'every', unit: 'weeks', interval: '2', day: 'Monday',
      message: 'old', target_user_id: 'old-user', createdAt: new Date('2026-02-01'),
    } as Schedule;
    const recent = { ...schedule, message: 'new', target_user_id: 'new-user', last_run: new Date('2026-02-24') };
    vi.mocked(getSchedules)
      .mockResolvedValueOnce([schedule])
      .mockResolvedValueOnce([recent])
      .mockResolvedValueOnce([{ ...recent, interval: '1' }]);
    await startScheduler(client);
    const [task] = tasks();
    await startScheduler(client);
    await task.execute();
    expect(fetch).not.toHaveBeenCalled();
    expect(updateSchedule).not.toHaveBeenCalled();

    await startScheduler(client);
    expect(tasks()[0]).toBe(task);
    await task.execute();
    expect(fetch).toHaveBeenCalledWith('new-user');
    expect(send).toHaveBeenCalledWith('new');
    expect(updateSchedule).toHaveBeenCalledWith(schedule.id, { last_run: new Date() });
  });

  it('rolls back new tasks and pending callback edits when a later task fails to start', async () => {
    const send = vi.fn();
    const client = { users: { fetch: async () => ({ send }) } } as unknown as Client;
    const row = { ...daily, message: 'original', target_user_id: 'user' };
    vi.mocked(getSchedules).mockResolvedValueOnce([row]).mockResolvedValue([
      { ...row, message: 'edited' }, { ...daily, id: 'extra', time: '10:00,11:00' },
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
    expect(tasks()).toHaveLength(4);
    await original[0].execute();
    expect(send).toHaveBeenLastCalledWith('edited');
  });

  it('retires callbacks even if another client loads the same schedule', async () => {
    const send = vi.fn();
    const oldFetch = vi.fn().mockResolvedValue({ send });
    const newFetch = vi.fn().mockResolvedValue({ send });
    vi.mocked(getSchedules).mockResolvedValue([{ ...daily, message: 'hello', target_channel_id: 'channel' }]);
    await startScheduler({ channels: { fetch: oldFetch } } as unknown as Client);
    const [retired] = tasks();
    await startScheduler({ channels: { fetch: newFetch } } as unknown as Client);
    expect(retired.getStatus()).toBe('destroyed');
    await retired.execute();
    await tasks()[0].execute();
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

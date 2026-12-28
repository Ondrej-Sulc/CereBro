import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import type { Client } from 'discord.js';
import { startScheduler, syncAllAllianceRoles } from './schedulerService';
import { getSchedules, type Schedule } from './scheduleDbService';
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

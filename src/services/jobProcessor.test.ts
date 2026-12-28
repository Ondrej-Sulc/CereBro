import type { Client } from 'discord.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startJobProcessor } from './jobProcessor';

const { botJob, player, notify } = vi.hoisted(() => ({
  botJob: {
    findMany: vi.fn(), updateManyAndReturn: vi.fn(), updateMany: vi.fn(),
  },
  player: { findUnique: vi.fn() },
  notify: vi.fn(),
}));
vi.mock('./prismaService', () => ({ prisma: { botJob, player } }));
vi.mock('./loggerService', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('./jobHandlers/warVideoNotification', () => ({ handleWarVideoNotification: notify }));
vi.mock('./jobHandlers/deathVideoNotification', () => ({}));
vi.mock('./jobHandlers/distributeWarPlan', () => ({}));
vi.mock('./jobHandlers/distributeDefensePlan', () => ({}));
vi.mock('./jobHandlers/leaveGuild', () => ({}));
vi.mock('./jobHandlers/assignSupporterRole', () => ({}));
vi.mock('./jobHandlers/syncAllianceRoles', () => ({}));

const add = vi.fn();
const member = { roles: { cache: new Map(), add } };
const guild = { members: { fetch: async () => member } };
const client = { guilds: { fetch: async () => guild } } as unknown as Client;

function roleJob(index: number) {
  const id = String(index);
  return { id, type: 'UPDATE_MEMBER_ROLES', payload: { playerId: id }, status: 'PENDING', updatedAt: new Date(0) };
}
let jobs: ReturnType<typeof roleJob>[];
let revision: number;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  jobs = [];
  revision = 0;
  player.findUnique.mockImplementation(async ({ where }) => ({
    discordId: where.id, isOfficer: true, alliance: { guildId: 'guild', officerRole: 'officer' },
  }));
  botJob.findMany.mockImplementation(async ({ where, take }) =>
    jobs.filter(job => job.status === where.status && !where.id.notIn.includes(job.id))
      .slice(0, take).map(({ id }) => ({ id })));
  function write({ where, data }: { where: Partial<ReturnType<typeof roleJob>>, data: object }) {
    const job = jobs.find(row => row.id === where.id && row.status === where.status &&
      (!where.updatedAt || row.updatedAt === where.updatedAt));
    if (!job) return [];
    Object.assign(job, data, { updatedAt: new Date(++revision) });
    return [{ ...job }];
  }
  botJob.updateManyAndReturn.mockImplementation(async args => write(args));
  botJob.updateMany.mockImplementation(async args => ({ count: write(args).length }));
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it('drains ten role jobs in order and leaves the rest for the next poll', async () => {
  jobs = Array.from({ length: 11 }, (_, i) => roleJob(i));
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(5000);
  expect(botJob.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 10,
  }));
  expect(botJob.updateManyAndReturn).toHaveBeenCalledTimes(10);
  expect(botJob.updateMany).toHaveBeenCalledTimes(10);
  expect(player.findUnique.mock.calls.map(([args]) => args.where.id)).toEqual(jobs.slice(0, 10).map(j => j.id));
  expect(add).toHaveBeenCalledTimes(10);
  expect(jobs[10].status).toBe('PENDING');
  await vi.advanceTimersByTimeAsync(5000);
  expect(add).toHaveBeenCalledTimes(11);
  expect(jobs.every(job => job.status === 'COMPLETED')).toBe(true);
});

it('claims each row once when two workers read the same candidates', async () => {
  const release = deferNotification();
  const candidates = jobs.map(({ id }) => ({ id }));
  botJob.findMany.mockResolvedValue(candidates);
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(5000);
  expect(notify).toHaveBeenCalledOnce();
  expect(jobs.map(job => job.status)).toEqual(['PROCESSING', 'COMPLETED']);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(botJob.updateManyAndReturn).toHaveBeenCalledTimes(4);
  expect(add).toHaveBeenCalledOnce();
  expect(botJob.updateMany).toHaveBeenCalledTimes(2);
  expect(jobs.map(job => job.status)).toEqual(['COMPLETED', 'COMPLETED']);
});

it('polls at most once per five seconds while empty or disconnected, then recovers', async () => {
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(14999);
  expect(botJob.findMany).toHaveBeenCalledTimes(2);
  jobs = [roleJob(0)];
  botJob.findMany.mockRejectedValueOnce(new Error('offline'));
  botJob.updateManyAndReturn.mockRejectedValueOnce(new Error('offline'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(botJob.findMany).toHaveBeenCalledTimes(4);
  expect(add).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(add).toHaveBeenCalledOnce();
});

it('stops the batch if status writes fail and never replays the claimed job', async () => {
  jobs = [roleJob(0), roleJob(1)];
  botJob.updateMany.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(9999);
  expect(jobs.map(job => job.status)).toEqual(['PROCESSING', 'PENDING']);
  await vi.advanceTimersByTimeAsync(1);
  expect(jobs.map(job => job.status)).toEqual(['PROCESSING', 'COMPLETED']);
  expect(add).toHaveBeenCalledTimes(2);
});

it('keeps polling past a hung read and discards its late candidate list', async () => {
  jobs = [roleJob(0)];
  let release!: () => void;
  botJob.findMany.mockReturnValueOnce(new Promise(resolve => {
    release = () => resolve([{ id: '0' }]);
  }));
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(10000);
  expect(add).toHaveBeenCalledOnce();
  release();
  await vi.advanceTimersByTimeAsync(5000);
  expect(botJob.findMany).toHaveBeenCalledTimes(3);
  expect(botJob.updateManyAndReturn).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
});

it('works around a stalled claim and honors it exactly once when it returns', async () => {
  jobs = [roleJob(0), roleJob(1)];
  let release!: () => void;
  const claim = botJob.updateManyAndReturn.getMockImplementation()!;
  botJob.updateManyAndReturn.mockImplementationOnce(async args => {
    await new Promise<void>(resolve => { release = resolve; });
    return claim(args);
  });
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(10000);
  expect(jobs.map(job => job.status)).toEqual(['PENDING', 'COMPLETED']);
  release();
  await vi.advanceTimersByTimeAsync(5000);
  expect(botJob.updateManyAndReturn).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenCalledTimes(2);
  expect(jobs.map(job => job.status)).toEqual(['COMPLETED', 'COMPLETED']);
});

it('records handler failures and continues with the next job without retrying', async () => {
  jobs = [roleJob(0), roleJob(1)];
  add.mockRejectedValueOnce(new Error('missing permissions'));
  startJobProcessor(client);
  await vi.advanceTimersByTimeAsync(10000);
  expect(jobs[0]).toMatchObject({ status: 'FAILED', error: 'missing permissions' });
  expect(jobs[1].status).toBe('COMPLETED');
  expect(add).toHaveBeenCalledTimes(2);
});

function deferNotification() {
  let release!: () => void;
  notify.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }));
  jobs = [{ ...roleJob(0), type: 'NOTIFY_WAR_VIDEO' }, roleJob(1)];
  startJobProcessor(client);
  return release;
}

it('waits for the handler and claims the latest payload when an upsert changes the next job', async () => {
  const release = deferNotification();
  await vi.advanceTimersByTimeAsync(6000);
  expect(jobs.map(job => job.status)).toEqual(['PROCESSING', 'PENDING']);
  jobs[1].payload = { playerId: 'replacement' };
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(player.findUnique).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    where: { id: 'replacement' },
  }));
  expect(botJob.findMany).toHaveBeenCalledOnce();
  jobs.push(roleJob(2));
  await vi.advanceTimersByTimeAsync(4000);
  expect(jobs[2].status).toBe('COMPLETED');
});

it('keeps processing unrelated work when a handler hangs and retires the old batch on return', async () => {
  const release = deferNotification();
  await vi.advanceTimersByTimeAsync(9999);
  expect(add).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(add).toHaveBeenCalledOnce();
  jobs.push(roleJob(2));
  await vi.advanceTimersByTimeAsync(5000);
  expect(add).toHaveBeenCalledTimes(2);
  release();
  await vi.advanceTimersByTimeAsync(5000);
  expect(botJob.findMany).toHaveBeenCalledTimes(4);
  expect(botJob.updateManyAndReturn).toHaveBeenCalledTimes(3);
  expect(jobs.every(job => job.status === 'COMPLETED')).toBe(true);
  expect(vi.getTimerCount()).toBe(1);
});

it('does not overlap a locally requeued job or overwrite a newer claim by another worker', async () => {
  const release = deferNotification();
  await vi.advanceTimersByTimeAsync(5000);
  jobs[0].status = 'PENDING';
  await vi.advanceTimersByTimeAsync(5000);
  expect(notify).toHaveBeenCalledOnce();
  expect(jobs[0].status).toBe('PENDING');
  expect(jobs[1].status).toBe('COMPLETED');
  jobs[0].status = 'PROCESSING';
  jobs[0].updatedAt = new Date(++revision);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(jobs[0].status).toBe('PROCESSING');
});

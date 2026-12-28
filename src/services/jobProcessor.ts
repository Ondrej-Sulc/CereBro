import { Client } from 'discord.js';
import { prisma } from './prismaService';
import logger from './loggerService';
import { handleWarVideoNotification } from './jobHandlers/warVideoNotification';
import { handleDeathVideoNotification } from './jobHandlers/deathVideoNotification';
import { handleDistributeWarPlan } from './jobHandlers/distributeWarPlan';
import { handleDistributeDefensePlan } from './jobHandlers/distributeDefensePlan';
import { handleUpdateMemberRoles } from './jobHandlers/updateMemberRoles';
import { handleLeaveGuild, LeaveGuildPayload } from './jobHandlers/leaveGuild';
import { handleAssignSupporterRole } from './jobHandlers/assignSupporterRole';
import { handleSyncAllianceRoles } from './jobHandlers/syncAllianceRoles';
import { type BotJob, BotJobType } from '@prisma/client';

const POLL_MS = 5000;
const BATCH_SIZE = 10;
const JOB_SPACING_MS = POLL_MS / BATCH_SIZE;
// These jobs can fan out across a whole alliance. Keep the original spacing after them.
const ALLIANCE_WIDE_JOBS = new Set<BotJobType>([
  BotJobType.DISTRIBUTE_WAR_PLAN,
  BotJobType.DISTRIBUTE_DEFENSE_PLAN,
  BotJobType.SYNC_ALLIANCE_ROLES,
]);

export function startJobProcessor(client: Client) {
  logger.info('⚙️ Job Processor started.');

  const inFlight = new Set<string>();
  let pollNumber = 0;
  let latestRead = 0;
  let nextClaimAt = 0;

  // Keep the original cadence even if a database call or handler stalls.
  setInterval(async () => {
    const poll = ++pollNumber;
    try {
      if (!prisma.botJob) {
        logger.warn('⚠️ prisma.botJob is undefined. Waiting for client update...');
        return;
      }

      const candidates = await prisma.botJob.findMany({
        where: { status: 'PENDING', id: { notIn: [...inFlight] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
        take: BATCH_SIZE,
      });

      // Only the newest successful read may start more claims. A slow read
      // still makes progress if all subsequent reads are also slow.
      latestRead = Math.max(latestRead, poll);
      for (const { id } of candidates) {
        // Spread Discord work across the interval, including across poll boundaries.
        // Wait before claiming so a job never sits in PROCESSING just for pacing.
        while (poll === latestRead && performance.now() < nextClaimAt) {
          const delay = Math.ceil(nextClaimAt - performance.now());
          await new Promise(resolve => setTimeout(resolve, delay));
        }
        if (poll !== latestRead) return;
        if (inFlight.has(id)) continue;
        inFlight.add(id);
        try {
          // Use the current payload and honor a winning claim even if a new
          // poll started while the database was processing this update.
          const [job] = await prisma.botJob.updateManyAndReturn({
            where: { id, status: 'PENDING' },
            data: { status: 'PROCESSING' },
          });
          if (job) {
            const spacing = ALLIANCE_WIDE_JOBS.has(job.type) ? POLL_MS : JOB_SPACING_MS;
            nextClaimAt = Math.max(nextClaimAt, performance.now() + spacing);
            await processJob(client, job);
          }
        } finally {
          inFlight.delete(id);
        }
      }
    } catch (error) {
      logger.error({ error: String(error) }, 'Error in Job Processor loop');
    }
  }, POLL_MS);
}

async function processJob(client: Client, job: BotJob) {
  logger.info(`Processing job ${job.id} (${job.type})`);
  // An upsert can requeue the same id while its handler is still running.
  const claim = { id: job.id, status: 'PROCESSING', updatedAt: job.updatedAt } as const;
  try {
    switch (job.type) {
      case BotJobType.NOTIFY_WAR_VIDEO:
        await handleWarVideoNotification(client, job.payload);
        break;
      case BotJobType.NOTIFY_DEATH_VIDEO:
        await handleDeathVideoNotification(client, job.payload);
        break;
      case BotJobType.DISTRIBUTE_WAR_PLAN:
        await handleDistributeWarPlan(client, job.payload);
        break;
      case BotJobType.DISTRIBUTE_DEFENSE_PLAN:
        await handleDistributeDefensePlan(client, job.payload);
        break;
      case BotJobType.UPDATE_MEMBER_ROLES:
        await handleUpdateMemberRoles(client, job.payload);
        break;
      case BotJobType.LEAVE_GUILD:
        await handleLeaveGuild(client, job.payload as LeaveGuildPayload);
        break;
      case BotJobType.ASSIGN_SUPPORTER_ROLE:
        await handleAssignSupporterRole(client, job.payload);
        break;
      case BotJobType.SYNC_ALLIANCE_ROLES:
        await handleSyncAllianceRoles(client, job.payload);
        break;
      default:
        logger.warn(`Unknown job type: ${job.type}`);
    }

    await prisma.botJob.updateMany({
      where: claim,
      data: { status: 'COMPLETED' }
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error({ error: errorMessage, jobId: job.id }, 'Job processing failed');
    await prisma.botJob.updateMany({
      where: claim,
      data: {
        status: 'FAILED',
        error: errorMessage
      }
    });
  }
}

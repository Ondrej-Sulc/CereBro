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

export function startJobProcessor(client: Client) {
  logger.info('⚙️ Job Processor started.');

  const inFlight = new Set<string>();

  async function poll() {
    const started = Date.now();
    let delay = POLL_MS;
    let handedOff = false;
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

      for (const { id } of candidates) {
        // Another worker may have claimed this row, or an upsert replaced its payload.
        const [job] = await prisma.botJob.updateManyAndReturn({
          where: { id, status: 'PENDING' },
          data: { status: 'PROCESSING' },
        });
        if (!job) continue;

        // Keep the old polling cadence for a slow handler. Only its successor
        // may drain more work, even if this handler eventually returns.
        inFlight.add(id);
        const next = setTimeout(() => {
          handedOff = true;
          void poll();
        }, POLL_MS);
        try {
          await processJob(client, job);
        } finally {
          clearTimeout(next);
          inFlight.delete(id);
        }
        if (handedOff) return;
      }
      // Count work toward the interval so arrivals during a batch don't wait
      // another full interval. Empty reads and database errors always back off.
      if (candidates.length) delay = Math.max(0, POLL_MS - (Date.now() - started));
    } catch (error) {
      logger.error({ error: String(error) }, 'Error in Job Processor loop');
    } finally {
      if (!handedOff) setTimeout(poll, delay);
    }
  }

  setTimeout(poll, POLL_MS);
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

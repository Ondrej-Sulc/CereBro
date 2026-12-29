import { Schedule, ScheduleFrequency } from "@prisma/client";
import { prisma } from "./prismaService";

export { Schedule, ScheduleFrequency };

export type ScheduleOwner = { guildId: string; creatorId: string };
export type NewSchedulePayload = ScheduleOwner & Pick<Schedule,
  "name" | "frequency" | "time" | "command" | "message" | "target_channel_id" |
  "target_user_id" | "day" | "interval" | "unit"
>;

export function getSchedulerJobs(): Promise<Schedule[]> {
  return prisma.schedule.findMany({ where: { is_active: true } });
}

export function getOwnedSchedules({ guildId, creatorId }: ScheduleOwner) {
  return prisma.schedule.findMany({
    where: { guildId, creatorId, is_active: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

export function addSchedule(data: NewSchedulePayload) {
  return prisma.schedule.create({ data });
}

export async function deactivateSchedule(id: string, { guildId, creatorId }: ScheduleOwner) {
  const { count } = await prisma.schedule.updateMany({
    where: { id, guildId, creatorId, is_active: true },
    data: { is_active: false },
  });
  return count === 1;
}

export function getActiveSchedule(id: string, { guildId, creatorId }: ScheduleOwner) {
  return prisma.schedule.findFirst({
    where: { id, guildId, creatorId, is_active: true },
    select: { last_run: true },
  });
}

export function recordScheduleRun(id: string, { guildId, creatorId }: ScheduleOwner, last_run: Date) {
  return prisma.schedule.updateMany({
    where: { id, guildId, creatorId, is_active: true },
    data: { last_run },
  });
}

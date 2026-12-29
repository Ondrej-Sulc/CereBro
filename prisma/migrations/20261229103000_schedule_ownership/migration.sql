-- Older schedules have no verifiable creator. Never infer ownership from a recipient.
ALTER TABLE "Schedule" ADD COLUMN "guildId" TEXT, ADD COLUMN "creatorId" TEXT;
CREATE INDEX "Schedule_guildId_creatorId_is_active_idx" ON "Schedule"("guildId", "creatorId", "is_active");

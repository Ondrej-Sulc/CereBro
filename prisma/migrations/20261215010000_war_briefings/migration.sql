-- No backfill. Drafts are never treated as distributed plans.
CREATE TABLE "WarBriefing" (
    "warId" TEXT NOT NULL REFERENCES "War"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "battlegroup" INTEGER NOT NULL,
    "playerId" TEXT NOT NULL REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "snapshot" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "capturedAt" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("warId", "battlegroup", "playerId")
);
CREATE INDEX "WarBriefing_playerId_idx" ON "WarBriefing"("playerId");

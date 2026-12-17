-- Additive only. Existing plans are linked by the reviewed importer, never guessed here.
CREATE TABLE "ExplorerQuestRun" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sourceRef" JSONB NOT NULL,
    "sourceVersion" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" JSONB NOT NULL,
    "shareToken" TEXT,
    "importedFromId" TEXT,
    "sourceDigest" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExplorerQuestRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExplorerQuestRun_revision_check" CHECK ("revision" > 0),
    CONSTRAINT "ExplorerQuestRun_import_check" CHECK (("importedFromId" IS NULL) = ("sourceDigest" IS NULL)),
    CONSTRAINT "ExplorerQuestRun_playerId_fkey" FOREIGN KEY ("playerId")
        REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    -- Archiving a guide is reversible. Never erase linked runs by deleting their source graph.
    CONSTRAINT "ExplorerQuestRun_importedFromId_fkey" FOREIGN KEY ("importedFromId")
        REFERENCES "PlayerQuestPlan"("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExplorerQuestRun_shareToken_key" ON "ExplorerQuestRun"("shareToken");
CREATE UNIQUE INDEX "ExplorerQuestRun_importedFromId_key" ON "ExplorerQuestRun"("importedFromId");
CREATE INDEX "ExplorerQuestRun_playerId_sourceKey_updatedAt_idx" ON "ExplorerQuestRun"("playerId", "sourceKey", "updatedAt");
CREATE INDEX "ExplorerQuestRun_playerId_updatedAt_idx" ON "ExplorerQuestRun"("playerId", "updatedAt");

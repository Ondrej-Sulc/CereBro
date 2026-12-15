ALTER TABLE "WarFight"
    ADD COLUMN "attemptOfId" TEXT,
    ADD COLUMN "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "contribution" INTEGER,
    ADD COLUMN "attemptRevision" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "WarFight_attemptOfId_fkey" FOREIGN KEY ("attemptOfId")
        REFERENCES "WarFight"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "WarFight_attempt_bounds" CHECK (
        "attemptNumber" BETWEEN 1 AND "attemptCount"
        AND ("attemptOfId" IS NULL) = ("attemptNumber" = 1)
        AND ("contribution" IS NULL OR ("attemptCount" > 1 AND "contribution" BETWEEN 0 AND 100))
    );

CREATE UNIQUE INDEX "WarFight_attemptOfId_attemptNumber_key" ON "WarFight"("attemptOfId", "attemptNumber");

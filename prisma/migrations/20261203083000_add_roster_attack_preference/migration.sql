CREATE TABLE "PlayerAttackPreference" (
    "playerId" TEXT NOT NULL,
    "championId" INTEGER NOT NULL,
    CONSTRAINT "PlayerAttackPreference_pkey" PRIMARY KEY ("playerId", "championId"),
    CONSTRAINT "PlayerAttackPreference_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlayerAttackPreference_championId_fkey" FOREIGN KEY ("championId") REFERENCES "Champion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PlayerAttackPreference_championId_idx" ON "PlayerAttackPreference"("championId");

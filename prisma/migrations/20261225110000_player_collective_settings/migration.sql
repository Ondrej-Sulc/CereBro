CREATE TABLE "PlayerCollectiveSettings" (
    "playerId" TEXT PRIMARY KEY REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "cosmic" INTEGER CHECK ("cosmic" BETWEEN 0 AND 25),
    "tech" INTEGER CHECK ("tech" BETWEEN 0 AND 25),
    "mutant" INTEGER CHECK ("mutant" BETWEEN 0 AND 25),
    "skill" INTEGER CHECK ("skill" BETWEEN 0 AND 25),
    "science" INTEGER CHECK ("science" BETWEEN 0 AND 25),
    "mystic" INTEGER CHECK ("mystic" BETWEEN 0 AND 25)
);

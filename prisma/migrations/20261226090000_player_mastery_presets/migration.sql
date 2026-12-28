CREATE TABLE "PlayerMasteryPreset" (
    "id" TEXT PRIMARY KEY,
    "playerId" TEXT NOT NULL REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" VARCHAR(48) NOT NULL CHECK (length(trim("name")) > 0),
    "catalogVersion" TEXT NOT NULL,
    "ranks" JSONB NOT NULL CHECK (jsonb_typeof("ranks") = 'object'),
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "PlayerMasteryPreset_playerId_updatedAt_idx" ON "PlayerMasteryPreset"("playerId", "updatedAt");

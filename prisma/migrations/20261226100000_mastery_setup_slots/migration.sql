BEGIN;

ALTER TABLE "PlayerMasteryPreset"
    ADD COLUMN "slot" INTEGER,
    ADD COLUMN "isDefense" BOOLEAN NOT NULL DEFAULT false;

-- Leave the original data intact if any profiles require manual reconciliation.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "PlayerMasteryPreset" GROUP BY "playerId" HAVING COUNT(*) > 3
    ) THEN
        RAISE EXCEPTION 'At least one profile has more than three mastery presets. Reconcile those profiles before retrying.';
    END IF;
END $$;

WITH numbered AS (
    SELECT "id", ROW_NUMBER() OVER (PARTITION BY "playerId" ORDER BY "updatedAt" DESC, "id") AS slot
    FROM "PlayerMasteryPreset"
)
UPDATE "PlayerMasteryPreset" AS preset
SET "slot" = numbered.slot
FROM numbered
WHERE preset."id" = numbered."id";

ALTER TABLE "PlayerMasteryPreset"
    ALTER COLUMN "slot" SET NOT NULL,
    ADD CONSTRAINT "PlayerMasteryPreset_slot_check" CHECK ("slot" BETWEEN 1 AND 3);

DROP INDEX "PlayerMasteryPreset_playerId_updatedAt_idx";
CREATE UNIQUE INDEX "PlayerMasteryPreset_playerId_slot_key" ON "PlayerMasteryPreset"("playerId", "slot");
CREATE UNIQUE INDEX "PlayerMasteryPreset_one_defense" ON "PlayerMasteryPreset"("playerId") WHERE "isDefense";

COMMIT;

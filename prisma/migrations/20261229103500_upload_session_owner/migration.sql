-- Keep the player at issuance immutable even if a fight is later reassigned.
ALTER TABLE "UploadSession" ADD COLUMN "playerId" TEXT;

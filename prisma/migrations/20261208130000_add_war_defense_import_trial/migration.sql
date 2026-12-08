CREATE TABLE "WarDefenseImportTrial" (
    "allianceId" TEXT NOT NULL,
    "warId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarDefenseImportTrial_pkey" PRIMARY KEY ("allianceId")
);

ALTER TABLE "WarDefenseImportTrial"
    ADD CONSTRAINT "WarDefenseImportTrial_allianceId_fkey"
    FOREIGN KEY ("allianceId") REFERENCES "Alliance"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

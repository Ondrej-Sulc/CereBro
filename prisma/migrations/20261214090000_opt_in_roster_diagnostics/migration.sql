-- Durable cleanup records only. The private WebP lives in Railway object storage.
CREATE TYPE "RosterDiagnosticState" AS ENUM ('PENDING', 'READY', 'WITHDRAWN', 'DELETED');
CREATE TABLE "RosterDiagnostic" (
    "id" TEXT PRIMARY KEY,
    "ownerId" TEXT REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "uploadId" TEXT REFERENCES "RosterUploadEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "imageIndex" INTEGER NOT NULL CHECK ("imageIndex" >= 0),
    "reason" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "sharedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP + INTERVAL '168 hours',
    "state" "RosterDiagnosticState" NOT NULL DEFAULT 'PENDING'
);
CREATE UNIQUE INDEX "RosterDiagnostic_uploadId_imageIndex_key" ON "RosterDiagnostic"("uploadId", "imageIndex");
CREATE INDEX "RosterDiagnostic_ownerId_expiresAt_idx" ON "RosterDiagnostic"("ownerId", "expiresAt");
CREATE INDEX "RosterDiagnostic_expiresAt_idx" ON "RosterDiagnostic"("expiresAt");

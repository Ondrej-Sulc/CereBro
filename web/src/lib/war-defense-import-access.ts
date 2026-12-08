import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAllianceScreenshotUnlockStatus, type AllianceScreenshotUnlockStatus } from "@/lib/support-status";
import type { WarDefenseImportMode } from "@/lib/war-defense-import";

export type WarDefenseImportAccess = { mode: WarDefenseImportMode } | {
  mode: "locked";
  support: AllianceScreenshotUnlockStatus;
};

export async function getWarDefenseImportAccess(
  allianceId: string,
  warId: string,
  db: Pick<Prisma.TransactionClient, "supportDonation" | "warDefenseImportTrial"> = prisma,
): Promise<WarDefenseImportAccess> {
  const support = await getAllianceScreenshotUnlockStatus(allianceId, { db });
  if (support.unlocked) return { mode: "paid" };

  const trial = await db.warDefenseImportTrial.findUnique({ where: { allianceId }, select: { warId: true } });
  if (!trial) return { mode: "trial_available" };
  if (trial.warId === warId) return { mode: "trial_active" };
  return { mode: "locked", support };
}

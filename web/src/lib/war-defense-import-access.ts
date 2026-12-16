import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAllianceScreenshotUnlockStatus, type AllianceScreenshotUnlockStatus } from "@/lib/support-status";
import type { TrialFunding } from "@/lib/war-defense-import";

export type WarDefenseImportAccess = { mode: "paid" | "trial_available" } | {
  mode: "trial_active";
  trialFunding?: TrialFunding;
} | {
  mode: "locked";
  support: AllianceScreenshotUnlockStatus;
};

export async function getWarDefenseImportAccess(
  allianceId: string,
  warId: string,
  db: Pick<Prisma.TransactionClient, "supportDonation" | "warDefenseImportTrial"> = prisma,
  officerAllianceId?: string | null,
): Promise<WarDefenseImportAccess> {
  const support = await getAllianceScreenshotUnlockStatus(allianceId, { db });
  if (support.unlocked) return { mode: "paid" };

  const trial = await db.warDefenseImportTrial.findUnique({ where: { allianceId }, select: { warId: true } });
  if (!trial) return { mode: "trial_available" };
  if (trial.warId === warId) {
    const { currentMonthMinor, thresholdMinor } = support;
    return officerAllianceId === allianceId
      ? { mode: "trial_active", trialFunding: { currentMonthMinor, thresholdMinor } }
      : { mode: "trial_active" };
  }
  return { mode: "locked", support };
}

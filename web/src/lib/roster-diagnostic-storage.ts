import { prisma } from "@/lib/prisma";
import { randomUUID } from "node:crypto";
import { deleteDiagnosticObject, downloadDiagnostic, uploadDiagnostic } from "./roster-diagnostic-bucket";
import { diagnosticConsent } from "./roster-diagnostics";

const active = () => ({
  state: "READY" as const, expiresAt: { gt: new Date() },
  ownerId: { not: null }, uploadId: { not: null },
});

export function listDiagnostics(ownerId: string | null) {
  return prisma.rosterDiagnostic.findMany({
    where: { ...active(), ...(ownerId === null ? {} : { ownerId }) },
    select: { id: true, reason: true, imageIndex: true, sharedAt: true, expiresAt: true },
    orderBy: { sharedAt: "desc" },
  });
}

export async function saveDiagnostic(
  details: { ownerId: string; uploadId: string; imageIndex: number; reason: string }, image: Buffer,
) {
  // Reserve before PUT. Duplicate submissions cannot overwrite a shared or withdrawn copy.
  const id = randomUUID();
  const sharedAt = new Date();
  const created = await prisma.rosterDiagnostic.createMany({
    data: [{ ...details, id, consentVersion: diagnosticConsent, sharedAt,
      expiresAt: new Date(sharedAt.getTime() + 7 * 86400000) }],
    skipDuplicates: true,
  });
  if (!created.count) return false;
  try {
    await uploadDiagnostic(id, image);
    const saved = await prisma.rosterDiagnostic.updateMany({
      where: { id, state: "PENDING", ownerId: details.ownerId, uploadId: details.uploadId },
      data: { state: "READY" },
    });
    if (!saved.count) throw new Error("Diagnostic no longer available");
    return true;
  } catch (error) {
    // A timeout may have happened after the PUT succeeded. Keep the reservation
    // for the sweeper if either store is unavailable. Never remove a committed copy.
    const pending = await prisma.rosterDiagnostic.findFirst({ where: { id, state: "PENDING" }, select: { id: true } });
    if (pending) await discardPending(id);
    throw error;
  }
}

export async function readDiagnostic(id: string) {
  const available = () => prisma.rosterDiagnostic.findFirst({ where: { id, ...active() }, select: { id: true } });
  if (!await available()) return;
  const bytes = await downloadDiagnostic(id);
  // Consent can be withdrawn or expire while the object is in transit.
  if (bytes && await available()) return bytes;
}

// Check the whole batch just before responding. A copy may expire or be
// withdrawn during OCR, or while another image is still processing.
export async function activeDiagnosticIds(ids: string[]) {
  const rows = await prisma.rosterDiagnostic.findMany({
    where: { ...active(), id: { in: ids } }, select: { id: true },
  });
  return new Set(rows.map(row => row.id));
}

async function discardPending(id: string) {
  await deleteDiagnosticObject(id);
  await prisma.rosterDiagnostic.deleteMany({ where: { id, state: "PENDING" } });
}

async function finishWithdrawal(id: string) {
  await deleteDiagnosticObject(id);
  await prisma.rosterDiagnostic.updateMany({ where: { id, state: "WITHDRAWN" }, data: { state: "DELETED" } });
}

export async function withdrawDiagnostic(id: string, ownerId: string) {
  // Revoke access first. Keep the unique reservation until expiry to prevent replay.
  const revoked = await prisma.rosterDiagnostic.updateMany({
    where: { id, ownerId, state: "READY" }, data: { state: "WITHDRAWN" },
  });
  if (!revoked.count) return 404;
  try {
    await finishWithdrawal(id);
    return 204;
  } catch {
    return 202;
  }
}

export async function purgeExpiredDiagnostics() {
  const now = new Date();
  const obsolete = { OR: [{ expiresAt: { lte: now } }, { ownerId: null }, { uploadId: null }] };
  await prisma.rosterDiagnostic.updateMany({
    where: { state: "READY", ...obsolete }, data: { state: "WITHDRAWN" },
  });
  const work = await prisma.rosterDiagnostic.findMany({
    where: { OR: [
      { state: "WITHDRAWN" },
      { state: "PENDING", sharedAt: { lt: new Date(now.getTime() - 5 * 60_000) } },
    ] },
    select: { id: true, state: true }, orderBy: { sharedAt: "asc" }, take: 100,
  });
  let failed = false;
  for (let i = 0; i < work.length; i += 5) {
    const results = await Promise.allSettled(work.slice(i, i + 5).map(({ id, state }) =>
      state === "PENDING" ? discardPending(id) : finishWithdrawal(id)));
    if (results.some(result => result.status === "rejected")) failed = true;
  }
  await prisma.rosterDiagnostic.deleteMany({ where: { state: "DELETED", ...obsolete } });
  if (failed) throw new Error("Diagnostic cleanup incomplete");
}

let cleanup: NodeJS.Timeout | undefined;
export function startDiagnosticCleanup() {
  if (cleanup) return;
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try { await purgeExpiredDiagnostics(); }
    catch { console.error("Roster diagnostic cleanup failed. Retrying in one minute."); }
    finally { running = false; }
  };
  // Web service owns this data. No dependency on the Discord bot or traffic.
  void sweep();
  cleanup = setInterval(sweep, 60_000);
  cleanup.unref();
}

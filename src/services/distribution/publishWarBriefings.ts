import { buildBriefings, fingerprint, type BriefingSource } from "../../domain/war-briefing";
import { prisma } from "../prismaService";

// Called only after Discord accepts the overview or targeted personal message.
// Use the distributor's in-memory plan, never a later re-read of editable fights.
export async function publishWarBriefings(
  war: BriefingSource & { id: string; allianceId: string },
  battlegroup: number,
  capturedAt: Date,
  targetPlayerId?: string,
) {
  const plans = buildBriefings(war, battlegroup);
  const rows = [...plans].filter(([id]) => !targetPlayerId || id === targetPlayerId)
    .map(([playerId, snapshot]) => ({
      warId: war.id, battlegroup, playerId, capturedAt, snapshot, fingerprint: fingerprint(snapshot),
    }));
  await prisma.$transaction(async tx => {
    // Serialize a BG send racing a personal resend, and never publish a closed war.
    const active = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "War"
      WHERE id = ${war.id} AND "allianceId" = ${war.allianceId} AND status = 'PLANNING'
      FOR UPDATE`;
    if (!active.length) return;
    // A group redistribution also revokes players removed since the previous send.
    await tx.warBriefing.deleteMany({
      where: { warId: war.id, battlegroup, playerId: targetPlayerId, capturedAt: { lte: capturedAt } },
    });
    if (rows.length) await tx.warBriefing.createMany({ data: rows, skipDuplicates: true });
  });
}

import type { BriefingSource } from "../../domain/war-briefing";
import { briefingRows, lockActiveWar, replaceBriefings } from "../warBriefings";
import { prisma } from "../prismaService";

// Called only after Discord accepts the overview or targeted personal message.
// Use the distributor's in-memory plan, never a later re-read of editable fights.
export async function publishWarBriefings(
  war: BriefingSource & { id: string; allianceId: string },
  battlegroup: number,
  capturedAt: Date,
  targetPlayerId?: string,
) {
  const rows = briefingRows(war, [battlegroup], targetPlayerId);
  await prisma.$transaction(async tx => {
    if (!await lockActiveWar(tx, war.id, war.allianceId)) return;
    await replaceBriefings(tx, { warId: war.id, battlegroup, playerId: targetPlayerId }, rows, capturedAt);
  });
}

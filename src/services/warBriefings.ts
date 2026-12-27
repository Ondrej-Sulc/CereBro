import type { Prisma } from "@prisma/client";
import { buildBriefings, fingerprint, type BriefingSource } from "../domain/war-briefing";

export function briefingSourceSelect(battlegroup?: number) {
  return {
    id: true, allianceId: true, season: true, warNumber: true, warTier: true, mapType: true, enemyAlliance: true,
    extraChampions: { where: { battlegroup }, select: { playerId: true, battlegroup: true, championId: true } },
    fights: {
      where: { battlegroup, attemptOfId: null },
      select: {
        id: true, battlegroup: true, nodeId: true, node: { select: { nodeNumber: true } },
        playerId: true, player: { select: { ingameName: true } },
        attackerId: true, defenderId: true, notes: true, masteryRequirements: true,
        prefightChampions: { select: { playerId: true, championId: true, player: { select: { ingameName: true } } } },
      },
    },
  } as const;
}

export function briefingRows(war: BriefingSource & { id: string }, groups: number[], playerId?: string) {
  return groups.flatMap(battlegroup => [...buildBriefings(war, battlegroup)]
    .filter(([id]) => !playerId || id === playerId)
    .map(([id, snapshot]) => ({
      warId: war.id, battlegroup, playerId: id, snapshot, fingerprint: fingerprint(snapshot),
    })));
}

// Serialize manual releases and Discord deliveries on the same war.
export async function lockActiveWar(tx: Prisma.TransactionClient, warId: string, allianceId: string) {
  const active = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "War"
    WHERE id = ${warId} AND "allianceId" = ${allianceId} AND status = 'PLANNING'
    FOR UPDATE`;
  return active.length > 0;
}

export async function replaceBriefings(
  tx: Prisma.TransactionClient,
  scope: { warId: string; battlegroup: number | { in: number[] }; playerId?: string },
  rows: ReturnType<typeof briefingRows>,
  capturedAt: Date,
) {
  // A group redistribution also revokes players removed since the previous send.
  await tx.warBriefing.deleteMany({ where: { ...scope, capturedAt: { lte: capturedAt } } });
  if (rows.length) {
    await tx.warBriefing.createMany({ data: rows.map(row => ({ ...row, capturedAt })), skipDuplicates: true });
  }
}

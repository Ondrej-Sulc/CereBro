"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { briefingRows, briefingSourceSelect, lockActiveWar, replaceBriefings } from "@cerebro/core/services/warBriefings";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { withActionContext } from "@/lib/with-request-context";

const request = z.object({
  warId: z.string().min(1),
  battlegroup: z.union([z.literal("all"), z.number().int().min(1).max(3)]),
  playerId: z.string().min(1).optional(),
  confirmation: z.string().length(64).optional(),
}).strict().refine(input => !(input.playerId && input.battlegroup === "all"));

export type PublicationRequest = z.infer<typeof request>;
export type PublicationReview = {
  confirmation: string;
  players: number;
  fights: number;
  removed: number;
  missing: { bg: number; nodes: number[] }[];
};
type Result = { error: string } | { review: PublicationReview } | { published: true };

export const publishMyWar = withActionContext("publishMyWar", async (input: PublicationRequest): Promise<Result> => {
  const validated = request.safeParse(input);
  if (!validated.success) return { error: "Select a valid battlegroup or player." };
  const { warId, battlegroup, playerId, confirmation } = validated.data;
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer || (!viewer.allianceId && !viewer.isBotAdmin) || !canPlanAllianceWar(viewer, viewer.isBotAdmin)) {
    return { error: "Only alliance planners and officers can publish this plan." };
  }
  const groups = battlegroup === "all" ? [1, 2, 3] : [battlegroup];
  const scope = { warId, battlegroup: { in: groups }, playerId };
  const unavailable = { error: "This war is no longer available for publishing." };
  const result = await prisma.$transaction(async (tx): Promise<Result> => {
    const active = await tx.war.findFirst({
      where: { id: warId, status: "PLANNING", allianceId: viewer.isBotAdmin ? undefined : viewer.allianceId! },
      select: { allianceId: true },
    });
    if (!active || (confirmation && !await lockActiveWar(tx, warId, active.allianceId))) return unavailable;
    const capturedAt = new Date();
    const war = await tx.war.findUnique({
      where: { id: warId },
      select: briefingSourceSelect(battlegroup === "all" ? undefined : battlegroup),
    });
    if (!war || war.allianceId !== active.allianceId) return unavailable;
    const rows = briefingRows(war, groups, playerId);
    const previous = await tx.warBriefing.findMany({
      where: scope, select: { battlegroup: true, playerId: true, fingerprint: true, capturedAt: true },
    });
    const removed = previous.filter(old => !rows.some(row =>
      row.playerId === old.playerId && row.battlegroup === old.battlegroup)).length;
    if (!rows.length && !removed) return { error: "There are no saved assignments to publish for this selection." };
    const missing = groups.map(bg => ({
      bg, nodes: war.fights.filter(f => f.battlegroup === bg && (!playerId || f.playerId === playerId)
        && ((f.defenderId && (!f.playerId || !f.attackerId)) || (f.playerId && (!f.attackerId || !f.defenderId))))
        .map(f => f.node.nodeNumber).sort((a, b) => a - b),
    })).filter(group => group.nodes.length);

    // Rebuild the review on confirmation. Never accept assignment data from the browser.
    const token = createHash("sha256").update(JSON.stringify([
      warId, groups, playerId, missing,
      rows.map(row => [row.battlegroup, row.playerId, row.fingerprint]).sort(),
      previous.map(row => [row.battlegroup, row.playerId, row.fingerprint]).sort(),
    ])).digest("hex");
    if (confirmation !== token) return { review: {
      confirmation: token, players: new Set(rows.map(r => r.playerId)).size,
      fights: rows.reduce((count, row) => count + row.snapshot.fights.length, 0), removed, missing,
    } };
    if (previous.some(row => row.capturedAt > capturedAt)) return { error: "Another publication is in progress. Try again shortly." };
    await replaceBriefings(tx, scope, rows, capturedAt);
    return { published: true };
  });
  if ("published" in result) {
    revalidatePath("/");
    revalidatePath(`/planning/${warId}/my-war`);
  }
  return result;
});

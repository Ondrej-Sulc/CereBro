"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { validContributions } from "@cerebro/core/domain/war-attempts";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { withActionContext } from "@/lib/with-request-context";

const id = z.string().min(1).max(128);
const inputSchema = z.object({
  fightId: id,
  revision: z.number().int().nonnegative(),
  defenderId: z.number().int().positive(),
  previousDeaths: z.number().int(),
  attempts: z.array(z.object({
    id: id.optional(), playerId: id, attackerId: z.number().int().positive(),
    death: z.number().int().min(0).max(999),
    contribution: z.number().int().min(0).max(100).nullable(),
  })).min(1).max(30).refine(validContributions),
});
const conflict = "This fight changed. Reopen attempts to review the latest result.";
const forbidden = "You do not have permission to change these attempts.";

export const saveWarAttempts = withActionContext("saveWarAttempts", async (input: z.input<typeof inputSchema>) => {
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer || !canPlanAllianceWar(viewer, viewer.isBotAdmin)) return { error: forbidden };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "Select a player and attacker for every attempt. Percentages must total 100% or all be blank." };
  const { fightId, revision, attempts, defenderId, previousDeaths } = parsed.data;
  try {
    const result = await prisma.$transaction(async tx => {
      const root = await tx.warFight.findUnique({
        where: { id: fightId },
        include: {
          war: { select: { allianceId: true, season: true, warTier: true } },
          attempts: { orderBy: { attemptNumber: "asc" }, include: { _count: { select: { recordings: true } } } },
        },
      });
      if (!root || root.attemptOfId || (!viewer.isBotAdmin && (!viewer.allianceId || root.war.allianceId !== viewer.allianceId))) return { error: forbidden };
      const [first, ...others] = attempts;
      if (root.attemptRevision !== revision || root.death !== previousDeaths || root.defenderId !== defenderId ||
          first.id !== root.id || first.playerId !== root.playerId || first.attackerId !== root.attackerId) return { error: conflict };

      // Stable IDs keep existing videos on the right matchup. Only trailing attempts can be removed.
      for (const [i, row] of others.entries()) {
        if (row.id !== root.attempts[i]?.id) return { error: conflict };
      }
      for (const [i, old] of root.attempts.entries()) {
        if ((old.videoId || old._count.recordings) &&
            (others[i]?.playerId !== old.playerId || others[i]?.attackerId !== old.attackerId)) {
          return { error: "Remove linked videos before replacing or deleting this attempt." };
        }
      }
      const changed = others.filter((row, i) => row.playerId !== root.attempts[i]?.playerId || row.attackerId !== root.attempts[i]?.attackerId);
      if (changed.length) {
        const players = [...new Set(changed.map(row => row.playerId))];
        const attackers = [...new Set(changed.map(row => row.attackerId))];
        const people = await tx.player.count({ where: { id: { in: players }, allianceId: root.war.allianceId } });
        const champions = await tx.champion.count({ where: { id: { in: attackers }, isPlayable: true } });
        if (people !== players.length || champions !== attackers.length) return { error: "Choose an alliance member and a playable champion." };
      }
      const common = { attemptCount: attempts.length, attemptRevision: revision + 1 };
      await tx.warFight.update({
        where: { id: root.id, attemptRevision: revision },
        data: { ...common, death: first.death, contribution: first.contribution },
      });
      if (others.length < root.attempts.length) {
        await tx.warFight.deleteMany({ where: { attemptOfId: root.id, attemptNumber: { gt: attempts.length } } });
      }
      for (const [i, { id, ...row }] of others.entries()) {
        const data = { ...row, ...common, attemptNumber: i + 2 };
        if (id) await tx.warFight.update({ where: { id, attemptOfId: root.id }, data });
        else await tx.warFight.create({ data: {
          ...data, attemptOfId: root.id, warId: root.warId, battlegroup: root.battlegroup, nodeId: root.nodeId, defenderId,
        } });
      }
      return { war: root.war, players: new Set([...attempts, ...root.attempts].map(row => row.playerId)) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("error" in result) return { error: result.error };
    clearCache(`season-wars-${result.war.season}-${result.war.allianceId}`);
    clearCache(`global-difficulties-tier-${result.war.warTier}`);
    for (const playerId of result.players) {
      clearCache(`player-war-insights-all-alliances-${playerId}-`, true);
      clearCache(`player-war-insight-seasons-all-alliances-${playerId}`);
    }
    return { success: true };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2025", "P2002", "P2003"].includes(error.code)) return { error: conflict };
    throw error;
  }
});

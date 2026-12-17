import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Import takes the same parent lock before locking the player's plan and
// re-reading the rules. Even a tag-only edit can change the allowed team.
export async function lockQuestDefinition(tx: Prisma.TransactionClient, questPlanId: string) {
    if (typeof questPlanId !== "string" || !questPlanId) throw new Error("Quest plan not found.");
    const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "QuestPlan" WHERE id = ${questPlanId} FOR UPDATE
    `;
    if (!rows.length) throw new Error("Quest plan not found.");
}

export function withQuestDefinitionWrite<T>(
    questPlanId: string,
    edit: (tx: Prisma.TransactionClient) => Promise<T>,
) {
    return prisma.$transaction(async tx => {
        await lockQuestDefinition(tx, questPlanId);
        return edit(tx);
    }, { isolationLevel: "ReadCommitted" });
}

/** A cascade would erase the original route or assignments for an imported run. */
export function withQuestDefinitionDeletion(
    questPlanId: string,
    remove: (tx: Prisma.TransactionClient) => Promise<void>,
) {
    // ReadCommitted gives this query a fresh snapshot after waiting for a port.
    return withQuestDefinitionWrite(questPlanId, async tx => {
        const imported = await tx.playerQuestPlan.findFirst({
            where: { questPlanId, explorerRun: { isNot: null } },
            select: { id: true },
        });
        if (imported) {
            throw new Error("This quest has imported runs. Keep its original encounters, routes and objectives intact.");
        }
        await remove(tx);
    });
}

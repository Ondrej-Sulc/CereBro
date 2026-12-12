'use server';

import { audited, recordBatch } from "@/lib/admin-audit"
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import { WarMapType, type Prisma } from "@prisma/client";
import { requireBotAdmin } from "@/lib/auth-helpers";
import { withActionContext } from "@/lib/with-request-context";
import { curatedNodeModifierSelect, validateModifierIconEdit } from "@cerebro/core/domain/node-modifiers/native-icons";
import { clearCache } from "@/lib/cache";

export const searchModifiers = withActionContext('searchModifiers', async (query: string) => {
    const session = await auth();
    if (!session?.user?.id) return [];

    if (!query || query.length < 2) return [];

    return await prisma.nodeModifier.findMany({
        where: {
            OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } }
            ]
        },
        take: 20,
        select: curatedNodeModifierSelect
    });
});

/** Changes presentation only. No definition association or allocation is changed. */
export const updateModifierIcon = withActionContext('updateModifierIcon', async (input: unknown) => {
    await requireBotAdmin("MANAGE_WAR_CONFIG");
    const edit = validateModifierIconEdit(input);
    const result = await prisma.nodeModifier.updateMany({
        where: { id: edit.id, name: edit.expected.name, description: edit.expected.description, iconKey: edit.expected.iconKey },
        data: { iconKey: edit.iconKey }
    });
    if (result.count !== 1) throw new Error("This modifier changed. Refresh before choosing its icon.");
    clearCache('war-nodes-', true);
    revalidatePath('/admin/nodes');
    revalidatePath('/admin/quests', 'layout');
    revalidatePath('/planning', 'layout');
    return { id: edit.id, name: edit.expected.name, description: edit.expected.description, iconKey: edit.iconKey };
});

async function checkNodeMap(tx: Prisma.TransactionClient, id: number, map: WarMapType) {
    const node = await tx.warNode.findUniqueOrThrow({ where: { id }, select: { nodeNumber: true } });
    if (!getWarMapNodeNumbers(map).includes(node.nodeNumber)) throw new Error("Node is outside the selected map.");
}

export const addAllocation = withActionContext('addAllocation', async (
    warNodeId: number,
    nodeModifierId: string,
    minTier: number = 0,
    maxTier: number = 0,
    season: number = 0,
    mapType: WarMapType = WarMapType.STANDARD
) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    await audited(actor, "Node allocation", async tx => {
      await checkNodeMap(tx, warNodeId, mapType);
      const after = await tx.warNodeAllocation.create({
          data: {
              warNodeId,
              nodeModifierId,
              minTier,
              maxTier,
              season,
              mapType
          }
      })
      return { after }
    })

    revalidatePath("/admin/nodes");
});

export const updateAllocation = withActionContext('updateAllocation', async (
    allocationId: string,
    data: {
        nodeModifierId?: string;
        minTier?: number;
        maxTier?: number;
        season?: number;
        mapType?: WarMapType;
    }
) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    await audited(actor, "Node allocation", async tx => {
      const before = await tx.warNodeAllocation.findUniqueOrThrow({ where: { id: allocationId } })
      await checkNodeMap(tx, before.warNodeId, data.mapType ?? before.mapType);
      const { nodeModifierId, minTier, maxTier, season, mapType } = data;
      const after = await tx.warNodeAllocation.update({
          where: { id: allocationId },
          data: { nodeModifierId, minTier, maxTier, season, mapType }
      })
      return { before, after }
    })

    revalidatePath("/admin/nodes");
});

export const copyAllocations = withActionContext('copyAllocations', async (
    warNodeId: number,
    sourceMinTier: number | null,
    sourceMaxTier: number | null,
    targetMinTier: number | null,
    targetMaxTier: number | null,
    mapType: WarMapType
) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    const sourceAllocations = await prisma.warNodeAllocation.findMany({
        where: {
            warNodeId,
            warNode: { nodeNumber: { in: getWarMapNodeNumbers(mapType) } },
            minTier: sourceMinTier ?? 0,
            maxTier: sourceMaxTier ?? 0,
            mapType
        }
    });

    if (sourceAllocations.length === 0) {
        return { count: 0, totalFound: 0 };
    }

    // Create new allocations for target tiers
    const newAllocations = sourceAllocations.map(alloc => ({
        warNodeId,
        nodeModifierId: alloc.nodeModifierId,
        minTier: targetMinTier ?? 0,
        maxTier: targetMaxTier ?? 0,
        season: alloc.season || 0,
        mapType
    }));

    const result = await prisma.$transaction(async tx => {
        const created = await tx.warNodeAllocation.createManyAndReturn({
            data: newAllocations,
            skipDuplicates: true
        })
        await recordBatch(tx, actor, "Node allocation", created.map(after => ({ after })))
        return { count: created.length }
    })

    revalidatePath("/admin/nodes");
    return { count: result.count, totalFound: sourceAllocations.length };
});

export const massCopyAllocations = withActionContext('massCopyAllocations', async (
    sourceMinTier: number | null,
    sourceMaxTier: number | null,
    targetMinTier: number | null,
    targetMaxTier: number | null,
    mapType: WarMapType
) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    const sourceAllocations = await prisma.warNodeAllocation.findMany({
        where: {
            warNode: { nodeNumber: { in: getWarMapNodeNumbers(mapType) } },
            minTier: sourceMinTier ?? 0,
            maxTier: sourceMaxTier ?? 0,
            mapType
        }
    });

    if (sourceAllocations.length === 0) {
        return { count: 0, totalFound: 0 };
    }

    // Create new allocations for target tiers for all nodes
    const newAllocations = sourceAllocations.map(alloc => ({
        warNodeId: alloc.warNodeId,
        nodeModifierId: alloc.nodeModifierId,
        minTier: targetMinTier ?? 0,
        maxTier: targetMaxTier ?? 0,
        season: alloc.season || 0,
        mapType
    }));

    const result = await prisma.$transaction(async tx => {
        const created = await tx.warNodeAllocation.createManyAndReturn({
            data: newAllocations,
            skipDuplicates: true
        })
        await recordBatch(tx, actor, "Node allocation", created.map(after => ({ after })))
        return { count: created.length }
    })

    revalidatePath("/admin/nodes");
    return { count: result.count, totalFound: sourceAllocations.length };
});

export const removeAllocation = withActionContext('removeAllocation', async (allocationId: string) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    await audited(actor, "Node allocation", async tx => {
      const before = await tx.warNodeAllocation.delete({
          where: { id: allocationId }
      })
      return { before }
    })

    revalidatePath("/admin/nodes");
});

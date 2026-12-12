"use server"

import { recordBatch } from "@/lib/admin-audit"
import { emptyAlliances } from "../work-queues"
import { prisma } from "@/lib/prisma"
import { ensureAdmin } from "../actions"
import { revalidatePath } from "next/cache"
import { withActionContext } from "@/lib/with-request-context"

export const cleanupEmptyAlliances = withActionContext('cleanupEmptyAlliances', async () => {
  const actor = await ensureAdmin("MANAGE_ALLIANCES")
  
  const deleted = await prisma.$transaction(async tx => {
    const rows = await tx.alliance.findMany({ where: emptyAlliances, select: { id: true, name: true, tag: true } })
    const result = await tx.alliance.deleteMany({ where: { ...emptyAlliances, AND: { id: { in: rows.map(row => row.id) } } } })
    await recordBatch(tx, actor, "Alliance", rows.map(before => ({ before })))
    return result
  }, { isolationLevel: "RepeatableRead" })

  revalidatePath("/admin/alliances")
  revalidatePath("/admin/insights")
  
  return { count: deleted.count }
});

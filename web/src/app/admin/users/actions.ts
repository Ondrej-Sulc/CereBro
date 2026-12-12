"use server"

import { audited } from "@/lib/admin-audit"
import { ensureAdmin } from "../actions"
import { revalidatePath } from "next/cache"
import logger from "@/lib/logger"
import { AVAILABLE_PERMISSIONS, Permission } from "@/lib/permissions"
import { withActionContext } from "@/lib/with-request-context"

type Access = { permissions: string[]; isBotAdmin: boolean }

const conflict = {
  success: false, stale: true,
  error: "Permissions changed while you were editing. Reopen the dialog to review the latest access.",
}

export const updateBotUserPermissions = withActionContext("updateBotUserPermissions", async (
  botUserId: string, data: Access, expected: Access,
) => {
  const user = await ensureAdmin("MANAGE_USERS")
  if (!expected || !Array.isArray(expected.permissions) || typeof expected.isBotAdmin !== "boolean") return conflict

  if (!user.isBotAdmin && expected.isBotAdmin !== data.isBotAdmin) {
    logger.warn({ botUserId, actor: user.id }, "Unauthorized attempt to modify BotAdmin status")
    return { success: false, error: "Only Full Admins can modify Full Admin status" }
  }

  const validIds = new Set(AVAILABLE_PERMISSIONS.map(p => p.id))
  const permissions = [...new Set(data.permissions.filter(id => validIds.has(id as Permission)))]
  try {
    await audited(user, "Permissions", async tx => {
      const select = { id: true, isBotAdmin: true, permissions: true }
      const where = { id: botUserId, isBotAdmin: expected.isBotAdmin, permissions: { equals: expected.permissions } }
      const before = await tx.botUser.findUniqueOrThrow({ where, select })
      const after = await tx.botUser.update({
        select, where,
        data: { permissions, ...(user.isBotAdmin ? { isBotAdmin: data.isBotAdmin } : {}) },
      })
      return { before, after }
    })
    revalidatePath("/admin/users")
    return { success: true }
  } catch (error) {
    // A changed baseline fails the guarded lookup. Concurrent writes can also
    // fail at commit under repeatable read.
    if (error instanceof Error && "code" in error && (error.code === "P2025" || error.code === "P2034")) {
      return conflict
    }
    logger.error({ error, botUserId }, "Failed to update user permissions")
    return { success: false, error: "Failed to update permissions" }
  }
})

import { beforeEach, expect, it, vi } from "vitest"
import { updateBotUserPermissions } from "./actions"

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  botUser: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
  adminAuditEvent: { create: vi.fn() },
}))
const auth = vi.hoisted(() => ({ ensureAdmin: vi.fn() }))
vi.mock("../actions", () => auth)
vi.mock("@/lib/prisma", () => ({ prisma: db }))
vi.mock("@/lib/logger", () => ({ default: { warn: vi.fn(), error: vi.fn() } }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_name: string, handler: unknown) => handler }))

const original = { permissions: ["MANAGE_QUESTS"], isBotAdmin: false }
const next = { permissions: ["MANAGE_USERS"], isBotAdmin: false }
beforeEach(() => {
  vi.resetAllMocks()
  auth.ensureAdmin.mockResolvedValue({ id: "operator", ingameName: "Admin", isBotAdmin: true })
  db.$transaction.mockImplementation(fn => fn(db))
})

it("guards the lookup and update with the exact permissions from when the dialog opened", async () => {
  db.botUser.findUniqueOrThrow.mockResolvedValue({ id: "target", ...original })
  db.botUser.update.mockResolvedValue({ id: "target", ...next })
  expect(await updateBotUserPermissions("target", next, original)).toMatchObject({ success: true })
  const where = { id: "target", permissions: { equals: original.permissions }, isBotAdmin: false }
  expect(db.botUser.findUniqueOrThrow).toHaveBeenCalledWith(expect.objectContaining({ where }))
  expect(db.botUser.update).toHaveBeenCalledWith(expect.objectContaining({ where, data: next }))
  expect(db.adminAuditEvent.create).toHaveBeenCalledTimes(1)
})

it("rejects a stale draft without writing permissions or history", async () => {
  db.botUser.findUniqueOrThrow.mockRejectedValue(Object.assign(new Error("Changed"), { code: "P2025" }))
  expect(await updateBotUserPermissions("target", next, original)).toMatchObject({ success: false, stale: true })
  expect(db.botUser.update).not.toHaveBeenCalled()
  expect(db.adminAuditEvent.create).not.toHaveBeenCalled()
})

it("still forbids full-admin changes by delegated admins", async () => {
  auth.ensureAdmin.mockResolvedValue({ id: "operator", isBotAdmin: false })
  expect(await updateBotUserPermissions("target", { ...next, isBotAdmin: true }, original)).toMatchObject({ success: false })
  expect(db.$transaction).not.toHaveBeenCalled()
})

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ChampionImportError } from "@cerebro/core/services/mcocImportValidation"
import { POST as curves } from "./champion-ability-curves/import/route"
import { POST as stats } from "./champion-game-stats/import/route"

const mocks = vi.hoisted(() => ({
  requireBotAdmin: vi.fn(), curves: vi.fn(), stats: vi.fn(),
  revalidatePath: vi.fn(), revalidateTag: vi.fn(), capture: vi.fn(),
}))
vi.mock("@/lib/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/auth-helpers", () => ({ requireBotAdmin: mocks.requireBotAdmin }))
vi.mock("@/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/logger", () => ({ default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/discord-alert", () => ({ sendErrorToDiscord: vi.fn() }))
vi.mock("@/lib/observability/server", () => ({ captureServerException: mocks.capture, captureServerOperation: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath, revalidateTag: mocks.revalidateTag }))
vi.mock("@cerebro/core/services/mcocAbilityCurvesImportService", async importOriginal => ({
  ...await importOriginal<typeof import("@cerebro/core/services/mcocAbilityCurvesImportService")>(),
  importMcocAbilityCurves: mocks.curves,
}))
vi.mock("@cerebro/core/services/mcocGameStatsImportService", async importOriginal => ({
  ...await importOriginal<typeof import("@cerebro/core/services/mcocGameStatsImportService")>(),
  importMcocGameStats: mocks.stats,
}))

const data = { champions: [] }
describe.each([
  { name: "curves", route: curves, write: mocks.curves, body: { curves: data }, invalid: { curves: {} } },
  { name: "stats", route: stats, write: mocks.stats, body: data, invalid: {} },
])("$name import", ({ route, write, body, invalid }) => {
  const post = (text: string) => route(new NextRequest("https://example.test/import", { method: "POST", body: text }))
  beforeEach(() => { vi.resetAllMocks() })

  it("denies unauthorized requests before processing the file", async () => {
    mocks.requireBotAdmin.mockRejectedValue(new Error("Unauthorized"))
    const response = await post("{")
    expect(response.status).toBe(403)
    expect(write).not.toHaveBeenCalled()
  })

  it("rejects malformed JSON and invalid files without writes or cache invalidation", async () => {
    const malformed = await post("private input")
    expect(malformed.status).toBe(400)
    const { error } = await malformed.json()
    expect(error).toMatch(/JSON/i)
    expect(error).not.toContain("private")
    expect((await post("null")).status).toBe(400)
    const badFile = await post(JSON.stringify(invalid))
    expect(badFile.status).toBe(400)
    expect((await badFile.json()).error).toMatch(/champions/i)
    expect(write).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    expect(mocks.revalidateTag).not.toHaveBeenCalled()
  })

  it("returns importer validation details without refreshing the cache", async () => {
    const error = "Champion has conflicting entries"
    write.mockRejectedValue(new ChampionImportError(error))
    const response = await post(JSON.stringify(body))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error })
    expect(mocks.capture).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    expect(mocks.revalidateTag).not.toHaveBeenCalled()
  })

  it("reports backend syntax errors privately", async () => {
    const failure = new SyntaxError("private database detail")
    write.mockRejectedValue(failure)
    const response = await post(JSON.stringify(body))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Import failed" })
    expect(mocks.capture).toHaveBeenCalledWith(failure, expect.anything())
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    expect(mocks.revalidateTag).not.toHaveBeenCalled()
  })

  it("checks permission, writes and refreshes the cache on success", async () => {
    const report = { matched: 0 }
    write.mockResolvedValue(report)
    const response = await post(JSON.stringify(body))
    expect(mocks.requireBotAdmin).toHaveBeenCalledWith("MANAGE_CHAMPIONS")
    expect(write).toHaveBeenCalledWith(expect.anything(), data, { write: true })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(report)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/champions")
    expect(mocks.revalidateTag).toHaveBeenCalledWith("champion-details", "default")
  })
})

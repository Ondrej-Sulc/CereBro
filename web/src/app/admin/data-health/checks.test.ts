import { describe, expect, it, vi } from "vitest"
import { duplicateNames, portraitValid, rangeFindings } from "./checks"
import { scanHealth } from "./scan"
import { canAccess } from "../navigation"

const db = vi.hoisted(() => ({
  questPlan: { findMany: vi.fn() },
  champion: { findMany: vi.fn() },
  ability: { findMany: vi.fn() },
  warNodeAllocation: { findMany: vi.fn() },
  seasonBan: { findMany: vi.fn() },
  warTactic: { findMany: vi.fn() },
}))
vi.mock("@/lib/prisma", () => ({ prisma: db }))

describe("data health", () => {
  it("only scans permitted sections and distinguishes incomplete drafts from published quests", async () => {
    const access = { isBotAdmin: false, permissions: ["MANAGE_QUESTS"] }
    db.questPlan.findMany.mockResolvedValueOnce([
      { id: "q", title: "Test", status: "VISIBLE", encounters: [] },
      { id: "draft", title: "Test", status: "DRAFT", encounters: [{ sequence: 4 }] },
    ])
    const results = await scanHealth(access)
    expect(results).toHaveLength(1)
    expect(results[0].findings).toMatchObject([
      { severity: "error", href: "/admin/quests/q" },
      { severity: "review", detail: expect.stringContaining("4") },
    ])
    for (const [key, table] of Object.entries(db)) {
      if (key !== "questPlan") expect(table.findMany).not.toHaveBeenCalled()
    }
    expect(canAccess("data-health", { isBotAdmin: false, permissions: ["MANAGE_SYSTEM"] })).toBe(false)
  })

  it("does not turn a failed check into an all-clear", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    db.questPlan.findMany.mockRejectedValueOnce(new Error("offline"))
    try {
      expect(await scanHealth({ isBotAdmin: false, permissions: ["MANAGE_QUESTS"] }))
        .toEqual([{ area: "quests", findings: null }])
    } finally { error.mockRestore() }
  })

  it("identifies near duplicates while keeping similar names distinct", () => {
    const duplicate = duplicateNames([{ name: "Power   Gain" }, { name: " power gain" }, { name: "Power Drain" }])
    expect(duplicate("Power Gain")).toBe(true)
    expect(duplicate("Power Drain")).toBe(false)
  })

  it("checks the displayed primary portrait including its fallback sizes", () => {
    expect(portraitValid({ hero: "/hero.png" })).toBe(false)
    expect(portraitValid({ p_64: "https://cdn.example/64.png" })).toBe(true)
    expect(portraitValid({ full_primary: "/images/full.png" })).toBe(true)
    expect(portraitValid({ p_128: "http://" })).toBe(false)
    expect(portraitValid({ p_128: "data:image/gif;base64,test" })).toBe(false)
  })

  it("finds inclusive, nested and open-ended overlaps only within one scope", () => {
    const rule = (group: string, minTier: number | null, maxTier: number | null) =>
      ({ group, label: group, href: "/admin/bans", minTier, maxTier })
    const issues = rangeFindings([
      rule("a", null, 8), rule("a", 3, 5), rule("b", 1, null), rule("a", 8, null),
      rule("c", 1, 2), rule("c", 3, 5), rule("c", 7, 6),
    ])
    expect(issues.filter(row => row.severity === "review")).toHaveLength(2)
    expect(issues.filter(row => row.severity === "error")).toHaveLength(1)
  })
})

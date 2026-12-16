// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import BusinessPage from "./page"
import { CostEstimate } from "./costs"

const stubs = vi.hoisted(() => ({ authorize: vi.fn(), data: vi.fn(), target: vi.fn() }))
vi.mock("../actions", () => ({ ensureAdmin: stubs.authorize }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: stubs.data } }))
vi.mock("@/lib/support-config", () => ({ getMonthlyTargetMinor: stubs.target }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

let root: Root
let parent: HTMLDivElement
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  parent = document.createElement("div")
  document.body.appendChild(parent)
  root = createRoot(parent)
})
afterEach(async () => {
  await act(async () => root.unmount())
  parent.remove()
  vi.unstubAllGlobals()
})

it("checks financial access before starting any report query", async () => {
  stubs.authorize.mockRejectedValueOnce(new Error("redirected"))
  await expect(BusinessPage()).rejects.toThrow("redirected")
  expect(stubs.authorize).toHaveBeenCalledWith("MANAGE_SYSTEM")
  expect(stubs.data).not.toHaveBeenCalled()
  expect(stubs.target).not.toHaveBeenCalled()
})

it("shows missing denominators as unavailable and separates historical cancellations from monthly churn", async () => {
  stubs.data.mockResolvedValueOnce({
    start: new Date("2026-03-01T00:00:00Z"), end: new Date("2026-03-31T00:00:00Z"),
    history: [], gross: 0, recurring: 0, once: 0, batches: 0, productive: 0, failures: [],
    subscriptions: { mrr: 500, active: 1, canceled: 7, pastDue: 0, trialing: 0 },
    alliances: { repeat: 0, trials: 0, funded: 0, partial: 0, unlocked: 0, returned: 0, returnedLocked: 0 },
    conversion: { paid: 0, eligible: 0 },
  })
  stubs.target.mockResolvedValueOnce(null)
  await act(async () => root.render(await BusinessPage()))
  expect(parent.textContent).toContain("€5.00")
  expect(parent.textContent).toContain("monthly churn cannot be calculated")
  expect(parent.textContent).toContain("No roster batches")
  expect(parent.textContent).toContain("Historical sponsorship attribution")
  expect(parent.textContent).toContain("Unknown")
  expect(parent.textContent).not.toMatch(/NaN|Infinity|0\.0%|Use monthly funding target/)
})

async function type(index: number, value: string) {
  const input = parent.querySelectorAll("input")[index]
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

it("requires explicit cost estimates, counts the allocation once, and rejects invalid amounts", async () => {
  await act(async () => root.render(<CostEstimate gross={7500} target={10000} productive={8} />))
  const amounts = () => [...parent.querySelectorAll("dd")].map(el => el.textContent)
  expect(amounts()).toEqual(["—", "—"])
  await act(async () => parent.querySelector("button")!.click())
  expect(amounts()).toEqual(["-€25.00", "—"])
  await type(1, "10,00")
  expect(amounts()).toEqual(["-€25.00", "€1.25"])
  await type(0, "9")
  expect(parent.querySelector('[role="alert"]')?.textContent).toContain("cannot exceed")
  expect(amounts()).toEqual(["—", "—"])
  await type(0, "50")
  await type(1, "-10")
  expect(amounts()).toEqual(["€25.00", "—"])
  await type(1, "0.001")
  expect(amounts()[1]).toBe("—")
  await type(1, "0")
  expect(amounts()[1]).toBe("€0.00")
  await act(async () => root.render(<CostEstimate gross={7500} target={10000} productive={0} />))
  expect(amounts()[1]).toBe("—")
})

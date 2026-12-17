// @vitest-environment jsdom
import { act } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import BusinessPage from "./page"
import { CostEstimate } from "./costs"
import type { ReceiptPeriod } from "./report"

const stubs = vi.hoisted(() => ({ authorize: vi.fn(), data: vi.fn(), target: vi.fn() }))
vi.mock("../actions", () => ({ ensureAdmin: stubs.authorize }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: stubs.data } }))
vi.mock("@/lib/support-config", () => ({ getMonthlyTargetMinor: stubs.target }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

let root: Root
let parent: HTMLDivElement
const month: ReceiptPeriod = {
  kind: "month", start: new Date("2026-02-01T00:00:00Z"), end: new Date("2026-03-01T00:00:00Z"),
  once: 2500, recurring: 5000, eurReceipts: 4, otherReceipts: 1, batches: 10, productive: 8,
}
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
  vi.restoreAllMocks()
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
  vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange").mockReturnValue("1 – 30 Mar 2026")
  stubs.data.mockResolvedValueOnce({
    start: new Date("2026-03-01T00:00:00Z"), end: new Date("2026-03-31T00:00:00Z"),
    history: [], gross: 0, recurring: 0, once: 0, batches: 0, productive: 0, failures: [],
    periods: [{ ...month, once: 0, recurring: 0, eurReceipts: 0, otherReceipts: 0, productive: 0, batches: 0 }],
    subscriptions: { mrr: 500, active: 1, canceled: 7, pastDue: 0, trialing: 0 },
    alliances: { repeat: 0, trials: 0, funded: 0, partial: 0, unlocked: 0, returned: 0, returnedLocked: 0 },
    conversion: { paid: 0, eligible: 0 },
  })
  stubs.target.mockResolvedValueOnce(null)
  await act(async () => root.render(await BusinessPage()))
  expect(parent.textContent).toContain("Trends · 30 complete days · 1–30 Mar 2026 UTC")
  expect(parent.textContent).toContain("€5.00")
  expect(parent.textContent).toContain("monthly churn cannot be calculated")
  expect(parent.textContent).toContain("No roster batches")
  expect(parent.textContent).toContain("Historical sponsorship attribution")
  expect(parent.textContent).toContain("Unknown")
  expect(parent.textContent).not.toMatch(/NaN|Infinity|0\.0%|Use current funding target/)
})

it("hydrates the same receipt dates even when the browser spaces the date range differently", async () => {
  const range = vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange").mockReturnValue("1–30 Nov 2026")
  const november = { ...month, start: new Date("2026-11-01T00:00:00Z"), end: new Date("2026-12-01T00:00:00Z") }
  const page = <CostEstimate periods={[november]} target={null} />
  const onRecoverableError = vi.fn()
  await act(async () => root.unmount())
  parent.innerHTML = renderToString(page)
  const serverCard = parent.querySelector("#costs")
  expect(parent.textContent).toContain("1–30 Nov 2026 UTC")

  range.mockReturnValue("1 – 30 Nov 2026")
  await act(async () => { root = hydrateRoot(parent, page, { onRecoverableError }) })
  expect(onRecoverableError).not.toHaveBeenCalled()
  expect(parent.querySelector("#costs")).toBe(serverCard)
  expect(parent.textContent).toContain("1–30 Nov 2026 UTC")
})

it.each([
  ["2024-02-01", "2024-03-01", "1–29 Feb 2024"],
  ["2024-02-29", "2024-03-01", "29 Feb 2024"],
  ["2026-02-14", "2026-03-16", "14 Feb – 15 Mar 2026"],
  ["2025-12-18", "2026-01-17", "18 Dec 2025 – 16 Jan 2026"],
])("shows the UTC interval starting %s and excluding %s as %s", async (start, end, expected) => {
  const period = { ...month, start: new Date(start), end: new Date(end) }
  await act(async () => root.render(<CostEstimate periods={[period]} target={null} />))
  expect(parent.textContent).toContain(expected + " UTC · 4 EUR receipts")
})

it("shows a partial month through the exact UTC minute, including at a month boundary", async () => {
  const current: ReceiptPeriod = {
    ...month, kind: "current", start: new Date("2026-09-01T00:00:00Z"), end: new Date("2026-08-31T20:04:59-04:00"),
  }
  await act(async () => root.render(<CostEstimate periods={[current]} target={null} />))
  expect(parent.textContent).toContain("September 2026 · in progress")
  expect(parent.textContent).toContain("Partial month through 1 Sep 2026, 00:04 UTC")
})

async function type(index: number, value: string) {
  const input = parent.querySelectorAll("input")[index]
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const amount = (name: string) => [...parent.querySelectorAll("dt")]
  .find(el => el.textContent === name)?.nextElementSibling?.textContent

it("separates recorded EUR gross, estimated net and profit until each required cost is explicit", async () => {
  await act(async () => root.render(<CostEstimate periods={[month]} target={10000} />))
  expect(parent.textContent).toContain("February 2026")
  expect(parent.textContent).toContain("4 EUR receipts")
  expect(parent.textContent).toContain("1 non-EUR receipt excluded")
  expect(amount("Gross receipts")).toBe("€75.00")
  expect(amount("Net receipts")).toBe("Unknown")
  expect(amount("Estimated profit or loss")).toBe("Unknown")
  await type(0, "3,01")
  expect(amount("Net receipts")).toBe("Unknown")
  await type(1, "1.99")
  expect(amount("Net receipts")).toBe("€70.00")
  expect(amount("Estimated profit or loss")).toBe("Unknown")
  await type(2, "50")
  expect(amount("Estimated profit or loss")).toBe("€20.00")
  await type(3, "10,00")
  expect(amount("Estimated profit or loss")).toBe("€20.00")
  expect(amount("Cost per batch with a champion")).toBe("€1.25")
  await type(2, "9")
  expect(parent.querySelector('[role="alert"]')?.textContent).toContain("cannot exceed")
  expect(amount("Estimated profit or loss")).toBe("Unknown")
  expect(amount("Cost per batch with a champion")).toBe("—")
  await type(2, "100")
  expect(amount("Estimated profit or loss")).toBe("-€30.00")
  await type(3, "0")
  expect(amount("Cost per batch with a champion")).toBe("€0.00")
  await act(async () => root.render(<CostEstimate periods={[{ ...month, productive: 0 }]} target={10000} />))
  expect(amount("Cost per batch with a champion")).toBe("—")
})

it("defaults to the most recent full month and keeps a local estimate out of other periods and storage", async () => {
  const current: ReceiptPeriod = {
    ...month, kind: "current", start: month.end, end: new Date("2026-03-16T12:15:00Z"),
    once: 1000, recurring: 0, eurReceipts: 1, otherReceipts: 0,
  }
  const rolling: ReceiptPeriod = {
    ...month, kind: "rolling", start: new Date("2026-02-14T00:00:00Z"), end: new Date("2026-03-16T00:00:00Z"),
    once: 3500, otherReceipts: 2,
  }
  const save = vi.spyOn(Storage.prototype, "setItem")
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  await act(async () => root.render(<CostEstimate periods={[current, month, rolling]} target={10000} />))
  const select = parent.querySelector<HTMLSelectElement>('[aria-label="Receipt period"]')!
  const choose = (index: number) => act(async () => {
    select.selectedIndex = index
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
  expect(select.selectedOptions[0].textContent).toBe("February 2026")
  expect(parent.querySelectorAll(".ph-no-capture.ph-mask input[autocomplete=off]")).toHaveLength(4)
  expect(parent.textContent).toContain("account-wide Railway bill")
  await act(async () => parent.querySelector("button")!.click())
  expect(amount("Estimated profit or loss")).toBe("Unknown")
  await type(0, "0")
  await type(1, "0")
  expect(amount("Estimated profit or loss")).toBe("-€25.00")
  await choose(0)
  expect(parent.textContent).toContain("Partial month through 16 Mar 2026, 12:15 UTC")
  expect(parent.textContent).toContain("1 EUR receipt by record date")
  expect(parent.textContent).not.toContain("Use current funding target")
  expect(amount("Gross receipts")).toBe("€10.00")
  expect(amount("Estimated profit or loss")).toBe("Unknown")
  expect([...parent.querySelectorAll("input")].every(input => input.value === "")).toBe(true)
  await choose(2)
  expect(amount("Gross receipts")).toBe("€85.00")
  expect(parent.textContent).toContain("2 non-EUR receipts excluded")
  await choose(1)
  expect(amount("Net receipts")).toBe("Unknown")
  expect(save).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it("keeps missing and invalid deductions distinct from a confirmed zero and allows a negative net", async () => {
  await act(async () => root.render(<CostEstimate periods={[month]} target={null} />))
  for (const index of [0, 1, 2]) await type(index, "0")
  expect(amount("Estimated profit or loss")).toBe("€75.00")
  await type(1, "75.01")
  expect(amount("Net receipts")).toBe("-€0.01")
  expect(amount("Estimated profit or loss")).toBe("-€0.01")
  await type(1, " ")
  expect(amount("Net receipts")).toBe("Unknown")
  expect(parent.querySelector('[role="alert"]')).toBeNull()
  await type(1, "0")
  for (const [index, invalid] of [[0, "-1"], [1, "0.001"], [2, "1e2"], [2, "1,200.00"]] as const) {
    await type(index, invalid)
    expect(parent.querySelectorAll("input")[index].getAttribute("aria-invalid")).toBe("true")
    expect(amount("Estimated profit or loss")).toBe("Unknown")
    expect(amount("Net receipts")).toBe(index === 2 ? "€75.00" : "Unknown")
    await type(index, "0")
  }
  await type(3, "-5")
  expect(amount("Cost per batch with a champion")).toBe("—")
})

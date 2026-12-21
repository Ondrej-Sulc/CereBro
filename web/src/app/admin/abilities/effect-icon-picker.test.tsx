// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { gameIconSourceUrl } from "@/lib/game-icon-url"
import { AbilityList } from "./ability-list"
import { saveEffectIconOverride } from "./actions"

vi.mock("./actions", () => ({ saveEffectIconOverride: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("next/navigation", () => ({
    useRouter: () => ({}), useSearchParams: () => new URLSearchParams(),
}))

let root: Root
beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    document.body.innerHTML = '<div id="root"></div>'
    root = createRoot(document.querySelector("#root")!)
    const bleed = gameIconSourceUrl("glossary-icons", "bleed.svg")!
    const abilities = [
        { id: 11, name: "Test effect", color: "#334455", iconUrl: null },
        { id: 12, name: "Bleed", iconUrl: bleed },
        { id: 13, name: "External", iconUrl: "https://example.org/icon.svg" },
        { id: 14, name: "Wound", iconUrl: bleed },
    ].map(row => ({ ...row, description: null, emoji: null, categories: [], _count: { champions: 1 } }))
    await act(async () => root.render(<AbilityList initialAbilities={abilities} allCategories={[]}
        iconOverrides={{
            "Test effect": { symbol: "armor", modifier: "up" },
            External: { url: bleed, abilityId: 14 },
        }} />))
})
afterEach(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
    vi.resetAllMocks()
})

const button = (text: string) => Array.from(document.querySelectorAll("button"))
    .find(el => el.textContent === text || el.getAttribute("aria-label")?.startsWith(text))!
const click = (text: string) => act(async () => button(text).click())
const select = (el: HTMLSelectElement, value: string) => act(async () => {
    el.value = value
    el.dispatchEvent(new Event("change", { bubbles: true }))
})

it("filters existing overrides and previews a reset without saving until confirmed", async () => {
    await select(document.querySelector("select")!, "overridden")
    expect(document.querySelectorAll("tbody tr")).toHaveLength(2)
    expect(document.querySelector('[name="effect-icon"]')).toBeNull()
    await click("Edit icon for Test effect")
    expect(button("Save icon").disabled).toBe(true)
    await click("Reset to automatic")
    const previews = document.querySelectorAll('[role="dialog"] [data-effect-icon]')
    for (const preview of Array.from(previews).slice(0, 3)) {
        expect(preview.getAttribute("data-variant")).toBe("badge")
        expect((preview as HTMLElement).style.color).toBe("rgb(51, 68, 85)")
    }
    expect(previews[2].outerHTML).toBe(previews[0].outerHTML)
    expect(previews[1].getAttribute("data-modifier")).toBe("up")
    expect(saveEffectIconOverride).not.toHaveBeenCalled()
    await click("Save icon")
    expect(saveEffectIconOverride).toHaveBeenCalledWith(11, null)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it("searches official icons and sends a source ID and modifier, retaining the choice on failure", async () => {
    await click("Edit icon for Test effect")
    await click("Game icons")
    expect(document.querySelectorAll('[name="effect-icon"]')).toHaveLength(2)
    expect(document.querySelector('label[title="External"]')).toBeNull()
    const search = document.querySelector<HTMLInputElement>('[aria-label="Search icons"]')!
    for (const value of ["missing", "BLE"]) {
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, value)
            search.dispatchEvent(new Event("input", { bubbles: true }))
        })
        expect(document.querySelector('[name="effect-icon"]') !== null).toBe(value === "BLE")
    }
    await act(async () => document.querySelector<HTMLInputElement>('[name="effect-icon"]')!.click())
    await select(document.querySelector('[role="dialog"] select')!, "slash")
    expect(document.querySelectorAll('[role="dialog"] [data-effect-icon]')[2].getAttribute("data-modifier")).toBe("slash")
    vi.mocked(saveEffectIconOverride).mockRejectedValueOnce(new Error())
    await click("Save icon")
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Try again")
    await click("Save icon")
    expect(saveEffectIconOverride).toHaveBeenLastCalledWith(11, { abilityId: 12, modifier: "slash" })
})

it("keeps the original source ID when editing a modifier on shared artwork", async () => {
    await click("Edit icon for External")
    expect(document.querySelector('label[title="Wound"] input:checked')).not.toBeNull()
    await select(document.querySelector('[role="dialog"] select')!, "duration")
    await click("Save icon")
    expect(saveEffectIconOverride).toHaveBeenCalledWith(13, { abilityId: 14, modifier: "duration" })
})

it("saves a shared symbol without a modifier and prevents duplicate submission", async () => {
    let finish!: () => void
    vi.mocked(saveEffectIconOverride).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    await click("Edit icon for Bleed")
    await click("Symbols")
    await act(async () => document.querySelector<HTMLInputElement>('label[title="Armor"] input')!.click())
    await click("Save icon")
    expect(button("Saving…").disabled).toBe(true)
    expect(button("Cancel").disabled).toBe(true)
    expect(saveEffectIconOverride).toHaveBeenCalledWith(12, { symbol: "armor" })
    await act(async () => finish())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
})

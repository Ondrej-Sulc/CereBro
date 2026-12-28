// @vitest-environment jsdom
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { AdminChampionCard, type AdminChampionData } from "./champion-card"
import type { ChampionEditor } from "./champion-editor"
import { ChampionList } from "./champion-list"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }))
vi.mock("./champion-card", async importOriginal => {
  const { AdminChampionCard } = await importOriginal<typeof import("./champion-card")>()
  return { AdminChampionCard: vi.fn(AdminChampionCard) }
})
vi.mock("./champion-editor", () => ({
  ChampionEditor: ({ champion, open, initialTab, onOpenChange }: ComponentProps<typeof ChampionEditor>) =>
    open && <button aria-label="Close editor" onClick={() => onOpenChange(false)}>{champion?.name} {initialTab}</button>,
}))

const defaults = {
  releaseDate: null, isPlayable: true, obtainable: [], fullAbilities: null,
  images: { hero: "", full_primary: "", full_secondary: "", p_32: "", s_32: "",
    p_64: "", s_64: "", p_128: "/card.png", s_128: "" },
}
const champions: AdminChampionData[] = [
  {
    ...defaults, id: 12, name: "Alpha", shortName: "ax", class: "TECH",
    _count: { abilities: 1 }, attacks: [],
    abilities: [{
      id: 1, championId: 12, abilityId: 1, type: "ABILITY", source: null,
      effectForm: "UNKNOWN", effectDirection: "UNKNOWN", synergyChampions: [],
      ability: { id: 1, name: "Fury", description: null, emoji: null, iconUrl: null, gameGlossaryTermId: null },
    }],
  },
  {
    ...defaults, id: 34, name: "Beta", shortName: "by", class: "SKILL",
    _count: { abilities: 0 }, abilities: [], attacks: [{ id: 1, type: "L1", championId: 34, hits: [] }],
  },
]

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.history.replaceState(null, "", "/")
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const render = (items = champions) => act(() => root.render(<ChampionList initialChampions={items} allAbilities={[]} />))
const cards = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button[title]"))
const editor = () => host.querySelector<HTMLButtonElement>('[aria-label="Close editor"]')
const click = (button: HTMLButtonElement) => act(() => button.click())

it("reuses the cards when closing a deep link and reopening either champion", () => {
  window.history.replaceState(null, "", "?champion=12&focus=attacks&keep=1")
  render()
  expect(editor()?.textContent).toBe("Alpha attacks")
  expect(AdminChampionCard).toHaveBeenCalledTimes(2)
  click(editor()!)
  expect(editor()).toBeNull()
  expect(window.location.search).toBe("?keep=1")
  click(cards()[0])
  expect(editor()?.textContent).toBe("Alpha info")
  click(editor()!)
  click(cards()[1])
  expect(editor()?.textContent).toBe("Beta info")
  expect(AdminChampionCard).toHaveBeenCalledTimes(2)
})

it("refreshes matching cards and the open selection when edits change search results", () => {
  render()
  const input = host.querySelector("input")!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, " FURY ")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  expect(cards().map(card => card.title)).toEqual(["Alpha"])
  click(cards()[0])
  const edited = { ...champions[0], name: "Renamed", abilities: [], _count: { abilities: 0 } }
  render([edited, champions[1]])
  expect(cards()).toHaveLength(0)
  expect(host.querySelector('[role="status"]')?.textContent).toBe("0 of 2")
  expect(editor()?.textContent).toBe("Renamed info")
  click(editor()!)
  click(Array.from(host.querySelectorAll("button")).find(button => button.textContent === "Reset")!)
  expect(cards()[0].textContent).toContain("0 links")
  click(cards()[0])
  expect(editor()?.textContent).toBe("Renamed info")
  render([champions[1]])
  expect(editor()).toBeNull()
  expect(cards().map(card => card.title)).toEqual(["Beta"])
})

it("updates the grid when class and coverage filters change independently", () => {
  render()
  const tech = Array.from(host.querySelectorAll("button")).find(button => button.textContent === "TECH")!
  click(tech)
  expect(cards().map(card => card.title)).toEqual(["Alpha"])
  const coverage = host.querySelector("select")!
  const select = (value: string) => act(() => {
    coverage.value = value
    coverage.dispatchEvent(new Event("change", { bubbles: true }))
  })
  select("abilities")
  expect(cards()).toHaveLength(0)
  click(tech)
  expect(cards().map(card => card.title)).toEqual(["Beta"])
  select("attacks")
  expect(cards().map(card => card.title)).toEqual(["Alpha"])
})

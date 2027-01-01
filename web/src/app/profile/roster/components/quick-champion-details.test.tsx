// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { QuickChampionDialog, type QuickChampionItem } from "./quick-champion-dialog"

const item: QuickChampionItem = {
  id: "roster-1", stars: 7, rank: 4, sigLevel: 115, isAwakened: true, ascensionLevel: 0,
  champion: {
    class: "MUTANT", name: "Dazzler", slug: "dazzler", tags: [], abilities: [],
    images: { hero: "", full_primary: "", full_secondary: "", p_32: "", s_32: "", p_64: "", s_64: "", p_128: "", s_128: "" },
  },
}

function kit(sig: number, value: string) {
  const ability = { id: 856, name: "Pursuit", description: "Prevents Evade.", iconUrl: null, gameGlossaryTermId: null, gameGlossaryTerm: null, categories: [] }
  const entry = { id: 4, ability, source: "Signature ability", type: "ABILITY", effectDirection: "GAIN", effectForm: "PASSIVE", synergyChampions: [] }
  const source = { key: "dash", label: "Signature ability", condition: "Dash forward to gain Pursuit.",
    target: { recordId: "4", title: "Dash", chapter: "signature" }, facts: [{ label: "At Sig " + sig, value }] }
  return Response.json({ entries: [entry], groups: { "GAIN:ABILITY:Pursuit": [{
    key: "PASSIVE:GAIN", effectForm: "PASSIVE", effectDirection: "GAIN", synergies: [], nativeSources: [source],
  }] } })
}

it("shows only the current roster build and lets a player leave the detail row before the roster", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  const fetcher = vi.fn().mockResolvedValueOnce(kit(115, "6.83s"))
  vi.stubGlobal("fetch", fetcher)
  const onOpenChange = vi.fn()
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  const render = (sigLevel: number) => act(async () => root.render(<QuickChampionDialog open item={{ ...item, sigLevel }}
    onOpenChange={onOpenChange} filters={{ abilities: [], immunities: [], categories: [], tags: [] }} showUnownedState={false} />))
  const tile = () => document.querySelector<HTMLButtonElement>('[aria-label="Pursuit details"]')!
  const panel = () => document.querySelector<HTMLElement>('[data-effect-panel]:not([inert])')
  try {
    await render(115)
    await act(async () => tile().click())
    expect(panel()?.querySelector("dd")?.textContent).toBe("6.83s")
    expect(panel()?.querySelector('a[href^="/glossary/"]')?.getAttribute("href")).toBe("/glossary/856?group=ABILITY")
    let finish!: (response: Response) => void
    fetcher.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve }))
    await render(200)
    expect(panel()).toBeNull()
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true)
    expect(fetcher.mock.calls[1][0]).toBe("/api/champions/dazzler/kit?rarity=7&sig=200&rank=4")
    await act(async () => finish(kit(200, "10s")))
    if (!panel()) await act(async () => tile().click())
    expect(panel()?.querySelector("dd")?.textContent).toBe("10s")
    const escape = () => act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    await act(async () => panel()?.querySelector("a")?.focus())
    await escape()
    expect(panel()).toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(tile())
    await escape()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})

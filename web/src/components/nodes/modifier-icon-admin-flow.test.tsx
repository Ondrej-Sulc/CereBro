// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { nativeModifierIcons } from "@cerebro/core/domain/node-modifiers/native-icons"

const fake = vi.hoisted(() => ({ searchModifiers: vi.fn(), updateModifierIcon: vi.fn(), addAllocation: vi.fn(), updateAllocation: vi.fn(), removeAllocation: vi.fn(), copyAllocations: vi.fn(), massCopyAllocations: vi.fn(), refresh: vi.fn(), toast: vi.fn() }))
vi.mock("@/app/admin/nodes/actions", () => fake)
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: fake.refresh }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: fake.toast }) }))
import AdminNodeManagerClient from "../admin/admin-node-manager-client"

describe("admin icon selection independent of war placement", () => {
  let root: Root, host: HTMLDivElement
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    window.history.replaceState(null, "", "/")
    vi.unstubAllGlobals()
  })

  it("opens the node and map linked from Data Health without changing any allocations", async () => {
    window.history.replaceState(null, "", "/admin/nodes?node=42&map=BIG_THING")
    await act(async () => root.render(<AdminNodeManagerClient initialNodes={[
      { id: 1, nodeNumber: 42, description: null, allocations: [] },
      { id: 42, nodeNumber: 7, description: null, allocations: [] },
    ]} />))
    expect(host.textContent).toContain("Editing Node 7 (BIG_THING)")
    expect(fake.addAllocation).not.toHaveBeenCalled()
    expect(fake.updateAllocation).not.toHaveBeenCalled()
    expect(fake.removeAllocation).not.toHaveBeenCalled()
  })

  it("does not open a node outside the linked map", async () => {
    window.history.replaceState(null, "", "/admin/nodes?node=2&map=BIG_THING")
    await act(async () => root.render(<AdminNodeManagerClient initialNodes={[
      { id: 2, nodeNumber: 25, description: null, allocations: [] },
    ]} />))
    expect(host.textContent).toContain("Select a Node")
    expect(host.querySelector('input[placeholder="Search modifiers..."]')).toBeNull()
  })

  it("drops visible results and late search responses when switching nodes", async () => {
    window.history.replaceState(null, "", "/admin/nodes?node=1")
    const modifier = { id: "old", name: "Old result", description: "", iconKey: null }
    let resolveSearch!: (items: typeof modifier[]) => void
    fake.searchModifiers.mockResolvedValueOnce([modifier])
      .mockImplementationOnce(() => new Promise(resolve => { resolveSearch = resolve }))
    await act(async () => root.render(<AdminNodeManagerClient initialNodes={[
      { id: 1, nodeNumber: 1, description: null, allocations: [] },
      { id: 2, nodeNumber: 2, description: null, allocations: [] },
    ]} />))
    const switchNodes = () => act(async () => host.querySelector<HTMLButtonElement>('button[aria-pressed="false"]')!.click())
    await searchForModifier()
    expect(host.textContent).toContain("Old result")
    await switchNodes()
    expect(host.textContent).not.toContain("Old result")
    await searchForModifier()
    await switchNodes()
    await act(async () => resolveSearch([modifier]))
    expect(host.textContent).not.toContain("Old result")
  })

  async function searchForModifier() {
    const search = host.querySelector('input[placeholder="Search modifiers..."]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Reviewed')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    // Exercise the real debounce/effect, then resolve the server-action boundary.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
  }

  it("adds a searched modifier to the linked map only when its allocation button is clicked", async () => {
    window.history.replaceState(null, "", "/admin/nodes?node=42&map=BIG_THING")
    fake.searchModifiers.mockResolvedValue([{ id: "modifier", name: "Reviewed modifier", description: "", iconKey: null }])
    await act(async () => root.render(<AdminNodeManagerClient initialNodes={[
      { id: 42, nodeNumber: 7, description: null, allocations: [] },
    ]} />))
    await searchForModifier()
    const add = host.querySelector<HTMLButtonElement>('button[aria-label="Add Reviewed modifier to node 7"]')
    expect(add).not.toBeNull()
    await act(async () => add!.click())
    expect(fake.addAllocation).toHaveBeenCalledWith(42, "modifier", undefined, undefined, undefined, "BIG_THING")
    expect(fake.updateModifierIcon).not.toHaveBeenCalled()
  })

  it("chooses and saves a searched curated record's icon without adding or replacing an allocation", async () => {
    const modifier = { id: 'curated-record', name: 'Reviewed modifier', description: 'Preserved curated text', iconKey: null }
    const icon = nativeModifierIcons.find(choice => choice.label === 'Dice')!
    fake.searchModifiers.mockResolvedValue([modifier])
    fake.updateModifierIcon.mockResolvedValue({ ...modifier, iconKey: icon.key })
    await act(async () => root.render(<AdminNodeManagerClient initialNodes={[{ id: 1, nodeNumber: 1, description: null, allocations: [] }]} />))
    await act(async () => (host.querySelector('button[aria-pressed="false"]') as HTMLButtonElement).click())
    await searchForModifier()
    const choose = host.querySelector('button[aria-label="Choose icon for Reviewed modifier"]') as HTMLButtonElement
    expect(choose).not.toBeNull()
    expect(host.querySelector("button button")).toBeNull()
    await act(async () => choose.click())
    const radio = document.querySelector('input[aria-label="Dice"]') as HTMLInputElement
    await act(async () => radio.click())
    const save = [...document.querySelectorAll('button')].find(button => button.textContent === 'Save icon')!
    await act(async () => save.click())
    expect(fake.updateModifierIcon).toHaveBeenCalledWith({ id: modifier.id, iconKey: icon.key, expected: { name: modifier.name, description: modifier.description, iconKey: null } })
    expect(fake.addAllocation).not.toHaveBeenCalled()
    expect(fake.updateAllocation).not.toHaveBeenCalled()
    expect(fake.removeAllocation).not.toHaveBeenCalled()
    expect(fake.refresh).toHaveBeenCalled()
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Icon saved.')
    expect((document.querySelector('input[aria-label="Dice"]') as HTMLInputElement).checked).toBe(true)
  })
})

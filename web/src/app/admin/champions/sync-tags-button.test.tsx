// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { SyncTagsButton } from "./sync-tags-button"

const mocks = vi.hoisted(() => ({ sync: vi.fn(), toast: vi.fn() }))
vi.mock("./actions", () => ({ syncTagsFromGameData: mocks.sync }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }))

it("shows the returned tag validation message and allows a retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  const root = createRoot(host)
  try {
    const error = "Champion references unknown tag ID in tags.json"
    mocks.sync.mockResolvedValue({ error })
    act(() => root.render(<SyncTagsButton />))
    for (const input of host.querySelectorAll("input")) {
      Object.defineProperty(input, "files", { value: [new File(["{}"], input.placeholder)] })
    }
    const button = host.querySelector("button")!
    await act(async () => button.click())
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith({
      title: "Sync failed", description: error, variant: "destructive",
    })
    expect(button.disabled).toBe(false)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

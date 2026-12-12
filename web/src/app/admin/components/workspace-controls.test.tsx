// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { TableFilters } from "./table-filters"
import { AdminTabs } from "./admin-tabs"
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SeasonRules } from "@/components/admin/season-rules"
import { Refresh } from "./refresh"
import { AdminSidebar } from "../admin-sidebar"
import { WarVideoRowActions } from "../war-videos/war-video-row-actions"

const router = { push: vi.fn(), refresh: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/admin/users",
  useSearchParams: () => new URLSearchParams(location.search),
}))

let root: Root
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  window.history.replaceState(null, "", "/admin/users?page=3&sortBy=createdAt")
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.querySelector("#root")!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("applies pending search and filters together, resets pagination and preserves sorting", async () => {
  const view = <TableFilters placeholder="Player" filters={[{
    name: "status", label: "Status", options: [{ label: "Inactive", value: "inactive" }],
  }]} />
  await act(async () => root.render(view))
  document.querySelector("input")!.value = "  Name & co "
  document.querySelector("select")!.value = "inactive"
  await act(async () => document.querySelector("form")!.requestSubmit())
  expect(router.push).toHaveBeenCalledWith("/admin/users?sortBy=createdAt&query=Name+%26+co&status=inactive", { scroll: false })
  window.history.replaceState(null, "", router.push.mock.calls[0][0])
  await act(async () => root.render(<div>{view}</div>))
  await act(async () => document.querySelector<HTMLButtonElement>('button[type="button"]')!.click())
  expect(router.push).toHaveBeenLastCalledWith("/admin/users?sortBy=createdAt", { scroll: false })
})

it("only refreshes the dashboard while visible and resumes on return", async () => {
  vi.useFakeTimers()
  const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  await act(async () => root.render(<Refresh live />))
  await act(async () => { vi.advanceTimersByTime(60000) })
  expect(router.refresh).toHaveBeenCalledTimes(1)
  state.mockReturnValue("hidden")
  await act(async () => { vi.advanceTimersByTime(60000) })
  expect(router.refresh).toHaveBeenCalledTimes(1)
  state.mockReturnValue("visible")
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })
  expect(router.refresh).toHaveBeenCalledTimes(2)
})

it("shows only allowed tools in the sidebar and keyboard search", async () => {
  const scroll = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = vi.fn()
  try {
    await act(async () => root.render(<AdminSidebar isBotAdmin={false} permissions={["MANAGE_USERS"]} />))
    expect(document.querySelector('[aria-current="page"]')?.textContent).toBe("Users")
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true })) })
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain("Users")
    expect(dialog.textContent).not.toContain("Alliances")
    expect(dialog.querySelectorAll('[cmdk-item]')).toHaveLength(2)
  } finally {
    HTMLElement.prototype.scrollIntoView = scroll
  }
})

it("explains approval scope before posting a video decision", async () => {
  const post = vi.fn()
  vi.stubGlobal("fetch", post)
  await act(async () => root.render(<WarVideoRowActions videoId="v1" status="UPLOADED" uploader="Alex" />))
  const approve = Array.from(document.querySelectorAll("button")).find(button => button.textContent === "Approve")!
  await act(async () => approve.click())
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Trust Alex and publish all pending videos")
  expect(post).not.toHaveBeenCalled()
})

it("opens a linked tab and preserves other parameters when changing tabs", async () => {
  window.history.replaceState(null, "", "/admin/champions?tab=imports&query=foo")
  await act(async () => root.render(
    <AdminTabs tabs={["champions", "imports"]}>
      <TabsList>
        <TabsTrigger value="champions">Editor</TabsTrigger>
        <TabsTrigger value="imports">Imports</TabsTrigger>
      </TabsList>
      <TabsContent value="champions">Champion list</TabsContent>
      <TabsContent value="imports">Import tools</TabsContent>
    </AdminTabs>
  ))
  expect(document.body.textContent).toContain("Import tools")
  await act(async () => {
    document.querySelector('[role="tab"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
  })
  expect(location.search).toBe("?query=foo")
})

it("filters existing rules independently from the new rule form and confirms removal", async () => {
  let finish!: () => void
  const remove = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  window.history.replaceState(null, "", "/admin/tactics?season=999")
  const rules = [
    { id: "old", season: 10, minTier: null, maxTier: null, name: "Old rule" },
    { id: "current", season: 11, minTier: 2, maxTier: 5, name: "Current rule" },
  ]
  await act(async () => root.render(
    <SeasonRules noun="tactic" rules={rules} describe={rule => rule.name} render={rule => rule.name}
      ready add={vi.fn()} remove={remove}><span>Details</span></SeasonRules>
  ))
  const select = document.querySelector("select")!
  expect(select.value).toBe("")
  expect(document.body.textContent).toContain("Old rule")
  await act(async () => {
    select.value = "11"
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
  expect(document.body.textContent).not.toContain("Old rule")
  expect(document.querySelector("input[type=number]")?.getAttribute("value")).toBe("")
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label^="Remove"]')!.click())
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Current rule")
  expect(remove).not.toHaveBeenCalled()
  const confirm = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find(button => button.textContent === "Remove")
  await act(async () => (confirm as HTMLButtonElement).click())
  expect(remove).toHaveBeenCalledWith("current")
  await act(async () => {
    select.value = "10"
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await act(async () => finish())
  expect(select.value).toBe("10")
  expect(document.body.textContent).not.toContain("Current rule")
})

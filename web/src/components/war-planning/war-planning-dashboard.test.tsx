// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { War } from "@prisma/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WarPlanningDashboard from "./war-planning-dashboard";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), remove: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean }) => {
    const { prefetch, ...link } = props;
    return <a href={href} {...link} data-prefetch={prefetch}>{children}</a>;
  },
}));
vi.mock("./edit-war-dialog", () => ({ EditWarDialog: () => null }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/observability/client", () => ({ reportClientError: vi.fn() }));
vi.mock("@/app/planning/actions", () => ({ createWar: mocks.create, deleteWar: mocks.remove }));

let root: Root;
const war = {
  id: "war", enemyAlliance: "Opponent", status: "PLANNING", mapType: "STANDARD",
  season: 69, warNumber: 2, warTier: 1, createdAt: new Date("2026-12-10T23:30:00Z"),
} as War;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function render(isOfficer: boolean) {
  await act(async () => root.render(
    <WarPlanningDashboard wars={[war, { ...war, id: "old", status: "FINISHED", result: "WIN", warNumber: null }]}
      isBotAdmin={false} isOfficer={isOfficer} defaultSeason={69} defaultTier={1} defaultWarNumber={3}
      userTimezone="Europe/Prague" />
  ));
}

it("links directly to each active BG and keeps archived plans visible without officer actions", async () => {
  await render(false);
  for (const bg of [1, 2, 3]) {
    expect(document.querySelector(`a[href="/planning/war?bg=${bg}"]`)?.textContent).toBe("BG " + bg);
  }
  expect(document.querySelector('a[href="/planning/old"]')?.textContent).toContain("Win");
  expect(document.body.textContent).toContain("Offseason");
  expect(document.body.textContent).not.toContain("New war");
  expect(document.querySelector('[aria-label^="Options for"], [aria-label="War administration"]')).toBeNull();
});

it("submits a Big Thing offseason war with the existing form contract and opens it", async () => {
  mocks.create.mockResolvedValueOnce({ success: true, warId: "new-plan" });
  await render(true);
  await act(async () => Array.from(document.querySelectorAll("button")).find(b => b.textContent === "New war")!.click());
  const form = document.querySelector("form")!;
  form.querySelector<HTMLInputElement>("#opponent")!.value = "New opponent";
  await act(async () => {
    form.querySelector<HTMLInputElement>('input[value="BIG_THING"]')!.click();
    form.querySelector<HTMLButtonElement>("#isOffSeason")!.click();
  });
  expect(form.querySelector<HTMLInputElement>("#warNumber")?.disabled).toBe(true);
  await act(async () => form.requestSubmit());
  const fields: FormData = mocks.create.mock.calls[0][0];
  expect(Object.fromEntries(fields.entries())).toEqual({
    isOffSeason: "true", opponent: "New opponent", season: "69", tier: "1", mapType: "BIG_THING",
  });
  expect(mocks.push).toHaveBeenCalledWith("/planning/new-plan");
});

it("requires a separate confirmation to delete a plan", async () => {
  await render(true);
  await act(async () => {
    document.querySelector('[aria-label="Options for Opponent"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
  });
  const remove = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find(el => el.textContent?.startsWith("Delete war"));
  await act(async () => remove!.click());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Opponent");
  expect(mocks.remove).not.toHaveBeenCalled();
  await act(async () => Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Cancel")!.click());
  expect(mocks.remove).not.toHaveBeenCalled();
});

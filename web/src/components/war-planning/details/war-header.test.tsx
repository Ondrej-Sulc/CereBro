// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { War } from "@prisma/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WarHeader } from "./war-header";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("../edit-war-dialog", () => ({ EditWarDialog: () => null }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/app/planning/actions", () => ({ getGuildChannels: vi.fn(), getWarMapPng: vi.fn() }));

let root: Root;
const share = vi.fn();
const publish = vi.fn();
const changeBG = vi.fn();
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

async function render(overrides: Partial<ComponentProps<typeof WarHeader>> = {}) {
  await act(async () => root.render(
    <WarHeader war={{ id: "war", season: 69, warNumber: 2, enemyAlliance: "Opponent", warTier: 1 } as War}
      status="PLANNING" currentBattlegroup={2} onTabChange={changeBG} isUpdatingStatus={false}
      onToggleStatus={vi.fn()} onDistribute={share} onPublish={publish} isReadOnly={false}
      fightsReady onCopyBgText={vi.fn()} onCopyBgMarkdown={vi.fn()}
      warProgress={{
        1: { total: 10, planned: 10, missingNodes: [] },
        2: { total: 10, planned: 8, missingNodes: [3, 5], publication: "Draft" },
        3: { total: 0, planned: 0, missingNodes: [] },
      }} {...overrides} />
  ));
}

async function openShare() {
  const button = document.querySelector<HTMLButtonElement>('[aria-label="Share"]')!;
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
}
function item(name: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .find(el => el.textContent?.startsWith(name));
}

it("lets members switch groups without giving them officer actions", async () => {
  await render({ isReadOnly: true });
  expect(document.querySelectorAll('[aria-label="Battlegroups"] button')).toHaveLength(3);
  expect(document.querySelector('[aria-pressed=true]')?.getAttribute("aria-label")).toBe("BG 2 8/10");
  expect(document.querySelector('[aria-label="Share"], [aria-label="War options"]')).toBeNull();
  expect(document.body.textContent).not.toContain("Draft");
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="BG 1 10/10"]')!.click());
  expect(changeBG).toHaveBeenCalledWith("bg1");
});

it("keeps website publication separate from Discord distribution", async () => {
  await render();
  await openShare();
  await act(async () => item("Publish to My War")!.click());
  expect(publish).toHaveBeenCalledOnce();
  expect(share).not.toHaveBeenCalled();
});

it("waits for the new group before offering copy, publication and distribution", async () => {
  await render({ fightsReady: false });
  await openShare();
  for (const label of ["Publish to My War", "Distribute to BG 2", "Copy as text", "Copy as Markdown"]) {
    expect(item(label)?.getAttribute("aria-disabled")).toBe("true");
  }
  expect(document.body.textContent).not.toContain("Draft");
  expect(share).not.toHaveBeenCalled();
});

it("shows missing nodes and waits for confirmation before sharing an incomplete group", async () => {
  await render();
  await openShare();
  await act(async () => item("Distribute to BG 2")!.click());
  const warning = document.querySelector('[role="dialog"]')!;
  expect(warning.textContent).toContain("3, 5");
  expect(share).not.toHaveBeenCalled();
  await act(async () => Array.from(warning.querySelectorAll("button")).find(b => b.textContent === "Distribute anyway")!.click());
  expect(share).toHaveBeenCalledWith(2, undefined);
});

it("does not offer My War publication for finished wars", async () => {
  await render({ status: "FINISHED" });
  await openShare();
  expect(item("Publish to My War")).toBeUndefined();
  expect(item("Download map")).toBeDefined();
});

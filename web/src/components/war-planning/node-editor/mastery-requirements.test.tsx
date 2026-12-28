// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MasteryRequirement } from "@/lib/masteries/war";
import { MasteryRequirements } from "./mastery-requirements";

let root: Root;
const onChange = vi.fn();
const recoil: MasteryRequirement = { id: "recoil", rank: 0, mode: "disabled" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  onChange.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.unstubAllGlobals();
});

async function render(value: MasteryRequirement[], disabled = false) {
  await act(async () => root.render(<MasteryRequirements value={value} disabled={disabled} onChange={onChange} />));
}

async function click(label: string) {
  const button = [...document.querySelectorAll("button")].find(el =>
    (el.getAttribute("aria-label") ?? el.textContent) === label);
  await act(async () => button!.click());
}

it("adds a searched mastery only after the planner confirms a rank and mode", async () => {
  await render([recoil]);
  await click("Add mastery requirement");
  expect(document.querySelector('[data-value="Recoil"]')).toBeNull();
  const search = document.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "deep");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(1);
  await act(async () => {
    search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await click("Recommended");
  const rank = document.querySelector("select")!;
  expect(rank.options).toHaveLength(5);
  await act(async () => {
    rank.value = "5";
    rank.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onChange).not.toHaveBeenCalled();
  await click("Add mastery");
  expect(onChange).toHaveBeenCalledExactlyOnceWith([recoil, { id: "deep-wounds", rank: 5, mode: "recommended" }]);
});

it("cancels edits without saving and writes zero only for disabled masteries", async () => {
  const willpower: MasteryRequirement = { id: "willpower", rank: 2, mode: "required" };
  await render([recoil, willpower]);
  await click("Edit Recoil requirement");
  await click("Required");
  expect(document.querySelector("select")?.value).toBe("1");
  await click("Close");
  expect(onChange).not.toHaveBeenCalled();
  await click("Edit Willpower requirement");
  // Let the previously closed popover finish its deferred focus restoration.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(document.querySelector('[data-picker-panel][data-state="open"]')?.getAttribute("aria-label")).toBe("Willpower");
  await click("Must be off");
  expect(document.querySelector("select")).toBeNull();
  await click("Apply changes");
  expect(onChange).toHaveBeenCalledExactlyOnceWith([recoil, { ...willpower, mode: "disabled", rank: 0 }]);
  await click("Remove Willpower requirement");
  expect(onChange).toHaveBeenLastCalledWith([recoil]);
});

it("shows only recorded rules when read-only", async () => {
  await render([recoil], true);
  expect(document.body.textContent).toContain("Recoil");
  expect(document.body.textContent).toContain("Must be off");
  expect(document.querySelector("button")).toBeNull();
  await render([], true);
  expect(document.querySelector("section")).toBeNull();
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import { AttemptEditor } from "./attempt-editor";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/app/planning/attempt-actions", () => ({ saveWarAttempts: save }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/comboboxes/ChampionCombobox", () => ({
  ChampionCombobox: ({ onSelect }: { onSelect: (id: string) => void }) => <button onClick={() => onSelect("99")}>Kushala</button>,
}));
vi.mock("@/components/comboboxes/PlayerCombobox", () => ({
  PlayerCombobox: ({ onSelect }: { onSelect: (id: string) => void }) => <button onClick={() => onSelect("helper")}>Helper</button>,
}));

const original = { id: "one", playerId: "owner", player: { ingameName: "Owner" }, attackerId: 1, attacker: { name: "Silk" },
  node: { nodeNumber: 7 }, defenderId: 2, defender: { name: "Dragon Man" }, death: 1, attemptRevision: 4 } as FightWithNode;
let root: Root;
const refresh = vi.fn();
function render(fight = original, readOnly = false) {
  act(() => root.render(<AttemptEditor fight={fight} champions={[]} players={[]} pendingDeath={false} readOnly={readOnly} onSaved={refresh} />));
}
function button(label: string) {
  const scope = document.querySelector('[role="dialog"]') ?? document;
  return Array.from(scope.querySelectorAll("button")).find(el => el.textContent === label)!;
}
function click(label: string) { act(() => button(label).click()); }
function clickControl(label: string) {
  act(() => document.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!.click());
}
function percent(n: number) { return document.querySelector<HTMLInputElement>('[aria-label="Attempt ' + n + ' percentage"]')!; }
function type(n: number, value: string) {
  input(percent(n), value);
}
function input(field: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("keeps the original revision across polling, balances shares and saves together", async () => {
  render();
  click("Add attempt");
  expect(button("Save attempts").disabled).toBe(true);
  expect(percent(1).placeholder).toBe("50");
  click("Helper");
  click("Kushala");
  type(1, "30");
  expect(percent(2).value).toBe("70");
  render({ ...original, attemptRevision: 5 });
  expect(percent(1).value).toBe("30");
  save.mockResolvedValueOnce({ error: "This fight changed" });
  await act(async () => button("Save attempts").click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ revision: 4, attempts: [
    { id: "one", playerId: "owner", attackerId: 1, death: 1, contribution: 30 },
    { playerId: "helper", attackerId: 99, death: 0, contribution: 70 },
  ] }));
  expect(document.querySelector('[role="alert"]')?.textContent).toBe("This fight changed");
  expect(refresh).not.toHaveBeenCalled();
  click("Cancel");
  click("Add attempt");
  click("Helper");
  click("Kushala");
  type(1, "0");
  expect(percent(2).value).toBe("100");
  click("Reset to equal");
  save.mockResolvedValueOnce({ success: true });
  await act(async () => button("Save attempts").click());
  expect(save.mock.lastCall?.[0].attempts.map((r: { contribution: number | null }) => r.contribution)).toEqual([null, null]);
  expect(refresh).toHaveBeenCalledOnce();
});

it("shows a read-only summary to members without edit permission", () => {
  const first = { ...original, attemptNumber: 1, attemptCount: 2, contribution: 30 };
  render({ ...first, attempts: [{ ...first, id: "two", attemptNumber: 2, death: 0, contribution: 70 }] }, true);
  expect(document.body.textContent).toContain("Cleanup");
  expect(document.body.textContent).toContain("70%");
  expect(button("Edit attempts")).toBeUndefined();
});

it("uses one divider for two attempts and records only the deaths changed by the officer", async () => {
  render();
  click("Add attempt");
  click("Helper");
  click("Kushala");
  const sliders = document.querySelectorAll<HTMLInputElement>('input[type="range"]');
  expect(sliders).toHaveLength(1);
  input(sliders[0], "25");
  expect(percent(2).value).toBe("75");
  type(2, "70");
  expect(sliders[0].value).toBe("30");
  clickControl("Attempt 1 add death");
  clickControl("Attempt 2 remove death");
  clickControl("Attempt 2 add death");
  clickControl("Attempt 2 remove death");
  save.mockResolvedValueOnce({ success: true });
  await act(async () => button("Save attempts").click());
  expect(save.mock.lastCall?.[0].attempts).toEqual([
    expect.objectContaining({ playerId: "owner", contribution: 30, death: 2 }),
    expect.objectContaining({ playerId: "helper", contribution: 70, death: 0 }),
  ]);
});

it("preserves other shares while retyping a percentage and rebalances after removing attempts", () => {
  render();
  click("Add attempt");
  type(1, "20");
  click("Add attempt");
  expect(document.querySelector('input[type="range"]')).toBeNull();
  expect([1, 2, 3].map(n => percent(n).value)).toEqual(["20", "40", "40"]);
  type(2, "");
  type(2, "10");
  expect([1, 2, 3].map(n => percent(n).value)).toEqual(["20", "10", "70"]);
  clickControl("Remove last attempt");
  expect([1, 2].map(n => percent(n).value)).toEqual(["20", "80"]);
  clickControl("Remove last attempt");
  expect(percent(1)).toBeNull();
  expect(button("Restore single fight").disabled).toBe(false);
});

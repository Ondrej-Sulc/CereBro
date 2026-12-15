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
  return Array.from(document.querySelectorAll("button")).find(el => el.textContent === label)!;
}
function click(label: string) { act(() => button(label).click()); }
function percent(n: number) { return document.querySelector<HTMLInputElement>('[aria-label="Attempt ' + n + ' percentage"]')!; }
function type(n: number, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(percent(n), value);
    percent(n).dispatchEvent(new Event("input", { bubbles: true }));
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

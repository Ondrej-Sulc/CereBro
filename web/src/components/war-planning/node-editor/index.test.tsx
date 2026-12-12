// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import NodeEditor from "./index";

vi.mock("@/components/comboboxes/ChampionCombobox", () => ({ ChampionCombobox: () => null }));
vi.mock("@/components/comboboxes/PlayerCombobox", () => ({ PlayerCombobox: () => null }));
vi.mock("./node-history", () => ({ NodeHistory: () => null }));
vi.mock("./prefight-selector", () => ({ PrefightSelector: () => null }));
vi.mock("./active-modifiers", () => ({ ActiveModifiers: () => null }));

let root: Root;
const save = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  save.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function render(id = "fight", notes = "Original") {
  const fight = { id, notes, death: 0, defenderId: 1, battlegroup: 1 } as FightWithNode;
  act(() => root.render(<NodeEditor key={id} warId="war" nodeId={id === "fight" ? 4 : 5}
    battlegroup={1} currentFight={fight} onSave={payload => save(payload)} onClose={vi.fn()}
    historyFilters={{ onlyCurrentTier: false, onlyAlliance: false, minSeason: undefined }}
    onHistoryFiltersChange={vi.fn()} historyCache={{ current: new Map() }}
    players={[]} champions={[]} currentFights={[fight]} extraChampions={[]} seasonBans={[]} warBans={[]} />));
}

function edit(id: string, value: string) {
  const field = document.getElementById(id) as HTMLTextAreaElement | HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return field;
}

it("keeps a note across a poll during typing and accepts later teammate changes", () => {
  render();
  const field = edit("notes", "Use SP2");
  act(() => vi.advanceTimersByTime(600));
  render();
  expect(field.value).toBe("Use SP2");
  act(() => vi.advanceTimersByTime(400));
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "fight", notes: "Use SP2" }));
  render("fight", "Updated by teammate");
  expect(field.value).toBe("Updated by teammate");
});

it("does not overwrite a teammate's note when saving only a death count", () => {
  render();
  edit("deaths", "2");
  render("fight", "Teammate's note");
  expect(document.querySelector("textarea")?.value).toBe("Teammate's note");
  act(() => vi.advanceTimersByTime(1000));
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: "fight", warId: "war", battlegroup: 1, nodeId: 4, death: 2 });
});

it("does not send an extra save when a note is reverted before leaving the node", () => {
  render();
  edit("notes", "Draft");
  edit("notes", "Original");
  render("other", "Other note");
  expect(save).not.toHaveBeenCalled();
});

it("flushes pending notes and deaths to the original fight when switching nodes", () => {
  render();
  edit("notes", "");
  edit("deaths", "2");
  render("other", "Other note");
  act(() => vi.advanceTimersByTime(1500));
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "fight", notes: "", death: 2 }));
  expect(document.querySelector("textarea")?.value).toBe("Other note");
});

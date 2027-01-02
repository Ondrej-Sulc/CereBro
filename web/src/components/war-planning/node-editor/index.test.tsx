// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import type { WarPlannerChampion } from "@/types/champion";
import { toChampionImages } from "@/components/planning/types";
import NodeEditor from "./index";

vi.mock("@/app/planning/attempt-actions", () => ({ saveWarAttempts: vi.fn() }));
vi.mock("./node-history", () => ({ NodeHistory: () => null }));
vi.mock("./prefight-selector", () => ({
  PrefightSelector: ({ availableChampions }: { availableChampions: WarPlannerChampion[] }) =>
    <output id="prefights">{availableChampions.map(c => c.name).join(", ")}</output>,
}));
vi.mock("./active-modifiers", () => ({ ActiveModifiers: () => null }));

let root: Root;
const save = vi.fn();
const navigate = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  save.mockReset();
  navigate.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function render(id: string | null = "fight", notes = "Original", death = 0, assignment?: Partial<FightWithNode>, readOnly = false, champions: WarPlannerChampion[] = []) {
  const fight = id ? { id, notes, death, defenderId: 1, battlegroup: 1, ...assignment } as FightWithNode : null;
  act(() => root.render(<NodeEditor warId="war" nodeId={id === "other" ? 5 : 4}
    isReadOnly={readOnly} onNavigate={navigate}
    battlegroup={1} currentFight={fight} onSave={payload => save(payload)} onClose={vi.fn()}
    historyFilters={{ onlyCurrentTier: false, onlyAlliance: false, minSeason: undefined }}
    onHistoryFiltersChange={vi.fn()} historyCache={{ current: new Map() }}
    players={[]} champions={champions} currentFights={fight ? [fight] : []} extraChampions={[]} seasonBans={[]} warBans={[]} />));
}

it("offers only prefight providers and keeps priority picks first", () => {
  const champions: WarPlannerChampion[] = ["Apocalypse", "Nova", "Odin", "Magneto (House Of X)"].map((name, id) => ({
    id, name, class: "COSMIC", images: toChampionImages({}), tags: [], hasPrefight: name !== "Nova",
  }));
  render("fight", "", 0, undefined, false, champions);
  expect(document.querySelector("#prefights")?.textContent).toBe("Magneto (House Of X), Odin, Apocalypse");
});

const assigned = {
  playerId: "player", attackerId: 2, node: { nodeNumber: 4 },
  attacker: { id: 2, name: "Hulkling", class: "COSMIC" },
  defender: { id: 1, name: "Nick Fury", class: "SKILL" },
} as FightWithNode;

it("clears a mastery independently of other fight edits and hides editing in read-only mode", () => {
  const fight = { ...assigned, masteryRequirements: [{ id: "recoil", rank: 0, mode: "disabled" as const }] };
  render("fight", "Original", 0, fight);
  const remove = '[aria-label="Remove Recoil requirement"]';
  act(() => document.querySelector<HTMLButtonElement>(remove)!.click());
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: "fight", warId: "war", battlegroup: 1, nodeId: 4, masteryRequirements: [] });
  render("fight", "Original", 0, fight, true);
  expect(document.body.textContent).toContain("Must be off");
  expect(document.querySelector(remove)).toBeNull();
  expect(document.querySelector('[aria-label="Add mastery requirement"]')).toBeNull();
});

it("keeps the attempt action with the death counter and blocks it while the count is pending", () => {
  render("fight", "Original", 0, assigned);
  const result = document.querySelector('[aria-label="Fight result"]')!;
  const add = Array.from(result.querySelectorAll("button")).find(b => b.textContent === "Add attempt")!;
  expect(result.querySelector("#deaths")).toBeTruthy();
  expect(add.disabled).toBe(false);
  act(() => result.querySelector<HTMLButtonElement>('[aria-label="add death"]')!.click());
  expect(add.disabled).toBe(true);
  act(() => vi.advanceTimersByTime(1000));
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: "fight", warId: "war", battlegroup: 1, nodeId: 4, death: 1 });
  render("fight", "Original", 1, assigned);
  expect(add.disabled).toBe(false);
  act(() => add.click());
  expect(document.querySelector<HTMLInputElement>('[aria-label="Attempt 1 deaths"]')?.value).toBe("1");
});

it("allows clearing a matchup slot without changing the other assignments", () => {
  render("fight", "Original", 0, assigned);
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Clear attacker"]')!.click());
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: "fight", warId: "war", battlegroup: 1, nodeId: 4, attackerId: null });
  expect(document.querySelector('[aria-label="Defender, Nick Fury"]')).toBeTruthy();
});

it("keeps a read-only matchup visible without editing or clear actions", () => {
  render("fight", "Original", 2, assigned, true);
  for (const role of ["Attacker, Hulkling", "Defender, Nick Fury", "Player"]) {
    expect(document.querySelector<HTMLButtonElement>('[aria-label="' + role + '"]')?.disabled).toBe(true);
  }
  expect(document.querySelector('[aria-label^="Clear"]')).toBeNull();
  expect(document.querySelector('output#deaths')?.textContent).toBe("2");
  expect(document.querySelector('[aria-label="Fight result"] button')).toBeNull();
  expect(document.querySelector('textarea')?.readOnly).toBe(true);
});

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

it("uses the loaded fight ID for a draft started on the same node", () => {
  render(null);
  const field = edit("notes", "Use SP2");
  act(() => vi.advanceTimersByTime(600));
  render();
  expect(save).not.toHaveBeenCalled();
  expect(document.getElementById("notes")).toBe(field);
  expect(field.value).toBe("Use SP2");
  act(() => vi.advanceTimersByTime(400));
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "fight", notes: "Use SP2" }));
});

it("never rebinds an adopted draft to a different fight at the same node", () => {
  render(null);
  edit("notes", "Only B");
  render("b", "Old B");
  edit("deaths", "2");
  render("a", "Protect A");
  act(() => vi.advanceTimersByTime(1000));
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "b", notes: "Only B", death: 2 }));
});

it("accepts teammate changes after both fields are reverted", () => {
  render();
  const notes = edit("notes", "Draft");
  const deaths = edit("deaths", "2");
  edit("notes", "Original");
  edit("deaths", "0");
  render("fight", "Teammate", 3);
  expect(notes.value).toBe("Teammate");
  expect(deaths.value).toBe("3");
  act(() => vi.advanceTimersByTime(1000));
  expect(save).not.toHaveBeenCalled();
});

it("drops a note reverted to its edit-start value after a poll, keeping the death edit", () => {
  render();
  edit("notes", "Draft");
  edit("deaths", "2");
  render("fight", "Teammate");
  expect(edit("notes", "Original").value).toBe("Teammate");
  render("other");
  expect(save).toHaveBeenCalledExactlyOnceWith({ id: "fight", warId: "war", battlegroup: 1, nodeId: 4, death: 2 });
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


it("leaves arrow keys to menus and dialogs while the node stays open", () => {
  render();
  const menu = document.body.appendChild(document.createElement("div"));
  const button = menu.appendChild(document.createElement("button"));
  const arrow = () => button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  for (const role of ["menu", "dialog", "alertdialog", "listbox", "tablist"]) {
    menu.setAttribute("role", role);
    arrow();
  }
  menu.removeAttribute("role");
  button.setAttribute("aria-haspopup", "menu");
  arrow();
  expect(navigate).not.toHaveBeenCalled();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
  expect(navigate).toHaveBeenCalledWith("left");
});

it("does not open a picker when an empty node arrives after switching BG", () => {
  render(null);
  render("empty", "", 0, { defenderId: null });
  expect(document.querySelector("[data-picker-panel]")).toBeNull();
});

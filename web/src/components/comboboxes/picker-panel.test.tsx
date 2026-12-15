// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import { ChampionCombobox } from "./ChampionCombobox";
import { PlayerCombobox } from "./PlayerCombobox";

// JSDOM has no layout. Render the small test roster without windowing.
vi.mock("react-virtuoso", () => {
  type Row = (index: number) => ReactNode;
  return {
    Virtuoso: ({ totalCount, itemContent }: { totalCount: number; itemContent: Row }) =>
      Array.from({ length: totalCount }, (_, i) => itemContent(i)),
    GroupedVirtuoso: ({ groupCounts, groupContent, itemContent }: { groupCounts: number[]; groupContent: Row; itemContent: Row }) => {
      let index = 0;
      return groupCounts.map((count, i) => <div key={i}>
        {groupContent(i)}
        {Array.from({ length: count }, () => itemContent(index++))}
      </div>);
    },
  };
});

const rank = { championId: 7, stars: 7, rank: 4, isAwakened: true, sigLevel: 80, isAscended: false, ascensionLevel: 0 };
const champions = [
  { id: 7, name: "Hulkling", group: "War Team", rankData: rank, portraitUrl: "/h.png" },
  { id: 9, name: "Silk", group: "Roster", portraitUrl: "/s.png" },
];
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.unstubAllGlobals();
});

async function click(selector: string) {
  await act(async () => document.querySelector<HTMLElement>(selector)!.click());
}

async function search(input: HTMLInputElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps the assigned champion distinct from keyboard focus and recovers from empty searches", async () => {
  const select = vi.fn();
  await act(async () => root.render(<ChampionCombobox champions={champions} value="9" onSelect={select}
    panel={{ title: "Choose attacker", icon: null, detail: "Solomon" }} />));
  await click("button[role=combobox]");
  const panel = document.querySelector('[data-picker-panel="sky"]')!;
  const input = panel.querySelector<HTMLInputElement>("input")!;
  expect(panel.querySelector("[data-picked=true]")?.textContent).toContain("Silk");
  expect(panel.querySelector("[data-selected=true]")?.textContent).toContain("Hulkling");
  expect(panel.textContent).toContain("R4S80");
  await search(input, "zzzzzz");
  expect(panel.querySelector("[role=status]")?.textContent).toBe("No matching champions");
  await click('[aria-label="Clear search"]');
  expect(document.activeElement).toBe(input);
  expect(panel.querySelectorAll("[role=option]")).toHaveLength(2);
  expect(select).not.toHaveBeenCalled();
  await search(input, "hulk");
  await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(select).toHaveBeenCalledExactlyOnceWith("7");
  expect(document.querySelector("[data-picker-panel]")).toBeNull();
});

it("shows the strongest matching roster entry and closes without clearing the provider", async () => {
  const select = vi.fn();
  const players = [{ id: "p", ingameName: "Solomon", roster: [{ ...rank, stars: 6, rank: 5 }, rank] }] as PlayerWithRoster[];
  await act(async () => root.render(<PlayerCombobox players={players} value="p" onSelect={select} attackerId={7}
    panel={{ title: "Choose provider", tone: "gold", icon: null }} />));
  await click("button[role=combobox]");
  expect(document.querySelector('[data-picker-panel="gold"] [data-picked=true]')?.textContent).toContain("R4S80");
  await click('[data-picker-panel] [aria-label="Close"]');
  expect(select).not.toHaveBeenCalled();
  expect(document.querySelector("[data-picker-panel]")).toBeNull();
});

it("keeps the standard dropdown for other champion forms", async () => {
  const select = vi.fn();
  await act(async () => root.render(<ChampionCombobox champions={champions} value="" onSelect={select}/>));
  await click("button[role=combobox]");
  expect(document.querySelector("[data-picker-panel]")).toBeNull();
  await click('[role=option][data-value="Silk"]');
  expect(select).toHaveBeenCalledExactlyOnceWith("9");
});

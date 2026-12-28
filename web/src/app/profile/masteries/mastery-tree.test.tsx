// @vitest-environment jsdom
import { act, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MASTERIES } from "@/lib/masteries/catalog";
import { MasteryTree } from "./mastery-tree";

type Props = ComponentProps<typeof MasteryTree>;
let root: Root;
let host: HTMLDivElement;
const edit = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  edit.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function Tree({ initial, review }: { initial: Props["ranks"]; review?: Props["review"] }) {
  const [selected, select] = useState(MASTERIES[0]);
  const [ranks, setRanks] = useState(initial);
  return <MasteryTree selected={selected} select={select} ranks={ranks} review={review} setRank={(id, value) => {
    edit(id, value);
    const next = { ...ranks };
    if (value == null) delete next[id];
    else next[id] = value;
    setRanks(next);
  }} />;
}

function button(name: string) {
  const el = host.querySelector<HTMLButtonElement>('button[aria-label^="' + name + ' · "]');
  if (!el) throw new Error("Missing mastery " + name);
  return el;
}

async function tap(name: string, detail = 1) {
  await act(async () => { button(name).dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); });
}

it("selects even the default mastery first and never adds two ranks in a double-click", async () => {
  await act(async () => root.render(<Tree initial={{}} />));
  await tap("Strength");
  expect(edit).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Unknown rank · Rank 1 preview");
  expect(host.textContent).toContain("Tap again for +1");
  await tap("Strength", 2);
  expect(edit).toHaveBeenCalledExactlyOnceWith("strength", 1);
  expect([...host.querySelectorAll("dd")].map(el => el.textContent)).toEqual(["+6 Attack.", "+9 Attack."]);
  await tap("Strength");
  await tap("Strength", 2);
  expect(edit).toHaveBeenCalledTimes(2);
  expect(edit).toHaveBeenLastCalledWith("strength", 2);
  await tap("Pierce");
  await tap("Strength");
  expect(edit).toHaveBeenCalledTimes(2);
});

it("previews rank 1 at zero and stops at max without offering a nonexistent next rank", async () => {
  await act(async () => root.render(<Tree initial={{ courage: 0 }} />));
  await tap("Courage");
  expect(host.textContent).toContain("Rank 0 · Rank 1 preview");
  expect(edit).not.toHaveBeenCalled();
  await tap("Courage");
  expect([...host.querySelectorAll("dd strong")].map(el => el.textContent)).toEqual(["10%", "15%"]);
  await tap("Courage");
  await tap("Courage");
  await tap("Courage");
  expect(edit).toHaveBeenCalledTimes(3);
  expect(host.textContent).toContain("Current · Rank 3 (max)");
  expect(host.querySelectorAll("dd")).toHaveLength(1);
  expect(host.textContent).not.toContain("Tap again");
});

it("requires a fresh selection after leaving a node or switching trees", async () => {
  await act(async () => root.render(<Tree initial={{ strength: 2, vitality: 1 }} />));
  await act(async () => button("Strength").focus());
  await tap("Strength");
  await act(async () => host.querySelector("select")!.focus());
  await tap("Strength");
  await act(async () => host.querySelector<HTMLButtonElement>('button[data-tree="Defense"]')!.click());
  await tap("Vitality");
  expect(edit).not.toHaveBeenCalled();
  await tap("Vitality");
  expect(edit).toHaveBeenCalledExactlyOnceWith("vitality", 2);
});

it("separates rank benefits from costs and leaves fixed conditions unhighlighted", async () => {
  await act(async () => root.render(<Tree initial={{ recoil: 1 }} />));
  await tap("Recoil");
  expect([...host.querySelectorAll('dd strong[data-cost=false]')].map(el => el.textContent)).toEqual(["+30%", "+45%"]);
  expect([...host.querySelectorAll('dd strong[data-cost=true]')].map(el => el.textContent)).toEqual(["5%", "7.5%"]);
  expect(host.querySelector("dd")?.textContent).toContain("Each SP1 or SP2 costs 5% Health.");
});

it("previews the unlock path without changing the draft and resets it on selection", async () => {
  await act(async () => root.render(<Tree initial={{}} />));
  await tap("Double Edge");
  expect(host.querySelector("ol li:last-child")?.textContent).toContain("2 Carbonadium Cores");
  expect(host.querySelector("summary")?.textContent).toContain("3 Stony Cores + 3 Carbonadium Cores");
  await act(async () => host.querySelector("summary")!.click());
  const target = host.querySelector<HTMLSelectElement>('[aria-label="Target unlock rank"]')!;
  await act(async () => {
    target.value = "3";
    target.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const plan = host.querySelector("details")!;
  expect(plan.textContent).toContain("Summoner level 22");
  expect(plan.textContent).toContain("15 points in earlier Offense masteries");
  expect(plan.textContent).toContain("3 Stony Cores + 5 Carbonadium Cores");
  expect([...plan.querySelectorAll('[aria-live="polite"] img')].map(img => img.getAttribute("src"))).toEqual([
    "/masteries/resources/stony.webp", "/masteries/resources/carbonadium.webp",
  ]);
  await tap("Strength");
  expect(host.querySelector("details")!.open).toBe(false);
  expect(host.querySelector("summary")?.textContent).toContain("No unlock fee");
  expect(host.querySelector("summary img")).toBeNull();
  expect(edit).not.toHaveBeenCalled();
});

it("estimates the equipped rank by default and lets players preview a cheaper rank independently", async () => {
  await act(async () => root.render(<Tree initial={{ "deep-wounds": 5 }} />));
  await tap("Deep Wounds");
  const plan = host.querySelector("details")!;
  const target = plan.querySelector<HTMLSelectElement>('[aria-label="Target unlock rank"]')!;
  expect(target.value).toBe("5");
  expect(plan.querySelector("summary")?.textContent).toContain("7 Carbonadium Cores + 10 Stony Cores");
  expect(plan.querySelector("details")!.open).toBe(false);
  await act(async () => {
    target.value = "1";
    target.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(plan.querySelector("summary")?.textContent).toContain("3 Carbonadium Cores + 2 Stony Cores");
  expect(plan.querySelectorAll("li")).toHaveLength(2);
  expect(host.querySelector<HTMLSelectElement>('[aria-label="Deep Wounds rank"]')!.value).toBe("5");
  expect(edit).not.toHaveBeenCalled();
});

it("keeps review taps selection-only and distinguishes missing, skipped and zero ranks", async () => {
  const initial = { strength: 1, courage: 0, pierce: 2, precision: 0 };
  await act(async () => root.render(<Tree initial={initial} review={{
    before: { strength: 0, courage: 2, pierce: 2 }, scanned: { ...initial, recoil: 3 },
    preview: "blob:preview", tabPoints: { Offense: 0 },
  }} />));
  expect(host.querySelector("details")).toBeNull();
  const marker = (name: string) => button(name).querySelector("[data-change]")?.textContent;
  expect(["Strength", "Courage", "Pierce", "Precision"].map(marker)).toEqual(["↑", "↓", "=", "+"]);
  expect(marker("Recoil")).toBeUndefined();
  expect(button("Despair").disabled).toBe(true);
  expect(host.textContent).toContain("3 / 0 pts");
  await tap("Precision");
  await tap("Precision");
  expect(host.textContent).toContain("Unknown → 0");
  expect(host.textContent).not.toContain("Tap again");
  expect(host.querySelector("dl")).toBeNull();
  expect(edit).not.toHaveBeenCalled();
});

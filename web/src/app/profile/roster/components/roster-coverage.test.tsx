// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Champion } from "@/types/champion";
import { createRosterFilterIndex } from "@/lib/roster-filtering";
import { indexCoverage, rosterCoverage } from "@/lib/roster-coverage";
import type { ProfileRosterEntry } from "../types";
import RosterCoverage from "./roster-coverage";

function effect(name: string, type = "ABILITY", source = "", categories: string[] = []) {
  return { type, source, synergyChampions: [], ability: { name, categories: categories.map(name => ({ name })) } };
}

function champion(id: number, name: string, abilities: unknown[], obtainable = ["6", "7"]) {
  return { id, name, class: "TECH", slug: name.toLowerCase(), images: { p_64: "/portrait.png" },
    isPlayable: true, obtainable, tags: [], abilities } as unknown as Champion;
}

function copy(champion: Champion, stars: number, rank: number, isAwakened = false) {
  return { id: champion.id + "-" + stars, championId: champion.id, champion, stars, rank,
    isAwakened, sigLevel: isAwakened ? 100 : 0, ascensionLevel: 0 } as unknown as ProfileRosterEntry;
}

const all = { stars: 1, rank: 1 };
const bleed = effect("Bleed", "IMMUNITY");
const category = "Miss Counters";
const hero = champion(1, "Alpha", [
  bleed, bleed, effect("Vigilance", "ABILITY", "Signature Ability: Gain", [category]),
  effect("Poison", "IMMUNITY", "Synergy: Team"),
  { ...effect("Stun", "IMMUNITY"), synergyChampions: [{ champion: { name: "Partner" } }] },
  effect("Shock", "IMMUNITY", "As a Defender"),
  effect("Fury", "ABILITY", "Gain, Against a Defender"),
  effect("Fury", "ABILITY", "Inflict, Special 1"),
  { ...effect("Damage Reduction"), resistances: [{ effect: { name: "Poison" }, mechanism: "POTENCY", percent: 100 }] },
]);
const other = champion(2, "Beta", [effect("Poison", "IMMUNITY"), bleed], ["6"]);
const index = createRosterFilterIndex([copy(hero, 7, 2), copy(hero, 6, 4, true)], [hero, other]);
const data = indexCoverage(index);

it("counts a champion once and checks rank and awakening on the same copy", () => {
  const overview = rosterCoverage(data, all, "");
  expect(overview.map(row => row.name).sort()).toEqual(["Bleed", category, "Poison"]);
  expect(overview.find(row => row.name === "Bleed")?.matches.map(p => p.entry.stars)).toEqual([7]);
  expect(overview.find(row => row.name === category)?.matches.map(p => p.entry.stars)).toEqual([6]);
  const seven = rosterCoverage(data, { stars: 7, rank: 1 }, "Miss")[0];
  expect(seven.matches).toHaveLength(0);
  expect(seven.alternatives[0].reason).toBe("Needs awakening");
  expect(rosterCoverage(data, { stars: 7, rank: 4 }, "Bleed")[0].matches).toHaveLength(0);
});

it("keeps resistance distinct and excludes locked, defender and synergy sources from counts", () => {
  const rows = rosterCoverage(data, all, "poison");
  expect(rows.map(row => [row.kind, row.matches.length])).toEqual([["immunity", 0], ["resistance", 1]]);
  expect(rows[0].alternatives.map(p => p.entry.champion.name)).toEqual(["Beta"]);
  expect(rosterCoverage(data, { stars: 7, rank: 1 }, "Poison immunity")[0].alternatives).toHaveLength(0);
  expect(rosterCoverage(data, all, "Damage Reduction")).toHaveLength(0);
  expect(rosterCoverage(data, all, "Shock")).toHaveLength(0);
  expect(rosterCoverage(data, all, "Stun")).toHaveLength(0);
  expect(rosterCoverage(data, all, "fury").map(row => row.label)).toEqual(["Gains Fury", "Inflicts Fury"]);
});

it("accepts common search terms and puts exact effects first", () => {
  const champ = champion(5, "Delta", [
    bleed, effect("Bleed Vulnerability", "IMMUNITY"), effect("True Strike", "ABILITY", "", ["Evasion Counters", "Auto-Block Counters"]),
  ]);
  const catalog = indexCoverage(createRosterFilterIndex([copy(champ, 7, 1)], [champ]));
  expect(rosterCoverage(catalog, all, "bleed immune")[0].name).toBe("Bleed");
  expect(rosterCoverage(catalog, all, "evade")[0].name).toBe("Evasion Counters");
  expect(rosterCoverage(catalog, all, "autoblock")[0].name).toBe("Auto-Block Counters");
  expect(rosterCoverage(data, all, "poison resistant")[0].kind).toBe("resistance");
});

it("counts alternate native sources, never NPCs or unowned copies", () => {
  const extra = champion(3, "Gamma", [
    effect("Vigilance", "ABILITY", "Dupe", [category]),
    effect("True Sense", "ABILITY", "Special 2", [category]),
  ]);
  const npc = { ...other, isPlayable: false };
  const filter = createRosterFilterIndex([copy(extra, 7, 1), copy(npc, 7, 3)], [hero, extra, npc]);
  const overview = rosterCoverage(indexCoverage(filter), all, "");
  expect(overview.find(row => row.name === category)?.matches.map(p => p.source)).toEqual(["True Sense"]);
  expect(overview.find(row => row.name === "Bleed")?.matches).toHaveLength(0);
});

it("filters gaps, opens champion abilities and searches beyond the overview", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RosterCoverage index={index} />));
    const gaps = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Gaps"))!;
    expect(gaps.textContent).toContain("1");
    await act(async () => gaps.click());
    expect(host.querySelectorAll("summary")[0].textContent).toContain("Poison");
    expect(host.textContent).not.toContain("Bleed");
    await act(async () => {
      host.querySelector("summary")!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/champions/beta?tab=abilities");
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "poison");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.textContent).toContain("Poison resistance");
    expect(host.textContent).toContain("2 matching checks");
    expect(gaps.getAttribute("aria-pressed")).toBe("false");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

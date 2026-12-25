// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Champion } from "@/types/champion";
import { createRosterFilterIndex } from "@/lib/roster-filtering";
import { coveragePlans } from "@/lib/roster-coverage-plans";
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
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ access: "locked" })));
  try {
    await act(async () => root.render(<RosterCoverage playerId="one" index={index} />));
    expect(host.querySelector('a[href="/support"]')?.textContent).toContain("Upgrade ideas");
    expect(host.querySelector('[aria-haspopup="dialog"]')).toBeNull();
    const gaps = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Gaps"))!;
    expect(gaps.textContent).toContain("1");
    await act(async () => gaps.click());
    expect(host.querySelectorAll("summary")[0].textContent).toContain("Poison");
    expect(host.textContent).not.toContain("Bleed");
    await act(async () => {
      host.querySelector("summary")!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(host.querySelector("details a")?.getAttribute("href")).toBe("/champions/beta?tab=abilities");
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

it("compares achievable upgrades on one copy and counts each new check once", () => {
  const scope = { stars: 7, rank: 3 };
  const plans = coveragePlans(data, rosterCoverage(data, scope, ""), scope);
  expect(plans.targets).toHaveLength(0);
  expect(plans.owned).toHaveLength(1);
  expect(plans.owned[0]).toMatchObject({ targetRank: 3, gaps: 2, entry: { stars: 7, rank: 2, isAwakened: false } });
  expect(plans.owned[0].changes.map(c => [c.source, c.needsAwakening])).toEqual([["Bleed", false], ["Vigilance", true]]);
  const seven = { stars: 7, rank: 1 };
  const [plan] = coveragePlans(data, rosterCoverage(data, seven, ""), seven).owned;
  expect(plan.targetRank).toBe(2);
  expect(plan.changes.map(c => c.source)).toEqual(["Vigilance"]);
  expect(data.owned[0]).toMatchObject({ rank: 2, isAwakened: false });
});

it("distinguishes backups from gaps and skips impossible ranks for owned and missing champions", () => {
  const plans = coveragePlans(data, rosterCoverage(data, all, ""), all);
  expect(plans.owned).toHaveLength(0);
  expect(plans.targets).toHaveLength(1);
  expect(plans.targets[0]).toMatchObject({ entry: { stars: 6 }, gaps: 1, targetRank: 1 });
  expect(plans.targets[0].changes.map(c => c.before)).toEqual([1, 0]);
  const sixOnly = { ...hero, obtainable: ["6"] };
  const limited = indexCoverage(createRosterFilterIndex([copy(sixOnly, 6, 4)], [sixOnly, other]));
  const scope = { stars: 1, rank: 6 };
  const overview = rosterCoverage(limited, scope, "");
  expect(coveragePlans(limited, overview, scope)).toEqual({ owned: [], targets: [] });
  expect(overview.find(row => row.name === "Poison")?.alternatives).toHaveLength(0);
});

it("only suggests collecting a higher rarity if no owned copy can qualify", () => {
  const lower = indexCoverage(createRosterFilterIndex([copy(hero, 6, 4, true)], [hero, other]));
  const scope = { stars: 7, rank: 3 };
  const rows = rosterCoverage(lower, scope, "");
  const plans = coveragePlans(lower, rows, scope);
  expect(plans.owned).toEqual([]);
  expect(plans.targets).toHaveLength(1);
  expect(plans.targets[0]).toMatchObject({ entry: { stars: 7 }, targetRank: 3, gaps: 2 });
  expect(rows.find(r => r.name === category)?.alternatives[0].reason).toBe("7★ not owned · Needs awakening");
  expect(coveragePlans(lower, rosterCoverage(lower, all, ""), all).targets.map(p => p.entry.champion.name)).toEqual(["Beta"]);
});

it("prefers fewer upgrades when two copies cover the same checks", () => {
  const builds = indexCoverage(createRosterFilterIndex([copy(hero, 7, 1), copy(hero, 6, 2, true)], [hero]));
  const scope = { stars: 6, rank: 3 };
  const plans = coveragePlans(builds, rosterCoverage(builds, scope, ""), scope);
  expect(plans.owned.map(p => p.entry.id)).toEqual(["1-6"]);
});

it("shows the proposed changes and separates owned upgrades from collection targets", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = createRosterFilterIndex([copy(hero, 7, 2)], [hero, other]);
  const catalog = indexCoverage(roster);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams;
    const scope = { stars: Number(params.get("stars")), rank: Number(params.get("rank")) };
    return Response.json({ access: "unlocked", plans: coveragePlans(catalog, rosterCoverage(catalog, scope, ""), scope) });
  }));
  try {
    await act(async () => root.render(<RosterCoverage playerId="one" index={roster} />));
    const rank = host.querySelector<HTMLSelectElement>('[aria-label="Minimum rank"]')!;
    await act(async () => {
      rank.value = "3";
      rank.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.textContent).toContain("No champions meet both filters.");
    const trigger = host.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
    expect(trigger.textContent).toContain("Upgrade ideas");
    await act(async () => trigger.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Vigilance · Needs awakening");
    const preview = new URL(dialog.querySelector("a")!.href);
    expect(preview.pathname).toBe("/champions/alpha");
    expect(Object.fromEntries(preview.searchParams)).toMatchObject({ rarity: "7", rank: "3", sig: "1", tab: "abilities" });
    const targets = [...dialog.querySelectorAll("button")].find(b => b.textContent?.includes("To collect"))!;
    await act(async () => targets.click());
    expect(dialog.textContent).toContain("Beta");
    expect(dialog.textContent).toContain("2 gaps");
    expect(dialog.textContent).toContain("Target 6★ R3");
    expect(dialog.textContent).not.toContain("Vigilance");
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close suggestions"]')!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps the overview working during an outage and retries without showing a paywall", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const api = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ access: "locked" }));
  vi.stubGlobal("fetch", api);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RosterCoverage playerId="one" index={index} />));
    expect(host.textContent).toContain("checks covered");
    expect(host.querySelector('a[href="/support"]')).toBeNull();
    const retry = [...host.querySelectorAll("button")].find(b => b.textContent === "Retry")!;
    await act(async () => retry.click());
    expect(api).toHaveBeenCalledTimes(2);
    expect(host.querySelector('a[href="/support"]')).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

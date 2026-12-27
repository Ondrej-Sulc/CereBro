// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Champion } from "@/types/champion";
import { createRosterFilterIndex } from "@/lib/roster-filtering";
import { coveragePlans } from "@/lib/roster-coverage-plans";
import { counterOptions, indexCounters, matchingCounters } from "@/lib/roster-counters";
import { formatCoverage, indexCoverage, rosterCoverage } from "@/lib/roster-coverage";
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
// Keep the build tests on core checks. Each extra counter supplies just one check.
const counters = Array.from({ length: 4 }, (_, i) => [
  champion(10 + i, "Shield " + i, [bleed]),
  champion(20 + i, "Antidote " + i, [effect("Poison", "IMMUNITY")], ["6"]),
  champion(30 + i, "Tracker " + i, [effect("True Sense", "ABILITY", "", [category])]),
]).flat();
const threats = Array.from({ length: 10 }, (_, i) => champion(50 + i, "Threat " + i,
  ["Bleed", "Poison"].map(name => effect(name, "ABILITY", "Inflict, As a Defender"))));
const catalogChampions = [hero, other, ...counters, ...threats];
const index = createRosterFilterIndex([copy(hero, 7, 2), copy(hero, 6, 4, true)], catalogChampions);
const data = indexCoverage(index);

async function openReport(host: HTMLElement) {
  const report = [...host.querySelectorAll("button")].find(b => b.textContent === "Core coverage")!;
  await act(async () => report.click());
}

it("intersects owned builds before deduplicating rarities, including signature and resistance conditions", () => {
  const builds = indexCounters(data);
  const find = (label: string) => data.checks.find(c => c.label === label)!;
  const immune = find("Bleed immunity");
  const miss = find(category);
  const poison = find("Poison resistance");
  expect(matchingCounters(builds, all, [immune]).map(m => m.entry.stars)).toEqual([7]);
  const matches = matchingCounters(builds, all, [immune, miss, poison]);
  expect(matches.map(m => m.entry.stars)).toEqual([6]);
  expect(matches[0].sources.get(miss.key)).toMatchObject({ name: "Vigilance", signature: true });
  expect(matches[0].sources.get(poison.key)?.reduction).toBe("100% potency reduction");
  expect(matchingCounters(builds, { ...all, stars: 7 }, [immune, miss])).toEqual([]);
  expect(matchingCounters(builds, { ...all, rank: 5 }, [miss])).toEqual([]);
  expect(matchingCounters(builds, all, [immune, find("Poison immunity")])).toEqual([]);
  expect(counterOptions(data.checks, [immune], "bleed immune")).toEqual([]);
  expect(counterOptions(data.checks, [], "shock immune")).toEqual([]);
  expect(counterOptions(data.checks, [], "stun immune")).toEqual([]);
  expect(counterOptions(data.checks, [], "poison resistant")[0]).toBe(poison);
});

it("finds combined counters for free, previews remaining counts and recovers from zero matches", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const api = vi.fn();
  vi.stubGlobal("fetch", api);
  const press = async (label: string) => {
    const b = [...host.querySelectorAll("button")].find(el => (el.getAttribute("aria-label") ?? el.textContent) === label)!;
    await act(async () => b.click());
  };
  const search = async (term: string) => {
    const field = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, term);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<RosterCoverage playerId="one" index={index} />));
    await press("Add Bleed immunity, 1 match");
    expect(host.querySelector("a")?.textContent).toContain("7★");
    await search("miss");
    await press("Add Miss Counters, 1 match");
    const link = host.querySelector("a")!;
    expect(link.textContent).toContain("Vigilance · Signature ability");
    expect(new URL(link.href).searchParams.get("rarity")).toBe("6");
    const rarity = host.querySelector<HTMLSelectElement>('[aria-label="Minimum rarity"]')!;
    await act(async () => {
      rarity.value = "7";
      rarity.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.textContent).toContain("No exact matches");
    await press("Use all rarities and ranks 1 match");
    expect(host.querySelector("a")?.textContent).toContain("6★");
    await search("poison");
    await press("Add Poison immunity, 0 matches");
    expect(host.textContent).toContain("No exact matches");
    await press("Remove Poison immunity 1 match");
    expect(host.textContent).toContain("1 match");
    await press("Clear all");
    expect(host.textContent).toContain("Combine requirements");
    expect(api).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps unavailable, empty, partial and complete pools distinct when rounding percentages", () => {
  expect([null, 0, 1 / 235, 234 / 235, 1].map(formatCoverage)).toEqual(["N/A", "0%", "0.4%", ">99%", "100%"]);
});

it("measures each aspect against distinct eligible champions, even when only some copies qualify", () => {
  // Alpha owns two rarities and has duplicate Bleed links. Only the 6★ is awakened.
  const rows = rosterCoverage(data, all, "");
  expect(rows.find(row => row.name === "Bleed")).toMatchObject({ eligible: 6, coverage: 1 / 6 });
  expect(rows.find(row => row.name === category)).toMatchObject({ eligible: 5, coverage: 1 / 5 });
  expect(rows.find(row => row.name === "Poison")).toMatchObject({ eligible: 5, coverage: 0 });

  const seven = { stars: 7, rank: 1 };
  expect(rosterCoverage(data, seven, "Bleed immunity")[0]).toMatchObject({ eligible: 5, coverage: 1 / 5 });
  expect(rosterCoverage(data, seven, "Miss")[0]).toMatchObject({ eligible: 5, coverage: 0 });
  expect(rosterCoverage(data, { ...seven, rank: 3 }, "Bleed immunity")[0]).toMatchObject({ eligible: 5, coverage: 0 });
  expect(rosterCoverage(data, seven, "Poison immunity")[0]).toMatchObject({ eligible: 0, coverage: null });
});

it("keeps exact search hits first, then sorts by coverage, larger pools on ties and unavailable effects last", () => {
  const power = (...names: string[]) => names.map(name => effect(name ? "Power " + name : "Power"));
  const pool = [
    champion(1, "Alpha", power("", "Burn", "Drain", "Lock")),
    champion(2, "Beta", power("Drain", "Lock")),
    champion(3, "Gamma", power("Burn", "Drain", "Lock")),
    champion(4, "Delta", power("Drain", "Lock")),
    champion(5, "Epsilon", power("Drain")),
    champion(6, "Zeta", power("Steal"), ["6"]),
    champion(7, "Eta", power("Sting")),
  ];
  const catalog = indexCoverage(createRosterFilterIndex([copy(pool[0], 7, 1), copy(pool[1], 7, 1)], pool));
  const rows = rosterCoverage(catalog, { stars: 7, rank: 1 }, "power");
  expect(rows.map(row => [row.name, row.coverage])).toEqual([
    ["Power", 1], ["Power Sting", 0], ["Power Drain", 2 / 5],
    ["Power Lock", 2 / 4], ["Power Burn", 1 / 2], ["Power Steal", null],
  ]);
});

it("keeps a unique counter out of the score and plans even for a widely inflicted effect", () => {
  const solo = champion(90, "Specialist", [bleed, bleed, effect("Unique", "ABILITY", "", ["Rare utility"])]);
  const catalog = indexCoverage(createRosterFilterIndex([copy(solo, 6, 1), copy(solo, 7, 1)], [solo, ...threats]));
  const scope = { stars: 6, rank: 3 };
  expect(rosterCoverage(catalog, scope, "")).toEqual([]);
  const side = rosterCoverage(catalog, scope, "", "situational");
  expect(side.map(row => [row.name, row.eligible])).toEqual([["Bleed", 1], ["Rare utility", 1]]);
  const search = rosterCoverage(catalog, scope, "bleed immune");
  expect(search[0]).toMatchObject({ matches: [], relevance: "situational", eligible: 1, inflicters: 10 });
  expect(search[0].alternatives[0].entry.champion.name).toBe("Specialist");
  expect(coveragePlans(catalog, search, scope)).toEqual({ owned: [], targets: [] });
  expect(coveragePlans(catalog, side, scope)).toEqual({ owned: [], targets: [] });
});

it("counts distinct recorded inflicters, including defenders, independently of roster filters", () => {
  const noisy = champion(91, "Noise", [
    effect("Bleed", "ABILITY", "Gain"), effect("Bleed"), effect("Bleed", "ABILITY", "Synergy: Team — Inflict"),
    { ...effect("Bleed", "ABILITY", "Inflict"), synergyChampions: [{ champion: { name: "Team" } }] },
  ]);
  const attack = { ...effect("Bleed"), effectDirection: "INFLICT" };
  const ninth = champion(92, "Ninth", [attack, attack, effect("Bleed", "ABILITY", "Inflict")], ["5", "6"]);
  const pool = [hero, ...counters, ...threats.slice(0, 8), noisy, ninth, { ...threats[9], isPlayable: false }];
  const catalog = indexCoverage(createRosterFilterIndex([copy(ninth, 5, 1), copy(ninth, 6, 1)], pool));
  const seven = { stars: 7, rank: 3 };
  expect(rosterCoverage(catalog, seven, "Bleed immunity")[0]).toMatchObject({
    relevance: "situational", eligible: 5, inflicters: 9,
  });
  expect(rosterCoverage(data, seven, "").find(row => row.name === "Bleed")).toMatchObject({
    relevance: "core", eligible: 5, inflicters: 10,
  });
  // A single owned counter is still worth backing up if other builds are possible.
  expect(rosterCoverage(data, all, "").find(row => row.name === "Bleed")).toMatchObject({
    relevance: "core", eligible: 6, matches: [expect.anything()],
  });
});

it("recomputes eligibility when rarity or rank excludes otherwise obtainable counters", () => {
  const catalog = indexCoverage(createRosterFilterIndex([copy(hero, 7, 1)], [hero, other, ...counters.slice(0, 9), ...threats]));
  expect(rosterCoverage(catalog, all, "").find(row => row.name === "Bleed")?.eligible).toBe(5);
  for (const scope of [{ stars: 7, rank: 1 }, { stars: 1, rank: 6 }]) {
    expect(rosterCoverage(catalog, scope, "").some(row => row.name === "Bleed")).toBe(false);
    expect(rosterCoverage(catalog, scope, "bleed immune")[0].eligible).toBe(4);
  }
});

it("lets players inspect niche checks without a gap warning or an upgrade request", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  try {
    const roster = createRosterFilterIndex([copy(hero, 7, 2)], [hero, other]);
    await act(async () => root.render(<RosterCoverage playerId="one" index={roster} />));
    const focus = [...host.querySelectorAll("button")].find(button => button.textContent === "Situational")!;
    await act(async () => focus.click());
    const bleedRow = [...host.querySelectorAll("summary")].find(row => row.textContent?.includes("Bleed"))!;
    expect(bleedRow.textContent).toContain("1 / 2");
    expect(bleedRow.textContent).toContain("50%");
    expect(host.textContent).not.toContain("Gap");
    expect(host.textContent).not.toContain("checks covered");
    const poison = [...host.querySelectorAll("summary")].find(row => row.textContent?.includes("Poison"))!;
    expect(poison.textContent).toContain("0 / 1");
    expect(poison.textContent).toContain("0%");
    await act(async () => {
      poison.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain("Beta");
    expect(request).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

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
  expect(rows[0].alternatives.map(p => p.entry.champion.name)).toEqual(["Antidote 0", "Antidote 1", "Antidote 2", "Antidote 3", "Beta"]);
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
  const filter = createRosterFilterIndex([copy(extra, 7, 1), copy(npc, 7, 3)], [hero, extra, npc, ...counters, ...threats]);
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
    await openReport(host);
    expect(host.querySelector('a[href="/support"]')?.textContent).toContain("Upgrade ideas");
    expect(host.querySelector('[aria-haspopup="dialog"]')).toBeNull();
    const summary = (name: string) => [...host.querySelectorAll("summary")].find(row => row.textContent?.includes(name))?.textContent;
    expect(summary("Bleed")).toContain("1 / 6");
    expect(summary("Bleed")).toContain("17%");
    expect(summary("Poison")).toContain("0 / 5");
    expect(summary("Poison")).toContain("0%");
    const gaps = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Gaps"))!;
    expect(gaps.textContent).toContain("1");
    await act(async () => gaps.click());
    expect(host.querySelectorAll("summary")[0].textContent).toContain("Poison");
    expect(host.textContent).not.toContain("Bleed");
    await act(async () => {
      host.querySelector("summary")!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(host.querySelector('details a[href="/champions/beta?tab=abilities"]')).toBeTruthy();
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "poison");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.textContent).toContain("Poison resistance");
    expect(host.textContent).toContain("2 matching checks");
    expect(gaps.getAttribute("aria-pressed")).toBe("false");
    expect(summary("Poison resistance")).toContain("100%");
    const rarity = host.querySelector<HTMLSelectElement>('[aria-label="Minimum rarity"]')!;
    await act(async () => {
      rarity.value = "7";
      rarity.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(summary("Poison")).toContain("N/A");
    expect(gaps.querySelector("strong")?.textContent).toBe("0");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("compares achievable upgrades on one copy and counts each new check once", () => {
  const scope = { stars: 7, rank: 3 };
  const plans = coveragePlans(data, rosterCoverage(data, scope, ""), scope);
  expect(plans.targets).toHaveLength(8);
  expect(plans.targets.every(plan => plan.gaps === 1 && plan.entry.stars === 7)).toBe(true);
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
  expect(plans.targets).toHaveLength(13);
  expect(plans.targets[0]).toMatchObject({ entry: { stars: 6 }, gaps: 1, targetRank: 1 });
  expect(plans.targets[0].changes.map(c => c.before)).toEqual([1, 0]);
  const sixOnly = { ...hero, obtainable: ["6"] };
  const limited = indexCoverage(createRosterFilterIndex([copy(sixOnly, 6, 4)], [sixOnly, other]));
  const scope = { stars: 1, rank: 6 };
  const overview = rosterCoverage(limited, scope, "");
  expect(coveragePlans(limited, overview, scope)).toEqual({ owned: [], targets: [] });
  expect(overview).toHaveLength(0);
  expect(rosterCoverage(limited, scope, "Poison")[0].alternatives).toHaveLength(0);
});

it("only suggests collecting a higher rarity if no owned copy can qualify", () => {
  const lower = indexCoverage(createRosterFilterIndex([copy(hero, 6, 4, true)], catalogChampions));
  const scope = { stars: 7, rank: 3 };
  const rows = rosterCoverage(lower, scope, "");
  const plans = coveragePlans(lower, rows, scope);
  expect(plans.owned).toEqual([]);
  expect(plans.targets.filter(plan => plan.gaps === 2)).toHaveLength(1);
  expect(plans.targets[0]).toMatchObject({ entry: { stars: 7 }, targetRank: 3, gaps: 2 });
  expect(rows.find(r => r.name === category)?.alternatives[0].reason).toBe("7★ not owned · Needs awakening");
  const names = coveragePlans(lower, rosterCoverage(lower, all, ""), all).targets.map(p => p.entry.champion.name);
  expect(names).toContain("Beta");
  expect(names).not.toContain("Alpha");
});

it("prefers fewer upgrades when two copies cover the same checks", () => {
  const builds = indexCoverage(createRosterFilterIndex([copy(hero, 7, 1), copy(hero, 6, 2, true)], catalogChampions));
  const scope = { stars: 6, rank: 3 };
  const plans = coveragePlans(builds, rosterCoverage(builds, scope, ""), scope);
  expect(plans.owned.map(p => p.entry.id)).toEqual(["1-6"]);
});

it("shows the proposed changes and separates owned upgrades from collection targets", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = createRosterFilterIndex([copy(hero, 7, 2)], catalogChampions);
  const catalog = indexCoverage(roster);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams;
    const scope = { stars: Number(params.get("stars")), rank: Number(params.get("rank")) };
    return Response.json({ access: "unlocked", plans: coveragePlans(catalog, rosterCoverage(catalog, scope, ""), scope) });
  }));
  try {
    await act(async () => root.render(<RosterCoverage playerId="one" index={roster} />));
    await openReport(host);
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
    expect(dialog.querySelector("article")?.textContent).toMatch(/Bleed immunity.*0% to 17%.*1 \/ 6/);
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
    await openReport(host);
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

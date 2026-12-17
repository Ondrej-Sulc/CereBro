import type { Prisma } from "@prisma/client";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "./graph";
import { getPresetTitle } from "./guide-presets";
import { basePlanGuide, findPlanGuide, validateGuidePick } from "./guide-rules";
import { combinePlanGuides, loadPlanGuides } from "./guides";
import { resolveRoute, selectRouteTarget } from "./route";
import type { PlanSource } from "./route-types";

let source: PlanSource;
beforeAll(async () => {
  const id = "me_necropolis_quest";
  const map = (await loadQuestMap(id))!;
  source = projectQuestSource(findQuest(id)!, map);
});

// Synthetic database keys. Tests exercise lookup by exact category and name instead of assuming production IDs.
const tags = [
  { id: 76, name: "God", category: "Attributes" },
  { id: 33, name: "Cul's Worthy", category: "Organization" },
  { id: 25, name: "Carina's Challengers", category: "Carina's Challenges" },
  { id: 99, name: "Deathless", category: "Organization" },
  { id: 63, name: "10 Year Challenge", category: "Carina's Challenges" },
  { id: 88, name: "Dimensional Being", category: "Attributes" },
];
function database(rows = tags) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const findFirst = vi.fn();
  const db = { tag: { findMany }, questPlan: { findFirst } } as unknown as Prisma.TransactionClient;
  return { db, findMany, findFirst };
}

// Challenge text and 7★ team were independently checked against the supplied official images:
// https://us.v-cdn.net/6029252/uploads/editor/rt/4z8xgf3hokvh.jpg
// https://us.v-cdn.net/6029252/uploads/editor/4n/w1am531y3gm2.jpg
// https://us.v-cdn.net/6029252/uploads/editor/sw/8ewtxq8tyihb.png
// The released quest-objectives seed supplies tag categories and an optional Titania → Guardian route.
// The native graph and champion blueprints verify the placements and IDs locally. No network is used.
describe("built-in Necropolis challenges", () => {
  it("uses the reviewed Explorer layout and looks up the six rule tags without any authored plan", async () => {
    const { db, findMany, findFirst } = database();
    const [base, ...guides] = await loadPlanGuides(source, { db });
    expect(base).toEqual(basePlanGuide(source));
    expect(findFirst).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledOnce();
    expect(findMany.mock.calls[0][0]).toEqual({
      where: { OR: expect.arrayContaining(tags.map(({ category, name }) => ({ category, name }))) },
      select: { id: true, name: true, category: true },
    });
    expect(guides.map(g => g.scopeKey)).toEqual([
      "preset:masterful-mutants", "preset:deathless", "preset:worthy-gods", "preset:carinas-challengers",
      "preset:ten-year-challenge", "preset:out-of-this-world",
    ]);
    for (const guide of guides) {
      expect(getPresetTitle(guide.scopeKey)).toBe(guide.title);
      expect(guide).toMatchObject({ demo: false, teamLimit: 5, encounters: {} });
      if (guide.rules.required) expect(guide.recommendations).toEqual([]);
      expect(guide.imageUrl).toBeNull();
    }
    expect(guides.map(g => g.shortTitle)).toEqual(["Mutants", "Deathless", "Gods", "Carina", "10 Year", "Dimensional"]);
    for (const key of ["base", "objective:deathless", "preset:constructor", "deathless"]) {
      expect(getPresetTitle(key)).toBeNull();
    }
  });

  it("enforces just the short objectives' two map choices and finish while leaving full runs free to choose", async () => {
    const guides = await loadPlanGuides(source, database());
    for (const [slug, start, checkpoint, finish] of [
      ["masterful-mutants", "ex_sauron", "ex_americachavez", "ex_psychoman"],
      ["worthy-gods", "ex_titania", "ex_omegasentinel", "ex_psychoman"],
      ["carinas-challengers", "ex_jubilee", "ex_diablo", "ex_sunspot"],
      ["out-of-this-world", "ex_odin", "ex_shangchi", "ex_sunspot"],
    ]) {
      const { rules } = findPlanGuide(guides, "preset:" + slug)!;
      expect(Object.keys(rules.required!)).toHaveLength(2);
      const route = resolveRoute(source, { rules });
      expect(route.encounters).toHaveLength(7);
      expect(route.encounters[0].gameId).toBe(start);
      expect(route.encounters[2].gameId).toBe(checkpoint);
      expect(route.encounters.at(-1)?.gameId).toBe(finish);
      expect(route.encounters.at(-1)?.id).toBe(rules.endEncounterId);
      expect(() => selectRouteTarget(source, { rules }, { node: source.end })).toThrow();
      const other = start === "ex_sauron" ? "ex_titania" : "ex_sauron";
      const otherFight = source.encounters.find(e => e.gameId === other)!;
      expect(() => selectRouteTarget(source, { rules }, { encounterId: otherFight.id })).toThrow();
    }
    for (const key of ["base", "preset:ten-year-challenge", "preset:deathless"]) {
      const { rules } = findPlanGuide(guides, key)!;
      expect(rules.required).toBeUndefined();
      for (const { choices } of source.examples) {
        const route = resolveRoute(source, { rules, choices, strict: true });
        expect(route.encounters).toHaveLength(15);
        expect(route.encounters.at(-1)?.gameId).toBe("grandmaster_blackorder");
      }
    }
  });

  it("offers the reviewed full route without preventing either side or a different second section", async () => {
    const guides = await loadPlanGuides(source, database());
    for (const key of ["preset:deathless", "preset:ten-year-challenge"]) {
      const { rules, recommendations } = findPlanGuide(guides, key)!;
      const suggested = resolveRoute(source, { rules });
      expect([suggested.encounters[0].gameId, suggested.encounters[7].gameId]).toEqual(["ex_titania", "ex_guardian"]);
      expect(recommendations).toEqual([expect.objectContaining({ slug: "titania-guardian", choices: suggested.choices })]);
      const right = selectRouteTarget(source, { rules, choices: suggested.choices }, { from: "27,26", to: "28,27" });
      expect(right.encounters[6].gameId).toBe("ex_sunspot");
      const left = selectRouteTarget(source, { rules, choices: right.choices }, { from: "27,26", to: "26,27" });
      expect(left.encounters[6].gameId).toBe("ex_psychoman");
      const other = selectRouteTarget(source, { rules, choices: left.choices }, { from: "24,23", to: "23,23" });
      expect(other.encounters[7].gameId).toBe("ex_silversurfer");
    }
  });

  it("requires all five exact seven-star Deathless champions for the objective but permits planning one at a time", async () => {
    const guide = findPlanGuide(await loadPlanGuides(source, database()), "preset:deathless")!;
    const file = new URL("../../../../src/data/game-ascension/catalog.json", import.meta.url);
    type Blueprint = { name: string; rarity: number; gameId: string };
    const catalog: { blueprints: Blueprint[] } = JSON.parse(readFileSync(file, "utf8"));
    const sevenStars = catalog.blueprints.filter(b => b.rarity === 7 && b.name.endsWith(" (DEATHLESS)"));
    expect(guide.title).toBe("Deathless Disciple");
    expect(guide.requiredTeam?.stars).toBe(7);
    expect(guide.requiredTeam?.members).toHaveLength(5);
    expect(guide.requiredTeam!.members.map(m => m.gameId).sort()).toEqual(sevenStars.map(b => b.gameId).sort());
    for (const role of ["counter", "prefight", "synergy"] as const) {
      for (const isUnowned of [false, true]) {
        function pick(gameId: string | null, stars = 7) {
          return validateGuidePick(guide, {
            championId: 1, stars, isUnowned, champion: {
              id: 1, gameId, class: "TECH", tags: [tags[3]], obtainable: ["6", "7"],
            },
          }, null, role).valid;
        }
        for (const { gameId } of sevenStars) {
          expect(pick(gameId)).toBe(true);
          expect(pick(gameId, 6)).toBe(false);
        }
        expect(pick("guillotine")).toBe(false);
        expect(pick(null)).toBe(false);
      }
    }
  });

  it("checks owned and hypothetical picks equally, including either God or Cul's Worthy and seven-star Deathless", async () => {
    const guides = await loadPlanGuides(source, database());
    for (const isUnowned of [false, true]) {
      function allowed(slug: string, index?: number, stars = 7, cls: "MUTANT" | "TECH" = "TECH") {
        const guide = findPlanGuide(guides, "preset:" + slug)!;
        return validateGuidePick(guide, {
          championId: 1, stars, isUnowned, champion: {
            id: 1, gameId: "guillotine_nameless", class: cls, obtainable: ["6", "7"],
            tags: index === undefined ? [] : [tags[index]],
          },
        }).valid;
      }
      expect(allowed("masterful-mutants", undefined, 6, "MUTANT")).toBe(true);
      expect(allowed("masterful-mutants", 0)).toBe(false);
      expect(allowed("worthy-gods", 0)).toBe(true);
      expect(allowed("worthy-gods", 1)).toBe(true);
      expect(allowed("worthy-gods", 2)).toBe(false);
      expect(allowed("deathless", 3, 6)).toBe(false);
      expect(allowed("deathless", 3)).toBe(true);
      expect(allowed("deathless")).toBe(false);
      for (const [i, slug] of [[2, "carinas-challengers"], [4, "ten-year-challenge"], [5, "out-of-this-world"]] as const) {
        expect(allowed(slug, i)).toBe(true);
        expect(allowed(slug, 3)).toBe(false);
      }
    }
  });

  it("does not grant a broader challenge when a tag is missing, ambiguous or in a different category", async () => {
    const damaged = [...tags.slice(1), { ...tags[0], category: "Other" }, { ...tags[3], id: 100 }];
    const guides = await loadPlanGuides(source, database(damaged));
    expect(findPlanGuide(guides, "preset:worthy-gods")).toBeNull();
    expect(findPlanGuide(guides, "preset:deathless")).toBeNull();
    expect(findPlanGuide(guides, "preset:masterful-mutants")).toBeTruthy();
    expect(guides).toHaveLength(5);
  });

  it("keeps every saved scope resolvable while only hiding a genuinely equivalent built-in card", async () => {
    const [base, ...presets] = await loadPlanGuides(source, database());
    const gods = findPlanGuide(presets, "preset:worthy-gods")!;
    const published = structuredClone(gods);
    published.scopeKey = "objective:immutable";
    published.restrictions.objective!.requiredTags!.reverse();
    published.encounters = { [source.encounters[0].id]: {
      headline: null, tips: "Example", counterIds: [], videos: [], restrictions: { requiredClasses: [], minStarLevel: null },
    } };
    const combined = combinePlanGuides([base, published], presets);
    expect(combined.filter(g => !g.hiddenFromPicker)).toHaveLength(7);
    expect(findPlanGuide(combined, gods.scopeKey)?.hiddenFromPicker).toBe(true);
    expect(findPlanGuide(combined, published.scopeKey)).toEqual(published);
    expect(gods.hiddenFromPicker).toBeUndefined();
    const deathless = findPlanGuide(presets, "preset:deathless")!;
    for (const alternate of [
      { ...published, teamLimit: 3 },
      { ...published, rules: {} },
      { ...published, restrictions: { objective: { requiredTagMode: "ALL" as const, requiredTags: gods.restrictions.objective!.requiredTags } } },
      { ...published, encounters: { fight: { ...Object.values(published.encounters)[0], restrictions: { minStarLevel: 7 } } } },
      { ...deathless, scopeKey: published.scopeKey, requiredTeam: undefined },
    ]) {
      const different = combinePlanGuides([base, alternate], presets);
      expect(different.filter(g => !g.hiddenFromPicker)).toHaveLength(8);
      expect(findPlanGuide(different, published.scopeKey)?.shortTitle).toMatch(/Guide/);
    }
  });

  it("does not trust a similar name, stale graph version, wrong endpoints or moved opening fights", async () => {
    for (const changed of [
      { ...source, key: "quest:other" }, { ...source, version: "other" },
      { ...source, teamLimit: null },
      { ...source, encounters: source.encounters.filter(e => e.gameId !== "ex_psychoman") },
      { ...source, encounters: source.encounters.map(e => e.gameId === "ex_jubilee" ? { ...e, gameId: null } : e) },
    ]) {
      const { db, findMany } = database();
      expect(await loadPlanGuides(changed, { db })).toEqual([basePlanGuide(changed)]);
      expect(findMany).not.toHaveBeenCalled();
    }
  });
});

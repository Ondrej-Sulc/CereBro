import { describe, expect, it } from "vitest";
import { findQuest, loadQuestMap } from "@cerebro/core/data/game-quests";
import { loadQuestSpawnRegions } from "@cerebro/core/data/game-quests/spawn-regions";
import { projectQuestSource } from "./graph";
import { reviewedGuideAdvice } from "./guide-advice-bindings";
import { guideHref } from "./guide-href";
import { resolveRoute } from "./route";

const pairs = ["hero", "villain"];
const cases = [
  { id: "me_pain2024_fin_ques2", count: 25, slugs: pairs },
  { id: "realm3", count: 20, slugs: pairs },
  { id: "me_crucible_ch02_q02", count: 64, slugs: [undefined] },
  { id: "me_grandmastergauntlet_2", count: 21, slugs: pairs },
  { id: "me_wheelfate2025_1", count: 13, slugs: [undefined] },
  { id: "me_wheelfate2025_2", count: 13, slugs: [undefined] },
  { id: "me_wheelfate2025_3", count: 13, slugs: [undefined] },
];

describe("reviewed Classic guide placements", () => {
  it("uses a single public address per definition and keeps the shorter variants separate", () => {
    const addresses = reviewedGuideAdvice.map(entry => guideHref(entry.questPlanId));
    expect(addresses.every(Boolean)).toBe(true);
    expect(new Set(addresses).size).toBe(addresses.length);
    expect(guideHref("unknown")).toBeNull();
    expect(reviewedGuideAdvice.some(entry => entry.sourceKey === "quest:me_pain2024_fin_quest")).toBe(false);
    expect(reviewedGuideAdvice.some(entry => entry.sourceKey === "quest:me_crucible_ch02_q01")).toBe(false);
  });

  it.each(cases)("opens the audited encounter sequence on $id", async ({ id, count, slugs }) => {
    const quest = findQuest(id);
    const map = await loadQuestMap(id);
    if (!quest || !map) throw new Error("Missing registered quest");
    const source = projectQuestSource(quest, map, {}, await loadQuestSpawnRegions(map));
    const entries = reviewedGuideAdvice.filter(entry => entry.sourceKey === source.key);
    expect(entries.map(entry => entry.slug)).toEqual(slugs);
    const pathIndex = id === "realm3" ? 13 : undefined;
    const route = resolveRoute(source, { pathIndex });
    expect(route.encounters).toHaveLength(count);

    for (const entry of entries) {
      expect(entry.sourceVersion).toBe(source.version);
      expect(entry.definitionDigest).toMatch(/^[a-f0-9]{64}$/);
      expect(entry.pathIndex).toBe(pathIndex);
      const location = new URL(guideHref(entry.questPlanId)!, "https://example.test");
      expect(location.pathname).toBe("/quests/" + id);
      expect(Object.fromEntries(location.searchParams)).toEqual({
        plan: "1",
        ...(pathIndex !== undefined && { path: String(pathIndex) }),
        ...(entry.slug && { guide: entry.slug }),
      });

      // These ten flat definitions were reviewed in Classic sequence order.
      const placements = entry.scopes.base.placements;
      expect(Object.values(placements)).toEqual(route.encounters.map(fight => fight.id));
      const pins = Object.entries(entry.defenderPairs ?? {});
      const variants = route.encounters.filter(e =>
        e.kind === "region" || e.gameId === "emmafrost_legacy" || e.gameId === "thanos_boss_battle_end_blackorder");
      expect(pins.map(([old]) => placements[old])).toEqual(variants.map(e => e.id));
      for (const [index, [, [classic, native]]] of pins.entries()) {
        expect(native).toBe(variants[index].gameId);
        if (variants[index].kind === "region") {
          expect(id).toBe("realm3");
          expect(native).toBe("ex_" + classic);
        } else if (id === "me_crucible_ch02_q02") {
          expect([classic, native]).toEqual(["emmafrost", "emmafrost_legacy"]);
          expect(variants[index].id).toBe(route.encounters[55].id);
        } else {
          expect(id).toBe("me_grandmastergauntlet_2");
          expect([classic, native]).toEqual(["thanos_deathless_trophy", "thanos_boss_battle_end_blackorder"]);
          expect(variants[index].id).toBe(route.encounters[20].id);
        }
      }

      if (id === "realm3") {
        expect(pins).toHaveLength(19);
        const covered = new Set(Object.values(placements));
        const ordinaryRoute = resolveRoute(source).encounters;
        expect(ordinaryRoute.filter(fight => covered.has(fight.id))).toEqual(route.encounters.slice(-1));
      }
    }
  });
});

import { PrismaClient, type Prisma } from "@prisma/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { getRunChampions } from "../explorer-quest-runs/catalog";
import { checkedState, newShareToken } from "../explorer-quest-runs/records";
import { guide, objective, progress, source as map } from "../explorer-quest-runs/test-fixtures";
import { projectQuestSource } from "./graph";
import { adviceDefinitionDigest, adviceSelect, loadGuideAdvice, type AdviceBinding } from "./guide-advice";
import { findPlanGuide, validateGuidePick } from "./guide-rules";
import { loadBoundPlanGuides, loadPlanGuides, planGuideSelect } from "./guides";
import { legacyDefinitionDigest, type LegacyBindingEntry } from "./legacy-bindings";
import type { PlanSource } from "./route-types";

const connection = process.env.EXPLORER_GUIDE_TEST_DATABASE_URL;
const questId = "me_necropolis_quest";
let source: PlanSource;
let entries: LegacyBindingEntry[] = [];
const reviewed = vi.hoisted(() => [] as AdviceBinding[]);
vi.mock("./guide-advice-bindings", () => ({ reviewedGuideAdvice: reviewed }));

// Only replace the static registry. All graph checks, visibility filters, SQL and projections run normally.
vi.mock("./legacy-bindings", async original => {
  const real = await original<typeof import("./legacy-bindings")>();
  return {
    ...real,
    getLegacyBinding(target: PlanSource, registry = entries) {
      return real.getLegacyBinding(target, registry);
    },
  };
});

async function isolated(check: (tx: Prisma.TransactionClient) => Promise<void>) {
  const url = connection && URL.canParse(connection) ? new URL(connection) : null;
  if (!url || url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port ||
      url.pathname !== "/cerebro_test_explorer_guides" || url.search || url.hash) {
    throw new Error("Use a dedicated loopback cerebro_test_explorer_guides test database.");
  }
  const db = new PrismaClient({ datasourceUrl: url.href });
  const rollback = new Error("Rollback synthetic guide fixtures");
  try {
    await db.$transaction(async tx => {
      const [server] = await tx.$queryRaw<{ local: boolean }[]>`
        SELECT current_database() = 'cerebro_test_explorer_guides'
          AND inet_server_addr() = '127.0.0.1'::inet AS local`;
      expect(server.local).toBe(true);
      await check(tx);
      throw rollback;
    }, { timeout: 15_000 });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    entries = [];
    reviewed.length = 0;
    await db.$disconnect();
  }
}

describe.skipIf(!connection)("Explorer guide visibility and projections on PostgreSQL", () => {
  beforeAll(async () => {
    source = projectQuestSource(findQuest(questId)!, (await loadQuestMap(questId))!);
  });

  it("counts accounts across current shared runs and reviewed public variants without identifying anyone", async () => {
    await isolated(async tx => {
      const makeChampion = (name: string, isPlayable = true) => tx.champion.create({ data: {
        name, shortName: name, class: "TECH", isPlayable, images: {}, fullAbilities: {}, obtainable: ["6"], gameId: name,
      } });
      const first = await makeChampion("first");
      const other = await makeChampion("other");
      const npc = await makeChampion("repeated", false);
      const catalog = await getRunChampions(tx, null);
      const profiles = ["one", "one", "two", "three", "four", "five", "six"].map((user, i) =>
        ({ id: "profile-" + i, ingameName: "name-" + i, discordId: "account-" + user }));
      await tx.player.createMany({ data: profiles });

      for (const slug of ["hero", "villain"]) {
        const id = "original-" + slug;
        const quest = await tx.questPlan.create({ data: {
          id, title: slug, status: "VISIBLE", creatorId: profiles[2].id,
          encounters: { create: {
            id: id + "-fight", sequence: 1, defenderId: npc.id, tips: "Advice",
            recommendedChampions: { connect: [{ id: other.id }] },
          } },
        }, select: adviceSelect });
        reviewed.push({
          sourceKey: map.key, sourceVersion: map.version, questPlanId: id, slug,
          definitionDigest: adviceDefinitionDigest(quest), scopes: { base: { placements: { [id + "-fight"]: "a" } } },
        });
      }
      const classic = (person: number, slug: string, championId: number, isFeatured: boolean, scopeKey = "base") => {
        const questPlanId = "original-" + slug;
        return tx.playerQuestPlan.create({ data: {
          playerId: profiles[person].id, questPlanId, scopeKey, isFeatured,
          encounters: { create: {
            questEncounterId: questPlanId + "-fight", selectedChampionId: championId, selectedChampionStars: 6,
          } },
        } });
      };
      await classic(0, "hero", first.id, true);
      await classic(1, "villain", first.id, false);
      await classic(2, "villain", first.id, false);
      await classic(4, "villain", other.id, true);
      await classic(5, "villain", npc.id, true);
      await classic(6, "hero", other.id, true, "objective:private");
      const imported = await classic(5, "hero", other.id, true);

      const picks = (championId: number) => ({ counter: { championId, stars: 6 }, prefight: null, revivesUsed: 0 });
      const stateFor = (id: number) => checkedState(map, guide, {
        ...progress, selections: {
          a: { ...picks(id), prefight: { championId: id === first.id ? other.id : first.id, stars: 6 } },
          d: picks(other.id),
        },
      }, catalog);
      const state = stateFor(first.id);
      const share = (person: number, changes: Partial<Prisma.ExplorerQuestRunUncheckedCreateInput> = {}) =>
        tx.explorerQuestRun.create({ data: {
          playerId: profiles[person].id, scopeKey: "base", sourceKey: map.key, sourceRef: map.ref,
          sourceVersion: map.version, title: "private-name", state, shareToken: newShareToken("direct"), ...changes,
        } });
      await share(0);
      await share(1);
      await share(5, { importedFromId: imported.id, shareToken: newShareToken("legacy") });
      await share(6, { shareToken: null });
      await share(6, { sourceVersion: "stale" });
      await share(6, { sourceRef: { kind: "quest", questId: "other" } });
      await share(6, { sourceKey: "quest:other" });
      await share(6, { state: { ...state, ruleDigest: "0".repeat(64) } });
      await share(6, { state: { ...state, choices: { start: "right", right: "d" } } });
      await share(6, { state: { ...state, version: 99 } });
      await share(6, { state: { ...state, selections: { a: { counter: { championId: first.id, stars: 6 } } } } });
      await share(6, { state: { ...state, selections: { a: picks(first.id) }, inactiveChoices: null } });
      await share(6, { shareToken: "dr1-incomplete" });
      const load = () => loadGuideAdvice(map, [guide, objective], catalog, tx);
      const variants = async () => (await load())[0].advice!.map(v => v.counterStats);
      const hidden = { playerCount: null, picks: [] };
      expect(await variants()).toEqual([first, other].map(c => ({ a: { ...hidden, featuredIds: [c.id] } })));

      const shared = await share(3);
      const popular = { playerCount: 4, picks: [{ championId: first.id, playerCount: 3 }] };
      expect(await variants()).toEqual([first, other].map(c => ({ a: { ...popular, featuredIds: [c.id] } })));
      await share(3);
      await share(0, { state: stateFor(other.id) });
      await share(3, { state: stateFor(other.id) });
      const both = { ...popular, picks: [...popular.picks, { championId: other.id, playerCount: 3 }] };
      expect(await variants()).toEqual([first, other].map(c => ({ a: { ...both, featuredIds: [c.id] } })));
      expect(JSON.stringify(await load())).not.toMatch(/account-|profile-|original-|private-|name-|discord|dr1|lg1/);

      await tx.explorerQuestRun.updateMany({ where: { playerId: shared.playerId }, data: { shareToken: null } });
      expect(await variants()).toEqual([first, other].map(c => ({ a: { ...hidden, featuredIds: [c.id] } })));
      await tx.questPlan.update({ where: { id: "original-villain" }, data: { status: "ARCHIVED" } });
      expect(await variants()).toEqual([{ a: { ...hidden, featuredIds: [first.id] } }]);
      await tx.questEncounter.update({ where: { id: "original-hero-fight" }, data: { sequence: 2 } });
      expect(await load()).toEqual([guide, objective]);

      // The exact same occurrence and champion on another objective never changes the base fight totals.
      const scoped = checkedState(map, objective, {
        choices: { start: "right", right: "c" }, inactiveChoices: {}, selections: { c: picks(other.id) }, synergyChampionIds: [],
      }, catalog);
      const baseC = checkedState(map, guide, {
        choices: scoped.choices, inactiveChoices: {}, selections: { c: picks(first.id) }, synergyChampionIds: [],
      }, catalog);
      await share(4, { state: baseC });
      for (const person of [0, 3, 5]) await share(person, { scopeKey: objective.scopeKey, state: scoped });
      const [base, challenge] = await load();
      expect(base.counterStats).toBeUndefined();
      expect(challenge.counterStats).toEqual({ c: {
        playerCount: 3, picks: [{ championId: other.id, playerCount: 3 }], featuredIds: [],
      } });
      expect((await loadGuideAdvice(map, [guide], catalog, tx))[0].counterStats).toBeUndefined();
    });
  }, 20_000);

  it("includes only active Classic branches, honoring ordered defaults and excluding inactive featured picks", async () => {
    await isolated(async tx => {
      const createChampion = (name: string) => tx.champion.create({ data: {
        name, shortName: name, class: "TECH", isPlayable: true, images: {}, fullAbilities: {}, obtainable: ["6"], gameId: name,
      } });
      const defender = await createChampion("repeated");
      const other = await createChampion("other");
      const quest = await tx.questPlan.create({ data: {
        title: "Test", status: "VISIBLE", routeSections: { create: {
          id: "fork", order: 0, title: "Fork", paths: { create: [
            { id: "left-path", order: 2, title: "A" }, { id: "right-path", order: 1, title: "B" },
          ] },
        } },
      } });
      const questPlanId = quest.id;
      for (const [sequence, path] of ["left", "right"].entries()) {
        await tx.questEncounter.create({ data: {
          id: path, sequence, questPlanId, defenderId: defender.id, tips: path, routePathId: path + "-path",
        } });
      }
      const definition = await tx.questPlan.findUniqueOrThrow({ where: { id: questPlanId }, select: adviceSelect });
      reviewed.push({
        sourceKey: map.key, sourceVersion: map.version, questPlanId, definitionDigest: adviceDefinitionDigest(definition),
        scopes: { base: { placements: { left: "a", right: "b" } } },
      });
      for (let i = 0; i < 3; i++) {
        const player = await tx.player.create({ data: { discordId: "user-" + i, ingameName: "name-" + i } });
        await tx.playerQuestPlan.create({ data: {
          id: "plan-" + i, playerId: player.id, questPlanId, isFeatured: true,
          encounters: { create: [
            { questEncounterId: "left", selectedChampionId: defender.id },
            { questEncounterId: "right", selectedChampionId: other.id },
          ] },
        } });
      }
      const catalog = await getRunChampions(tx, null);
      const display = async () => (await loadGuideAdvice(map, [guide], catalog, tx))[0].advice![0].counterStats;
      expect(await display()).toEqual({ b: {
        playerCount: 3, picks: [{ championId: other.id, playerCount: 3 }], featuredIds: [other.id],
      } });
      await tx.playerQuestRouteChoice.create({ data: {
        playerQuestPlanId: "plan-0", questRouteSectionId: "fork", questRoutePathId: "left-path",
      } });
      expect(await display()).toEqual({
        a: { playerCount: null, picks: [], featuredIds: [defender.id] },
        b: { playerCount: null, picks: [], featuredIds: [other.id] },
      });
    });
  }, 20_000);

  it("uses only current server tags and removes the affected scopes if tag definitions are unavailable", async () => {
    await isolated(async tx => {
      const names = [
        ["Deathless", "Organization"], ["God", "Attributes"], ["Cul's Worthy", "Organization"],
        ["Carina's Challengers", "Carina's Challenges"], ["10 Year Challenge", "Carina's Challenges"],
        ["Dimensional Being", "Attributes"], ["God", "Other"],
      ];
      await tx.tag.createMany({ data: names.map(([name, category]) => ({ name, category })) });
      const guides = await loadPlanGuides(source, { db: tx });
      expect(guides).toHaveLength(7);
      const gods = findPlanGuide(guides, "preset:worthy-gods")!;
      for (const tag of await tx.tag.findMany({ where: { name: "God" } })) {
        const pick = { championId: 1, stars: 7, champion: { id: 1, class: "TECH" as const, tags: [tag] } };
        expect(validateGuidePick(gods, pick).valid).toBe(tag.category === "Attributes");
      }
      await tx.tag.updateMany({ where: { name: "God", category: "Attributes" }, data: { category: "Retired" } });
      const changed = await loadPlanGuides(source, { db: tx });
      expect(changed).toHaveLength(6);
      expect(findPlanGuide(changed, gods.scopeKey)).toBeNull();
      expect(findPlanGuide(changed, "preset:deathless")?.requiredTeam?.members).toHaveLength(5);
    });
  }, 20_000);

  it("shows a sparse public guide to guests without importing classic gameplay or exposing account data", async () => {
    await isolated(async tx => {
      const owner = await tx.player.create({ data: {
        id: "private-profile", discordId: "987654321012345678", ingameName: "Private account", isBotAdmin: true,
      } });
      const createChampion = (name: string, isPlayable: boolean) => tx.champion.create({ data: {
        name, shortName: name, class: "TECH", isPlayable, images: {}, fullAbilities: {}, obtainable: ["7"], gameId: name,
      } });
      const defender = await createChampion("grandmaster_blackorder", false);
      const counter = await createChampion("example", true);
      const quest = await tx.questPlan.create({ data: {
        id: "original-plan", creatorId: owner.id, title: "Test | #Hero", status: "DRAFT",
        teamLimit: null, requiredClasses: ["MUTANT"],
        encounters: { create: {
          id: "original-boss", sequence: 10, defenderId: defender.id, requiredClasses: ["SCIENCE"],
          difficulty: "EASY", tips: "Initial", recommendedTags: ["Slow"],
          recommendedChampions: { connect: [{ id: counter.id }, { id: defender.id }] },
          videos: { create: { playerId: owner.id, videoUrl: "https://youtu.be/abcd1234XYZ?t=45&user=" + owner.discordId } },
        } },
      }, select: adviceSelect });
      const placement = source.encounters.find(e => e.gameId === defender.gameId)!.id;
      reviewed.push({
        sourceKey: source.key, sourceVersion: source.version, questPlanId: quest.id,
        definitionDigest: adviceDefinitionDigest(quest), scopes: { base: { placements: { "original-boss": placement } } },
      });
      const catalog = await getRunChampions(tx, null);
      const guides = await loadPlanGuides(source, { db: tx });
      const display = () => loadGuideAdvice(source, guides, catalog, tx);
      expect(await display()).toEqual(guides);
      await tx.questPlan.update({ where: { id: quest.id }, data: { status: "VISIBLE" } });
      const [base] = await display();
      expect(base.teamLimit).toBe(5);
      expect(base.restrictions).toEqual(guides[0].restrictions);
      expect(base.encounters).toEqual({});
      expect(base.advice![0].restrictions?.requiredClasses).toEqual(["MUTANT"]);
      expect(base.advice![0].encounters[placement]).toEqual({
        headline: null, tips: "Initial", difficulty: "EASY", counterIds: [counter.id],
        restrictions: expect.objectContaining({ requiredClasses: ["SCIENCE"] }),
        recommendedTags: ["Slow"], videos: [{ url: "https://www.youtube.com/watch?v=abcd1234XYZ&t=45s" }],
      });
      expect(JSON.stringify(base)).not.toMatch(/987654321012345678|original-|Private|private-profile|discord|isBotAdmin/);
      expect(await loadPlanGuides(source, { db: tx })).toEqual(guides);
      await tx.questEncounter.update({ where: { id: "original-boss" }, data: { tips: "Updated" } });
      expect((await display())[0].advice![0].encounters[placement].tips).toBe("Updated");
      await tx.questPlan.update({ where: { id: quest.id }, data: { status: "ARCHIVED" } });
      expect(await display()).toEqual(guides);
      expect(await tx.explorerQuestRun.count()).toBe(0);
    });
  }, 20_000);

  it("uses the supplied transaction for the real reviewed overlay and keeps drafts, accounts and stale IDs out", async () => {
    await isolated(async tx => {
      const privateId = "987654321012345678";
      const avatar = "https://cdn.discordapp.com/avatars/" + privateId + "/fixture.png";
      const player = await tx.player.create({ data: {
        id: "private-player", discordId: privateId, ingameName: "Private account", isBotAdmin: true,
      } });
      const [base, special, npc] = await Promise.all(["Base", "Special", "NPC"].map(name => tx.champion.create({
        data: { name, shortName: name, class: "TECH", isPlayable: name !== "NPC", images: {}, fullAbilities: {}, obtainable: ["7"] },
      })));
      const questPlanId = "legacy-plan";
      const quest = await tx.questPlan.create({ data: {
        id: questPlanId, title: "Private internal title", bannerUrl: avatar, creatorId: player.id,
        videoUrl: "https://youtu.be/abcd1234XYZ?user=" + privateId,
        status: "DRAFT", teamLimit: 9, requiredClasses: [],
        routeSections: { create: {
          id: "legacy-fork", order: 0, title: "Example", paths: { create: [
            { id: "legacy-left", title: "Left", order: 0 }, { id: "legacy-right", title: "Right", order: 1 },
          ] },
        } },
        encounters: { create: {
          id: "legacy-fight", sequence: 1, tips: "# Heading\nLocal example", requiredClasses: [],
          recommendedTags: ["Slow", " Slow ", privateId, avatar, "Bleed immune"],
          defenderId: npc.id, videoUrl: avatar, videos: { create: {
            playerId: player.id, videoUrl: "https://youtu.be/abcd1234XYZ?user=" + privateId,
          } },
          recommendedChampions: { connect: [{ id: base.id }, { id: npc.id }] },
        } },
      }, select: planGuideSelect });
      const choice = { questRouteSectionId: "legacy-fork", questRoutePathId: "legacy-right" };
      for (const [order, id] of ["visible", "hidden"].entries()) {
        await tx.questObjective.create({ data: {
          id, title: id, order, questPlanId, slug: id, imageUrl: avatar, requiredClasses: [], isVisible: id === "visible",
          endpointEncounterId: "legacy-fight", routeChoices: { create: { ...choice, isLocked: true } },
          routeRecommendations: { create: { title: "Right", slug: "right", order: 1, choices: { create: choice } } },
          encounterRecommendationSets: { create: { questEncounterId: "legacy-fight", champions: { create: [
            { championId: special.id, order: 2 }, { championId: npc.id, order: 1 },
          ] } } },
        } });
      }
      const placement = source.encounters.find(e => e.gameId === "grandmaster_blackorder")!.id;
      const binding = {
        schemaVersion: 1 as const, questPlanId, sourceKey: source.key, sourceVersion: source.version,
        definitionDigest: legacyDefinitionDigest(quest), encounters: { "legacy-fight": placement },
        paths: { "legacy-fork": { "legacy-left": { "27,26": "26,27" }, "legacy-right": { "27,26": "28,27" } } },
      };
      entries = [{ ref: source.ref, binding }];
      const load = () => loadPlanGuides(source, { db: tx });
      const bound = () => loadBoundPlanGuides(source, binding, tx);
      const standalone = await load();
      expect(await bound()).toBeNull();
      expect(standalone.map(g => g.scopeKey)).toEqual(["base", "preset:masterful-mutants"]);
      await tx.questPlan.update({ where: { id: questPlanId }, data: { status: "VISIBLE" } });
      const published = await load();
      expect(published.map(g => g.scopeKey)).toEqual(["base", "objective:visible", "preset:masterful-mutants"]);
      expect(await bound()).toEqual(published.slice(0, 2));
      expect(JSON.stringify(published)).not.toMatch(new RegExp(privateId + "|discord|Private|private-player|legacy-|hidden|isBotAdmin"));
      expect(published[0].teamLimit).toBe(5);
      expect(published[0].videoUrl).toBe("https://www.youtube.com/watch?v=abcd1234XYZ");
      expect(published[1].videoUrl).toEqual(published[0].videoUrl);
      expect(published[0].encounters[placement]).toMatchObject({
        headline: "Heading", tips: "Local example", counterIds: [base.id], recommendedTags: ["Slow", "Bleed immune"],
        videos: [{ url: "https://www.youtube.com/watch?v=abcd1234XYZ" }],
      });
      expect(published[1].encounters[placement].counterIds).toEqual([special.id]);
      expect(published[1].rules).toEqual({
        required: { "27,26": "28,27" }, recommended: { "27,26": "28,27" }, endEncounterId: placement,
      });
      await tx.questPlan.update({ where: { id: questPlanId }, data: { teamLimit: null } });
      expect(await load()).toEqual(standalone);
      expect(await bound()).toBeNull();
      await tx.questPlan.update({ where: { id: questPlanId }, data: { teamLimit: 5 } });
      expect(await load()).toEqual(published);
      await tx.questPlan.update({ where: { id: questPlanId }, data: { status: "ARCHIVED" } });
      expect(await load()).toEqual(standalone);
      expect(await bound()).toBeNull();
      await tx.questPlan.update({ where: { id: questPlanId }, data: { status: "VISIBLE" } });
      await tx.questEncounter.update({ where: { id: "legacy-fight" }, data: { defenderId: null } });
      expect(await load()).toEqual(standalone);
      expect(await bound()).toBeNull();
    });
  }, 20_000);
});

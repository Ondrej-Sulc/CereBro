import { describe, expect, it, vi } from "vitest";
import { ChampionClass } from "@prisma/client";
import { applyPlayerQuestPlanningMutation, ensureShareablePlayerQuestPlan, type QuestPlanningMutationInput } from "./quest-planning-mutation";
import { prisma } from "./prisma";

const actor = { id: "player-1", discordId: "account" };
const scope = { profileId: actor.id, scopeKey: "base", objectiveSlug: null, savedPlanId: "player-plan-1" };

function createMutationDb(overrides: Record<string, unknown> = {}, existing = true) {
  const db = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      if (strings.join("").includes('"PlayerQuestPlan"')) return existing ? [{ id: "player-plan-1" }] : [];
      return [{ id: "player-1" }];
    }),
    botUser: { findUnique: vi.fn().mockResolvedValue({ activeProfileId: actor.id }) },
    player: { findFirst: vi.fn().mockResolvedValue({ id: actor.id }) },
    questPlan: {
      findUnique: vi.fn().mockResolvedValue({
        id: "quest-1",
        status: "VISIBLE",
        teamLimit: 3,
        minStarLevel: null,
        maxStarLevel: null,
        requiredClasses: [],
        requiredTags: [],
        encounters: [{ id: "encounter-1", routePathId: null, sequence: 1 }],
        routeSections: [],
      }),
    },
    questEncounter: {
      findUnique: vi.fn().mockResolvedValue({
        id: "encounter-1",
        questPlanId: "quest-1",
        requiredTags: [],
      }),
    },
    playerQuestPlan: {
      create: vi.fn().mockResolvedValue({ id: "player-plan-1" }),
      findUnique: vi.fn().mockResolvedValue({
        id: "player-plan-1",
        encounters: [],
        synergyChampions: [],
        routeChoices: [],
      }),
    },
    playerQuestEncounter: {
      upsert: vi.fn().mockResolvedValue({ id: "player-encounter-1" }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    playerQuestRouteChoice: {
      upsert: vi.fn().mockResolvedValue({ id: "route-choice-1" }),
    },
    playerQuestSynergyChampion: {
      upsert: vi.fn().mockResolvedValue({ id: "synergy-1" }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    roster: {
      findMany: vi.fn().mockResolvedValue([
        { id: "roster-1", championId: 1, stars: 7, rank: 2 },
      ]),
    },
    champion: {
      findUnique: vi.fn().mockResolvedValue({
        id: 1,
        class: ChampionClass.SCIENCE,
        tags: [],
        obtainable: ["6*", "7*"],
      }),
    },
    ...overrides,
  };

  return db as unknown as typeof prisma;
}

describe("Quest Planning Mutation", () => {
  it("applies a counter mutation behind one mutation interface", async () => {
    const db = createMutationDb();

    const result = await applyPlayerQuestPlanningMutation({
      db,
      actor, scope,
      mutation: {
        kind: "counter",
        questPlanId: "quest-1",
        questEncounterId: "encounter-1",
        championId: 1,
        championStars: 7,
      },
    });

    expect(result).toEqual({
      success: true,
      questPlanId: "quest-1",
      invalidateCounterStats: true,
    });
    expect(db.playerQuestEncounter.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        playerQuestPlanId: "player-plan-1",
        questEncounterId: "encounter-1",
        questPlanId: "quest-1",
        selectedChampionId: 1,
        selectedChampionStars: 7,
      }),
      update: { selectedChampionId: 1, selectedChampionStars: 7 },
    }));
  });

  it("cleans up an empty encounter row when a counter is cleared", async () => {
    const db = createMutationDb();

    await applyPlayerQuestPlanningMutation({
      db,
      actor, scope,
      mutation: {
        kind: "counter",
        questPlanId: "quest-1",
        questEncounterId: "encounter-1",
        championId: null,
        championStars: 7,
      },
    });

    expect(db.playerQuestEncounter.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ selectedChampionId: null, selectedChampionStars: null }),
    }));
    expect(db.playerQuestEncounter.deleteMany).toHaveBeenCalledWith({
      where: {
        playerQuestPlanId: "player-plan-1",
        questEncounterId: "encounter-1",
        selectedChampionId: null,
        selectedChampionStars: null,
        prefightChampionId: null,
        prefightChampionStars: null,
        revivesUsed: 0,
      },
    });
  });

  it("clears Unlimited Swaps prefight when counter changes", async () => {
    const db = createMutationDb({
      questPlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: "quest-1",
          status: "VISIBLE",
          teamLimit: null,
          minStarLevel: null,
          maxStarLevel: null,
          requiredClasses: [],
          requiredTags: [],
          encounters: [{ id: "encounter-1", routePathId: null, sequence: 1 }],
          routeSections: [],
        }),
      },
      playerQuestPlan: {
        upsert: vi.fn().mockResolvedValue({ id: "player-plan-1" }),
        findUnique: vi.fn().mockResolvedValue({
          id: "player-plan-1",
          encounters: [{
            questEncounterId: "encounter-1",
            selectedChampionId: 2,
            selectedChampionStars: 7,
            prefightChampionId: 2,
            prefightChampionStars: 7,
          }],
          synergyChampions: [],
          routeChoices: [],
        }),
      },
    });

    await applyPlayerQuestPlanningMutation({
      db,
      actor, scope,
      mutation: {
        kind: "counter",
        questPlanId: "quest-1",
        questEncounterId: "encounter-1",
        championId: 1,
        championStars: 7,
      },
    });

    expect(db.playerQuestEncounter.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: {
        selectedChampionId: 1,
        selectedChampionStars: 7,
        prefightChampionId: null,
        prefightChampionStars: null,
      },
    }));
  });

  it("rejects duplicate champion rarity in Unlimited Swaps", async () => {
    const db = createMutationDb({
      questPlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: "quest-1",
          status: "VISIBLE",
          teamLimit: null,
          minStarLevel: null,
          maxStarLevel: null,
          requiredClasses: [],
          requiredTags: [],
          encounters: [
            { id: "encounter-1", routePathId: null, sequence: 1 },
            { id: "encounter-2", routePathId: null, sequence: 2 },
          ],
          routeSections: [],
        }),
      },
      questEncounter: {
        findUnique: vi.fn().mockResolvedValue({
          id: "encounter-2",
          questPlanId: "quest-1",
          requiredTags: [],
        }),
      },
      playerQuestPlan: {
        upsert: vi.fn().mockResolvedValue({ id: "player-plan-1" }),
        findUnique: vi.fn().mockResolvedValue({
          id: "player-plan-1",
          encounters: [{
            questEncounterId: "encounter-1",
            selectedChampionId: 1,
            selectedChampionStars: 7,
            prefightChampionId: null,
            prefightChampionStars: null,
          }],
          synergyChampions: [],
          routeChoices: [],
        }),
      },
    });

    await expect(applyPlayerQuestPlanningMutation({
      db,
      actor, scope,
      mutation: {
        kind: "counter",
        questPlanId: "quest-1",
        questEncounterId: "encounter-2",
        championId: 1,
        championStars: 7,
      },
    })).rejects.toThrow(/already used/);
  });

  it("checks quest visibility before removing a synergy champion", async () => {
    const db = createMutationDb();

    const result = await applyPlayerQuestPlanningMutation({
      db,
      actor, scope,
      mutation: {
        kind: "synergy",
        questPlanId: "quest-1",
        championId: 1,
        isRemoving: true,
      },
    });

    expect(result).toEqual({ success: true, questPlanId: "quest-1" });
    expect(db.playerQuestSynergyChampion.deleteMany).toHaveBeenCalledWith({
      where: {
        playerQuestPlanId: "player-plan-1",
        championId: 1,
      },
    });
    expect(db.questPlan.findUnique).toHaveBeenCalledTimes(1);
  });

  it("creates separate player plans for objective scopes", async () => {
    const db = createMutationDb({
      questPlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: "quest-1",
          status: "VISIBLE",
          teamLimit: 3,
          minStarLevel: null,
          maxStarLevel: null,
          requiredClasses: [],
          requiredTags: [],
          objective: null,
          objectives: [{
            id: "objective-1",
            questPlanId: "quest-1",
            slug: "worthy-gods",
            title: "Worthy Gods",
            order: 1,
            isVisible: true,
            minStarLevel: null,
            maxStarLevel: null,
            requiredClasses: [],
            requiredTags: [{ id: 20, name: "God" }],
            requiredTagMode: "ANY",
            routeChoices: [],
          }],
          encounters: [{ id: "encounter-1", routePathId: null, sequence: 1 }],
          routeSections: [],
        }),
      },
      champion: {
        findUnique: vi.fn().mockResolvedValue({
          id: 1,
          class: ChampionClass.SCIENCE,
          tags: [{ id: 20, name: "God" }],
          obtainable: ["6*", "7*"],
        }),
      },
    }, false);

    await applyPlayerQuestPlanningMutation({
      db,
      actor,
      scope: { ...scope, savedPlanId: null, objectiveSlug: "worthy-gods", scopeKey: "objective:objective-1" },
      mutation: {
        kind: "counter",
        questPlanId: "quest-1",
        questEncounterId: "encounter-1",
        championId: 1,
        championStars: 7,
      },
    });

    expect(db.playerQuestPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        playerId: actor.id, questPlanId: "quest-1",
        scopeKey: "objective:objective-1",
        questObjectiveId: "objective-1",
      }),
    }));
  });
});

describe("legacy write guard", () => {
  const questPlanId = "quest-1";
  const mutations: QuestPlanningMutationInput[] = [
    { kind: "routeChoice", questPlanId, sectionId: "s", pathId: "p" },
    { kind: "counter", questPlanId, questEncounterId: "encounter-1", championId: 1 },
    { kind: "prefight", questPlanId, questEncounterId: "encounter-1", championId: null },
    { kind: "revives", questPlanId, questEncounterId: "encounter-1", revivesUsed: 0 },
    { kind: "synergy", questPlanId, championId: 1 },
    { kind: "synergy", questPlanId, championId: 1, isRemoving: true },
    { kind: "clearCounters", questPlanId },
  ];

  it.each(["DRAFT", "HIDDEN", "ARCHIVED"])("rejects all writes and sharing for %s", async status => {
    const db = createMutationDb({ questPlan: { findUnique: vi.fn().mockResolvedValue({ id: questPlanId, status }) } });
    for (const mutation of mutations) {
      await expect(applyPlayerQuestPlanningMutation({ db, actor, scope, mutation })).rejects.toThrow("Quest plan not found");
    }
    await expect(ensureShareablePlayerQuestPlan({ db, actor, scope }, questPlanId)).rejects.toThrow("Quest plan not found");
    expect(db.playerQuestPlan.findUnique).not.toHaveBeenCalled();
    expect(db.playerQuestSynergyChampion.deleteMany).not.toHaveBeenCalled();
    expect(db.playerQuestEncounter.updateMany).not.toHaveBeenCalled();
  });

  it("checks ownership, exact scope and the port after locking, for every mutation and sharing", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const db = createMutationDb({ playerQuestPlan: { findUnique } });
    for (const mutation of mutations) {
      await expect(applyPlayerQuestPlanningMutation({ db, actor, scope, mutation })).rejects.toThrow("unavailable");
    }
    await expect(ensureShareablePlayerQuestPlan({ db, actor, scope }, questPlanId)).rejects.toThrow("unavailable");
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: scope.savedPlanId, playerId: actor.id, questPlanId, scopeKey: "base", questObjectiveId: null, explorerRun: null,
      },
    }));
    expect(db.$transaction).toHaveBeenCalledTimes(mutations.length + 1);
    expect(db.playerQuestEncounter.updateMany).not.toHaveBeenCalled();
    expect(db.playerQuestSynergyChampion.deleteMany).not.toHaveBeenCalled();
  });

  it("fails closed on a switched profile, replaced row, empty slug or stale scope", async () => {
    const mutation = mutations.at(-1)!;
    for (const invalid of [null, { ...scope, profileId: "another" }, { ...scope, objectiveSlug: "" },
      { ...scope, scopeKey: "objective:wrong" }, { ...scope, savedPlanId: "" }, { ...scope, savedPlanId: "replaced" }]) {
      const db = createMutationDb();
      await expect(applyPlayerQuestPlanningMutation({ db, actor, scope: invalid, mutation })).rejects.toThrow();
      expect(db.playerQuestEncounter.updateMany).not.toHaveBeenCalled();
    }
    const db = createMutationDb({ player: { findFirst: vi.fn().mockResolvedValue({ id: "other" }) } });
    await expect(ensureShareablePlayerQuestPlan({ db, actor, scope }, questPlanId)).rejects.toThrow("current profile");
    expect(db.questPlan.findUnique).not.toHaveBeenCalled();
  });

  it("does not mint a base link for an objective tab or create a missing plan for a removal", async () => {
    const db = createMutationDb({}, false);
    await expect(ensureShareablePlayerQuestPlan({
      db, actor, scope: { ...scope, objectiveSlug: "challenge", scopeKey: "objective:challenge" },
    }, questPlanId)).rejects.toThrow("private");
    const emptyScope = { ...scope, savedPlanId: null };
    for (const mutation of mutations.slice(-2)) {
      await applyPlayerQuestPlanningMutation({ db, actor, scope: emptyScope, mutation });
    }
    expect(db.playerQuestPlan.create).not.toHaveBeenCalled();
    expect(db.playerQuestSynergyChampion.deleteMany).not.toHaveBeenCalled();
  });
});

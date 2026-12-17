import type { Player, Prisma } from "@prisma/client";
import { resolveActivePlayerIdForDiscord } from "@cerebro/core/utils/activeProfileResolver";
import { prisma } from "./prisma";
import { questObjectiveScopeKey } from "./quest-objectives";
import { decideQuestPlanningTransition } from "./quest-planning-transition";

type QuestPlanningMutationDb = Prisma.TransactionClient;
type Actor = Pick<Player, "id" | "discordId">;

/** Captured on the original page. Never retarget an open tab after a profile or objective change. */
export type LegacyWriteScope = {
  profileId: string;
  scopeKey: string;
  objectiveSlug: string | null;
  savedPlanId: string | null;
};

export type QuestPlanningMutationInput =
  | {
      kind: "routeChoice";
      questPlanId: string;
      sectionId: string;
      pathId: string;
    }
  | {
      kind: "counter";
      questPlanId: string;
      questEncounterId: string;
      championId: number | null;
      championStars?: number | null;
    }
  | {
      kind: "prefight";
      questPlanId: string;
      questEncounterId: string;
      championId: number | null;
      championStars?: number | null;
    }
  | {
      kind: "revives";
      questPlanId: string;
      questEncounterId: string;
      revivesUsed: number;
    }
  | {
      kind: "synergy";
      questPlanId: string;
      championId: number;
      isRemoving?: boolean;
    }
  | {
      kind: "clearCounters";
      questPlanId: string;
    };

export type QuestPlanningMutationResult = {
  success: true;
  questPlanId: string;
  invalidateCounterStats?: boolean;
};

type PlanningContext = {
  db: QuestPlanningMutationDb;
  playerId: string;
  playerPlan: { id: string };
  quest: NonNullable<Awaited<ReturnType<typeof loadQuestForPlanning>>>;
};

type MutationContext<K extends QuestPlanningMutationInput["kind"]> = PlanningContext & {
  mutation: Extract<QuestPlanningMutationInput, { kind: K }>;
};

type WriteRequest = {
  db?: typeof prisma;
  actor: Actor;
  scope: LegacyWriteScope | null;
};

async function withLegacyPlanWrite<T>(
  { db = prisma, actor, scope }: WriteRequest,
  questPlanId: string,
  write: (context: PlanningContext) => Promise<T>,
  ifMissing?: () => T,
): Promise<T> {
  if (!scope || scope.profileId !== actor.id || typeof questPlanId !== "string" || !questPlanId ||
      (scope.savedPlanId !== null && (typeof scope.savedPlanId !== "string" || !scope.savedPlanId)) ||
      (scope.objectiveSlug !== null && (typeof scope.objectiveSlug !== "string" || !scope.objectiveSlug.trim()))) {
    throw new Error("Reopen this quest for your current profile.");
  }

  return db.$transaction(async tx => {
    // Serialize first saves as well as existing ones. NO KEY UPDATE allows an
    // importer holding the plan row to check its Player foreign key concurrently.
    await tx.$queryRaw`SELECT id FROM "BotUser" WHERE "discordId" = ${actor.discordId} FOR SHARE`;
    const player = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Player" WHERE id = ${actor.id} AND "discordId" = ${actor.discordId} FOR NO KEY UPDATE`;
    if (!player.length || await resolveActivePlayerIdForDiscord(tx, actor.discordId) !== actor.id) {
      throw new Error("Reopen this quest for your current profile.");
    }

    await tx.$queryRaw`SELECT id FROM "QuestPlan" WHERE id = ${questPlanId} FOR SHARE`;
    if (scope.objectiveSlug !== null) {
      await tx.$queryRaw`SELECT id FROM "QuestObjective"
        WHERE "questPlanId" = ${questPlanId} AND slug = ${scope.objectiveSlug} FOR SHARE`;
    }
    const quest = await loadQuestForPlanning(tx, questPlanId, scope.objectiveSlug);
    if (!quest) throw new Error("Quest plan not found.");
    const questObjectiveId = quest.objective?.id ?? null;
    const scopeKey = questObjectiveScopeKey(questObjectiveId);
    if (scope.scopeKey !== scopeKey) throw new Error("Quest objective changed. Reopen this plan.");

    // Import takes the same lock before calculating its digest. Read the
    // relation in a new statement *after* waiting for any importer to commit.
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "PlayerQuestPlan" WHERE "playerId" = ${actor.id}
      AND "questPlanId" = ${questPlanId} AND "scopeKey" = ${scopeKey} FOR UPDATE`;
    if (scope.savedPlanId !== null && scope.savedPlanId !== locked?.id) {
      throw new Error("Quest plan changed. Reopen this plan.");
    }
    if (!locked && ifMissing) return ifMissing();

    const playerPlan = locked
      ? await tx.playerQuestPlan.findUnique({
          where: {
            id: locked.id, playerId: actor.id, questPlanId, scopeKey, questObjectiveId, explorerRun: null,
          },
          select: { id: true },
        })
      : await tx.playerQuestPlan.create({
          data: { playerId: actor.id, questPlanId, scopeKey, questObjectiveId },
          select: { id: true },
        });
    if (!playerPlan) throw new Error("Quest plan unavailable. Reopen it from My Plans.");
    return write({ db: tx, playerId: actor.id, playerPlan, quest });
  }, { isolationLevel: "ReadCommitted" });
}

export async function ensureShareablePlayerQuestPlan(request: WriteRequest, questPlanId: string) {
  if (request.scope?.scopeKey !== "base" || request.scope.objectiveSlug !== null) {
    throw new Error("This challenge is private.");
  }
  return withLegacyPlanWrite(request, questPlanId, async ({ playerPlan }) => playerPlan.id);
}

export async function applyPlayerQuestPlanningMutation({
  mutation,
  ...request
}: WriteRequest & { mutation: QuestPlanningMutationInput }): Promise<QuestPlanningMutationResult> {
  const { questPlanId } = mutation;
  const removing = mutation.kind === "clearCounters" || (mutation.kind === "synergy" && mutation.isRemoving);
  return withLegacyPlanWrite<QuestPlanningMutationResult>(request, questPlanId, async context => {
    switch (mutation.kind) {
      case "clearCounters": return clearQuestCounters(context);
      case "routeChoice": return applyRouteChoiceMutation({ ...context, mutation });
      case "revives": return applyRevivesMutation({ ...context, mutation });
      case "synergy": return applySynergyMutation({ ...context, mutation });
      default: return applyEncounterSelectionMutation({ ...context, mutation });
    }
  }, removing ? () => ({ success: true, questPlanId }) : undefined);
}

async function applyRouteChoiceMutation({
  db,
  playerPlan,
  quest,
  mutation,
}: MutationContext<"routeChoice">): Promise<QuestPlanningMutationResult> {
  const decision = decideQuestPlanningTransition({
    kind: "routeChoice",
    quest,
    plan: { encounters: [] },
    sectionId: mutation.sectionId,
    pathId: mutation.pathId,
  });
  if (!decision.valid) throw new Error(decision.reason);
  if (decision.intent.kind !== "routeChoice") throw new Error("Invalid route transition.");

  await db.playerQuestRouteChoice.upsert({
    where: {
      playerQuestPlanId_questRouteSectionId: {
        playerQuestPlanId: playerPlan.id,
        questRouteSectionId: decision.intent.sectionId,
      },
    },
    create: {
      playerQuestPlanId: playerPlan.id,
      questRouteSectionId: decision.intent.sectionId,
      questRoutePathId: decision.intent.pathId,
    },
    update: {
      questRoutePathId: decision.intent.pathId,
    },
  });

  return { success: true, questPlanId: mutation.questPlanId };
}

async function applyEncounterSelectionMutation({
  db,
  playerId,
  playerPlan,
  quest,
  mutation,
}: MutationContext<"counter" | "prefight">): Promise<QuestPlanningMutationResult> {
  const intent = await decideSelectionIntent({
    db,
    playerId,
    playerQuestPlanId: playerPlan.id,
    quest,
    questEncounterId: mutation.questEncounterId,
    championId: mutation.championId,
    championStars: mutation.championId === null ? null : mutation.championStars ?? null,
    field: mutation.kind === "counter" ? "selectedChampionId" : "prefightChampionId",
    kind: mutation.kind,
  });

  if (intent.kind !== mutation.kind) {
    throw new Error(`Invalid ${mutation.kind} transition.`);
  }

  await db.playerQuestEncounter.upsert({
    where: {
      playerQuestPlanId_questEncounterId: {
        playerQuestPlanId: playerPlan.id,
        questEncounterId: intent.questEncounterId,
      },
    },
    create: {
      playerQuestPlanId: playerPlan.id,
      questEncounterId: intent.questEncounterId,
      questPlanId: mutation.questPlanId,
      [mutation.kind === "counter" ? "selectedChampionId" : "prefightChampionId"]: intent.championId,
      [mutation.kind === "counter" ? "selectedChampionStars" : "prefightChampionStars"]: intent.championStars,
      ...(intent.clearPrefight ? {
        prefightChampionId: null,
        prefightChampionStars: null,
      } : {}),
    },
    update: {
      [mutation.kind === "counter" ? "selectedChampionId" : "prefightChampionId"]: intent.championId,
      [mutation.kind === "counter" ? "selectedChampionStars" : "prefightChampionStars"]: intent.championStars,
      ...(intent.clearPrefight ? {
        prefightChampionId: null,
        prefightChampionStars: null,
      } : {}),
    },
  });

  if (intent.championId === null) {
    await deleteEmptyQuestEncounterSelections(db, playerPlan.id, intent.questEncounterId);
  }

  return {
    success: true,
    questPlanId: mutation.questPlanId,
    invalidateCounterStats: mutation.kind === "counter",
  };
}

async function applyRevivesMutation({
  db,
  playerPlan,
  mutation,
}: MutationContext<"revives">): Promise<QuestPlanningMutationResult> {
  const transition = decideQuestPlanningTransition({
    kind: "revives",
    questEncounterId: mutation.questEncounterId,
    revivesUsed: mutation.revivesUsed,
  });
  if (!transition.valid) throw new Error(transition.reason);
  if (transition.intent.kind !== "revives") throw new Error("Invalid revives transition.");

  await assertEncounterBelongsToQuest(db, transition.intent.questEncounterId, mutation.questPlanId);

  await db.playerQuestEncounter.upsert({
    where: {
      playerQuestPlanId_questEncounterId: {
        playerQuestPlanId: playerPlan.id,
        questEncounterId: transition.intent.questEncounterId,
      },
    },
    create: {
      playerQuestPlanId: playerPlan.id,
      questEncounterId: transition.intent.questEncounterId,
      questPlanId: mutation.questPlanId,
      revivesUsed: transition.intent.revivesUsed,
    },
    update: {
      revivesUsed: transition.intent.revivesUsed,
    },
  });

  if (transition.intent.revivesUsed === 0) {
    await deleteEmptyQuestEncounterSelections(db, playerPlan.id, transition.intent.questEncounterId);
  }

  return { success: true, questPlanId: mutation.questPlanId };
}

async function applySynergyMutation({
  db,
  playerId,
  playerPlan,
  quest,
  mutation,
}: MutationContext<"synergy">): Promise<QuestPlanningMutationResult> {
  if (!Number.isSafeInteger(mutation.championId) || mutation.championId <= 0) throw new Error("Invalid champion.");
  if (mutation.isRemoving !== undefined && typeof mutation.isRemoving !== "boolean") throw new Error("Invalid synergy action.");
  if (mutation.isRemoving) {
    await db.playerQuestSynergyChampion.deleteMany({
      where: {
        playerQuestPlanId: playerPlan.id,
        championId: mutation.championId,
      },
    });
    return { success: true, questPlanId: mutation.questPlanId };
  }

  const intent = await decideSelectionIntent({
    db,
    playerId,
    playerQuestPlanId: playerPlan.id,
    quest,
    championId: mutation.championId,
    championStars: null,
    field: "synergyChampionId",
    kind: "synergy",
  });
  if (intent.kind !== "synergy") throw new Error("Invalid synergy transition.");

  await db.playerQuestSynergyChampion.upsert({
    where: {
      playerQuestPlanId_championId: {
        playerQuestPlanId: playerPlan.id,
        championId: intent.championId,
      },
    },
    create: {
      playerQuestPlanId: playerPlan.id,
      championId: intent.championId,
    },
    update: {},
  });

  return { success: true, questPlanId: mutation.questPlanId };
}

async function clearQuestCounters({ db, playerPlan, quest }: PlanningContext): Promise<QuestPlanningMutationResult> {
  await db.playerQuestEncounter.updateMany({
    where: { playerQuestPlanId: playerPlan.id },
    data: {
      selectedChampionId: null,
      selectedChampionStars: null,
      prefightChampionId: null,
      prefightChampionStars: null,
    },
  });
  await db.playerQuestEncounter.deleteMany({
    where: {
      playerQuestPlanId: playerPlan.id,
      selectedChampionId: null,
      prefightChampionId: null,
      revivesUsed: 0,
    },
  });
  return { success: true, questPlanId: quest.id, invalidateCounterStats: true };
}

async function decideSelectionIntent({
  db,
  playerId,
  playerQuestPlanId,
  quest,
  questEncounterId,
  championId,
  championStars,
  field,
  kind,
}: {
  db: QuestPlanningMutationDb;
  playerId: string;
  playerQuestPlanId: string;
  quest: PlanningContext["quest"];
  questEncounterId?: string;
  championId: number | null;
  championStars: number | null;
  field: "selectedChampionId" | "prefightChampionId" | "synergyChampionId";
  kind: "counter" | "prefight" | "synergy";
}) {
  const [encounter, planDetails, rosterEntries, champion] = await Promise.all([
    questEncounterId
      ? db.questEncounter.findUnique({
          where: { id: questEncounterId },
          include: { requiredTags: true },
        })
      : Promise.resolve(null),
    db.playerQuestPlan.findUnique({
      where: { id: playerQuestPlanId },
      include: {
        encounters: {
          select: {
            questEncounterId: true,
            selectedChampionId: true,
            selectedChampionStars: true,
            prefightChampionId: true,
            prefightChampionStars: true,
          },
        },
        synergyChampions: {
          select: { championId: true },
        },
        routeChoices: {
          select: {
            questRouteSectionId: true,
            questRoutePathId: true,
          },
        },
      },
    }),
    championId !== null
      ? db.roster.findMany({
          where: {
            playerId,
            championId,
            ...(championStars !== null ? { stars: championStars } : {}),
          },
          orderBy: [{ stars: "desc" }, { rank: "desc" }],
        })
      : Promise.resolve([]),
    championId !== null
      ? db.champion.findUnique({
          where: { id: championId, isPlayable: true },
          include: { tags: true },
        })
      : Promise.resolve(null),
  ]);

  if (questEncounterId && (!encounter || encounter.questPlanId !== quest.id)) {
    throw new Error("Invalid quest encounter or plan mismatch.");
  }
  if (!planDetails) throw new Error("Player quest plan not found.");

  const decision = decideQuestPlanningTransition({
    kind,
    quest,
    plan: {
      encounters: planDetails.encounters,
      synergyChampions: planDetails.synergyChampions,
      routeChoices: planDetails.routeChoices,
    },
    field,
    questEncounterId,
    candidate: {
      championId,
      stars: championStars,
      champion: champion ?? undefined,
      rosterEntries,
    },
    encounter: encounter ?? undefined,
  });
  if (!decision.valid) throw new Error(decision.reason);
  return decision.intent;
}

async function loadQuestForPlanning(db: QuestPlanningMutationDb, questPlanId: string, objectiveSlug?: string | null) {
  const quest = await db.questPlan.findUnique({
    where: { id: questPlanId },
    include: {
      requiredTags: true,
      objectives: {
        where: objectiveSlug ? { slug: objectiveSlug, isVisible: true } : { id: { in: [] } },
        include: {
          requiredTags: true,
          routeChoices: true,
          routeRecommendations: { orderBy: { order: "asc" }, include: { choices: true } },
        },
      },
      encounters: {
        select: { id: true, routePathId: true, sequence: true },
      },
      routeSections: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          parentPathId: true,
          paths: {
            orderBy: { order: "asc" },
            select: { id: true, title: true },
          },
        },
      },
    },
  });
  if (!quest || quest.status !== "VISIBLE") return null;
  const objective = objectiveSlug ? quest.objectives[0] : null;
  if (objectiveSlug && (!objective?.isVisible || objective.questPlanId !== questPlanId || objective.slug !== objectiveSlug)) {
    throw new Error("Quest objective not found.");
  }
  return {
    ...quest,
    objective,
  };
}

async function assertEncounterBelongsToQuest(
  db: QuestPlanningMutationDb,
  questEncounterId: string,
  questPlanId: string
) {
  const encounter = await db.questEncounter.findUnique({
    where: { id: questEncounterId },
    select: { questPlanId: true },
  });

  if (!encounter || encounter.questPlanId !== questPlanId) {
    throw new Error("Invalid quest encounter or plan mismatch.");
  }
}

function deleteEmptyQuestEncounterSelections(
  db: QuestPlanningMutationDb,
  playerQuestPlanId: string,
  questEncounterId: string
) {
  return db.playerQuestEncounter.deleteMany({
    where: {
      playerQuestPlanId,
      questEncounterId,
      selectedChampionId: null,
      selectedChampionStars: null,
      prefightChampionId: null,
      prefightChampionStars: null,
      revivesUsed: 0,
    },
  });
}

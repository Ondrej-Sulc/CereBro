'use server';

import { createHash } from "node:crypto";
import { z } from "zod";
import { getMatchupVideos } from "@/lib/data/my-war";
import { parseMasteryRequirements } from "@/lib/masteries/war";
import type { Matchup } from "@/lib/war-briefing";
import { buildBriefings, publicationState } from '@cerebro/core/domain/war-briefing';
import { briefingSourceSelect } from '@cerebro/core/services/warBriefings';

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { WarStatus } from "@/lib/prisma";
import { WarFight, WarMapType, War, Alliance, WarResult, ChampionClass, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import { trackStandardWarCreated } from "@/lib/alliance-funding-metrics";
import { ChampionImages } from "@/types/champion";
import { config } from "@cerebro/core/config";
import { validateNodeAssignment } from "@cerebro/core/data/war-planning/path-logic";
import { MapImageService, NodeAssignment, LegendItem } from "@cerebro/core/services/mapImageService";
import { warNodesData, warNodesDataBig } from "@cerebro/core/data/war-planning/nodes-data";
import { getPathInfo } from "@cerebro/core/data/war-planning/path-logic";
import { getChampionImageUrl } from "@/lib/championHelper";
import { withActionContext } from "@/lib/with-request-context";
import logger from "@/lib/logger";
import { createMissingDiscordChannelMessage, findMissingBattlegroupChannels } from "@/lib/discord-config-validation";

export interface ExtraChampion {
  id: string;
  warId: string;
  playerId: string;
  championId: number;
  battlegroup: number;
  champion: { id: number; name: string; images: ChampionImages };
}

export interface DiscordChannel {
    id: string;
    name: string;
    type: number;
}

export type DistributePlanResult =
  | { success: true }
  | { success: false; error: string };

export type WarMutationResult =
  | { success: true }
  | { success: false; error: string };

export type CreateWarField = "season" | "warNumber" | "tier" | "opponent" | "mapType";

export type CreateWarResult =
  | { success: true; warId: string }
  | {
      success: false;
      error: string;
      fieldErrors?: Partial<Record<CreateWarField, string>>;
    };

type CreateWarData = {
  season: number;
  warNumber: number | null;
  tier: number;
  opponent: string;
  mapType: WarMapType;
  isOffSeason: boolean;
};

type CreateWarValidationResult =
  | { success: true; data: CreateWarData }
  | Extract<CreateWarResult, { success: false }>;

function parsePositiveInteger(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : null;
}

function validateCreateWarForm(formData: FormData): CreateWarValidationResult {
  const fieldErrors: Partial<Record<CreateWarField, string>> = {};
  const isOffSeason = formData.get("isOffSeason") === "true";
  const season = parsePositiveInteger(formData.get("season"));
  const warNumber = parsePositiveInteger(formData.get("warNumber"));
  const tier = parsePositiveInteger(formData.get("tier"));
  const opponent = typeof formData.get("opponent") === "string"
    ? (formData.get("opponent") as string).trim()
    : "";
  const rawMapType = formData.get("mapType");
  const mapType = typeof rawMapType === "string" && rawMapType
    ? rawMapType
    : WarMapType.STANDARD;

  if (season === null) {
    fieldErrors.season = "Season is required.";
  } else if (season < 1) {
    fieldErrors.season = "Season must be at least 1.";
  }

  if (!isOffSeason) {
    if (warNumber === null) {
      fieldErrors.warNumber = "War # is required for season wars.";
    } else if (warNumber < 1) {
      fieldErrors.warNumber = "War # must be at least 1.";
    }
  }

  if (tier === null) {
    fieldErrors.tier = "Tier is required.";
  } else if (tier < 1) {
    fieldErrors.tier = "Tier must be at least 1.";
  }

  if (!opponent) {
    fieldErrors.opponent = "Opponent alliance is required.";
  }

  if (!Object.values(WarMapType).includes(mapType as WarMapType)) {
    fieldErrors.mapType = "Select a valid map type.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      success: false,
      error: "Check the war details and try again.",
      fieldErrors,
    };
  }

  return {
    success: true,
    data: {
      season: season!,
      warNumber: isOffSeason ? null : warNumber!,
      tier: tier!,
      opponent,
      mapType: mapType as WarMapType,
      isOffSeason,
    },
  };
}

function duplicateWarResult(season: number, warNumber: number): CreateWarResult {
  return {
    success: false,
    error: `Season ${season}, War ${warNumber} already exists. Open the existing war plan or choose a different war number.`,
    fieldErrors: {
      warNumber: "A war plan already exists for this Season and War #.",
    },
  };
}

export const getGuildChannels = withActionContext('getGuildChannels', async (allianceId: string): Promise<DiscordChannel[]> => {
    const player = await getUserPlayerWithAlliance();
    if (!player || !canPlanAllianceWar(player, player.isBotAdmin)) {
         throw new Error("Unauthorized");
    }
    
    // Determine target alliance
    let targetAllianceId = player.allianceId;
    if (player.isBotAdmin && allianceId) {
        targetAllianceId = allianceId;
    }
    
    if (!targetAllianceId) throw new Error("Alliance not found");

    const alliance = await prisma.alliance.findUnique({
        where: { id: targetAllianceId },
        select: { guildId: true }
    });

    if (!alliance?.guildId) return [];

    const response = await fetch(`https://discord.com/api/v10/guilds/${alliance.guildId}/channels`, {
        headers: {
            Authorization: `Bot ${config.BOT_TOKEN}`
        }
    });

    if (!response.ok) {
        logger.warn(
            {
                allianceId: targetAllianceId,
                guildId: alliance.guildId,
                status: response.status,
                responseText: await response.text(),
            },
            "Failed to fetch Discord channels"
        );
        return [];
    }

    const channels = await response.json() as DiscordChannel[];
    return channels
        .filter(c => c.type === 0 || c.type === 5)
        .sort((a, b) => a.name.localeCompare(b.name));
});

export const getActiveTactic = withActionContext('getActiveTactic', async (season: number, tier: number) => {
    const session = await auth();
    if (!session?.user?.id) return null;

    const tactic = await prisma.warTactic.findFirst({
        where: {
            season,
            minTier: { lte: tier },
            maxTier: { gte: tier }
        },
        include: {
            attackTag: true,
            defenseTag: true
        }
    });

    return tactic;
});

export type WarProgress = Record<number, {
  total: number; planned: number; missingNodes: number[];
  publication?: ReturnType<typeof publicationState>;
}>;

export const getWarProgress = withActionContext('getWarProgress', async (warId: string, currentBg: number): Promise<WarProgress | null> => {
  const player = await getUserPlayerWithAlliance();
  if (!player) return null;

  const war = await prisma.war.findUnique({
    where: { id: warId },
    select: { mapType: true, allianceId: true, status: true }
  });

  if (!war) return null;

  if (!player.isBotAdmin && war.allianceId !== player.allianceId) {
      return null;
  }

  const fights = await prisma.warFight.findMany({
    where: { warId, attemptOfId: null },
    select: {
      battlegroup: true,
      defenderId: true,
      attackerId: true,
      playerId: true,
      node: { select: { nodeNumber: true } }
    }
  });

  const progress: WarProgress = {
    1: { total: 0, planned: 0, missingNodes: [] },
    2: { total: 0, planned: 0, missingNodes: [] },
    3: { total: 0, planned: 0, missingNodes: [] },
  };

  fights.forEach(f => {
    const bg = f.battlegroup;
    if (bg < 1 || bg > 3) return;

    if (f.defenderId) {
      progress[bg].total += 1;
      if (f.attackerId && f.playerId) {
        progress[bg].planned += 1;
      } else if (f.node) {
        progress[bg].missingNodes.push(f.node.nodeNumber);
      }
    }
  });

  if (progress[currentBg] && war.status === "PLANNING" && canPlanAllianceWar(player, player.isBotAdmin)) {
    const published = await prisma.warBriefing.findMany({
      where: { warId, battlegroup: currentBg },
      select: { playerId: true, fingerprint: true },
    });
    progress[currentBg].publication = "Draft";
    if (published.length) {
      const current = await prisma.war.findUnique({
        where: { id: warId },
        select: briefingSourceSelect(currentBg),
      });
      if (current) progress[currentBg].publication = publicationState(buildBriefings(current, currentBg), published);
    }
  }
  return progress;
});

export const createWar = withActionContext('createWar', async (formData: FormData): Promise<CreateWarResult> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || !player.allianceId || !canPlanAllianceWar(player, player.isBotAdmin)) {
    return {
      success: false,
      error: "You must be an Alliance Planner, Officer, or Bot Admin to plan a war.",
    };
  }

  const validation = validateCreateWarForm(formData);
  if (!validation.success) {
    return validation;
  }

  const { data } = validation;

  if (!data.isOffSeason) {
    const existingWar = await prisma.war.findUnique({
      where: {
        allianceId_season_warNumber: {
          allianceId: player.allianceId,
          season: data.season,
          warNumber: data.warNumber!,
        },
      },
      select: { id: true },
    });

    if (existingWar) {
      return duplicateWarResult(data.season, data.warNumber!);
    }
  }

  try {
    const war = await prisma.$transaction(async (tx) => {
      const newWar = await tx.war.create({
        data: {
          season: data.season,
          warNumber: data.warNumber,
          warTier: data.tier,
          enemyAlliance: data.opponent,
          allianceId: player.allianceId!,
          status: WarStatus.PLANNING,
          mapType: data.mapType,
        },
      });

      const warNodes = await tx.warNode.findMany();
      const nodeMap = new Map(warNodes.map(n => [n.nodeNumber, n.id]));

      const maxNodes = data.mapType === WarMapType.BIG_THING ? 10 : 50;

      const fightsData = [];
      for (let bg = 1; bg <= 3; bg++) {
        for (let nodeNum = 1; nodeNum <= maxNodes; nodeNum++) {
          const nodeId = nodeMap.get(nodeNum);
          if (nodeId) {
              fightsData.push({
                  warId: newWar.id,
                  battlegroup: bg,
                  nodeId: nodeId,
                  death: 0,
              });
          }
        }
      }

      await tx.warFight.createMany({
        data: fightsData,
      });

      return newWar;
    });

    if (data.mapType === WarMapType.STANDARD) trackStandardWarCreated(player.allianceId);
    revalidatePath("/planning");

    return { success: true, warId: war.id };
  } catch (error) {
    if (
      !data.isOffSeason &&
      data.warNumber !== null &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return duplicateWarResult(data.season, data.warNumber);
    }

    throw error;
  }
});

const replayFields = {
  id: true, attackerId: true, defenderId: true, playerId: true, notes: true, death: true, masteryRequirements: true,
  createdAt: true, attemptCount: true, attemptRevision: true, contribution: true,
  prefightChampions: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, championId: true, playerId: true },
  },
} satisfies Prisma.WarFightSelect;

export type WarFightSaveResult =
  | {
      success: true;
      fightId: string;
      convertedExtras: { playerId: string; championId: number }[];
      replayed?: true;
      committed?: Prisma.WarFightGetPayload<{ select: typeof replayFields }>;
    }
  | { success: false; error: string };

const offseasonCreate = z.object({
  id: z.undefined(),
  createKey: z.string().uuid(),
  warId: z.string().min(1),
  battlegroup: z.number().int().min(1).max(3),
  nodeId: z.number().int().positive(),
});

export const updateWarFight = withActionContext('updateWarFight', async (updatedFight: Partial<WarFight> & {
  createKey?: string;
  prefightUpdates?: { championId: number; playerId?: string | null }[]
}): Promise<WarFightSaveResult> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      return { success: false, error: "Unauthorized." };
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    return { success: false, error: "You must be an Alliance Planner, Officer, or Bot Admin to update war fights." };
  }

  const { id, warId, battlegroup, nodeId, createKey, prefightUpdates, ...rest } = updatedFight;
  if (createKey !== undefined && !offseasonCreate.safeParse(updatedFight).success) {
    return { success: false, error: "Invalid fight creation key or slot." };
  }

  const changesResult = rest.playerId !== undefined || rest.attackerId !== undefined || rest.defenderId !== undefined || rest.death !== undefined;
  let targetBattlegroup = battlegroup;
  let targetWar: (War & { alliance: Alliance }) | null = null;
  let targetNodeNumber: number | null = null;

  if (id) {
      const existingFight = await prisma.warFight.findUnique({
          where: { id },
          include: { 
            war: { include: { alliance: true } },
            node: true
          }
      });

      if (!existingFight) return { success: false, error: "Fight not found." };

      if (!player.isBotAdmin && existingFight.war.alliance.id !== player.allianceId) {
          return { success: false, error: "Unauthorized: Cannot edit fights from another alliance." };
      }
      if (existingFight.attemptOfId || (existingFight.attemptCount > 1 && changesResult)) {
          return { success: false, error: 'Edit shared fight results in Attempts.' };
      }
      if (!existingFight.node) return { success: false, error: "Node data missing for this fight." };
      targetWar = existingFight.war;
      targetNodeNumber = existingFight.node.nodeNumber;
      targetBattlegroup = existingFight.battlegroup;
  } else {
      if (!warId) return { success: false, error: "War ID is required for creating a fight." };
      if (!nodeId) return { success: false, error: "Node ID is required for creating a fight." };

      const node = await prisma.warNode.findUnique({ where: { id: nodeId } });
      if (!node) return { success: false, error: "Node not found." };
      targetNodeNumber = node.nodeNumber;

      targetWar = await prisma.war.findUnique({
          where: { id: warId },
          include: { alliance: true }
      });

      if (!targetWar) return { success: false, error: "War not found." };

      if (!player.isBotAdmin && targetWar.allianceId !== player.allianceId) {
          return { success: false, error: "Unauthorized: Cannot edit fights from another alliance." };
      }
  }

  const slot = warId && battlegroup && nodeId ? { warId, battlegroup, nodeId } : null;
  const numberedWar = targetWar.warNumber !== null;
  // Never take a fight ID from the create request. Different keys in the same
  // offseason slot are independent. Identical retries contend on the primary key.
  const createId = !numberedWar && slot && createKey
    ? "wf_" + createHash("sha256").update(JSON.stringify([warId, battlegroup, nodeId, createKey.toLowerCase()])).digest("hex")
    : undefined;
  const readReplay = async (): Promise<WarFightSaveResult | null> => {
    if (!createId || !slot) return null;
    const saved = await prisma.warFight.findUnique({
      where: { id: createId, ...slot, attemptOfId: null }, select: replayFields,
    });
    return saved ? { success: true, fightId: saved.id, convertedExtras: [], replayed: true, committed: saved } : null;
  };
  if (createId) {
    const replay = await readReplay();
    if (replay) return replay;
  }

  // Only an explicit empty list clears the rules. Other edits may come from
  // a planner who has not yet polled the latest requirements.
  let masteryRequirements: Prisma.InputJsonArray | undefined;
  if (rest.masteryRequirements !== undefined) {
      try {
          masteryRequirements = parseMasteryRequirements(rest.masteryRequirements);
      } catch {
          return { success: false, error: "Invalid mastery requirements." };
      }
  }

  if (rest.playerId && targetWar.mapType === WarMapType.STANDARD && targetNodeNumber !== null) {
      const existingPlayerFights = await prisma.warFight.findMany({
          where: {
              warId: targetWar.id,
              attemptOfId: null,
              battlegroup: targetBattlegroup,
              playerId: rest.playerId,
              id: { not: id ?? createId }
          },
          include: { node: true }
      });

      const existingNodes = existingPlayerFights
          .filter(f => f.node)
          .map(f => f.node.nodeNumber);
      const validation = validateNodeAssignment(targetNodeNumber, existingNodes);

      if (!validation.valid) {
          return { success: false, error: validation.message || "Invalid node assignment." };
      }
  }

  const fields = {
    attackerId: rest.attackerId,
    defenderId: rest.defenderId,
    playerId: rest.playerId,
    death: rest.death,
    notes: rest.notes,
    masteryRequirements,
  };
  const prefights = prefightUpdates?.map(({ championId, playerId }) => ({ championId, playerId }));
  const select = { id: true, warId: true, battlegroup: true, playerId: true, attackerId: true } as const;

  // Offseason nodes can legitimately host several independent fights. Only
  // numbered wars resolve a missing ID to an existing assignment on the server.
  const write = async (tx: Prisma.TransactionClient): Promise<WarFightSaveResult> => {
    let fightId = id;
    if (!fightId && slot && numberedWar) {
      const existing = await tx.warFight.findFirst({
        where: { ...slot, attemptOfId: null }, select: { id: true },
      });
      fightId = existing?.id;
    }
    let saved;
    if (fightId) {
      saved = await tx.warFight.update({
        where: { id: fightId, attemptOfId: null, attemptCount: !id || changesResult ? 1 : undefined },
        data: { ...fields, prefightChampions: prefights ? { deleteMany: {}, create: prefights } : undefined },
        select,
      });
    } else if (slot) {
      saved = await tx.warFight.create({
        data: {
          ...fields, ...slot, id: createId, death: rest.death ?? 0,
          prefightChampions: prefights ? { create: prefights } : undefined,
        },
        select,
      });
    } else {
      return { success: false, error: "WarFight ID is missing, and WarID/BG/NodeID are not sufficient to create it." };
    }

    // Convert extras only for assignments in this edit, using the persisted
    // player and BG even when the editor sent just one changed field.
    const convertedExtras: { playerId: string; championId: number }[] = [];
    if ((rest.attackerId !== undefined || rest.playerId !== undefined) && saved.playerId && saved.attackerId) {
      convertedExtras.push({ playerId: saved.playerId, championId: saved.attackerId });
    }
    for (const { playerId, championId } of prefights ?? []) {
      if (playerId) convertedExtras.push({ playerId, championId });
    }
    if (convertedExtras.length) {
      await tx.warExtraChampion.deleteMany({
        where: { warId: saved.warId, battlegroup: saved.battlegroup, OR: convertedExtras },
      });
    }
    return { success: true, fightId: saved.id, convertedExtras };
  };

  try {
    return rest.attackerId || rest.playerId || prefights?.some(p => p.playerId)
      ? await prisma.$transaction(write)
      : await write(prisma);
  } catch (error) {
    // A competing insert may have committed after the first read. Read only
    // after rollback and never replay assignments or extra cleanup on the winner.
    if (createId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const replay = await readReplay();
      if (replay) return replay;
    }
    throw error;
  }
});

export const getPlayerRoster = withActionContext('getPlayerRoster', async (playerId: string) => {
  const requester = await getUserPlayerWithAlliance();
  
  if (!requester || typeof playerId !== "string" || !playerId) return [];

  const targetPlayer = await prisma.player.findUnique({
    where: { id: playerId },
    select: { allianceId: true },
  });

  if (!targetPlayer) return [];
  
  if (!requester.isBotAdmin && requester.id !== playerId &&
      (!requester.allianceId || requester.allianceId !== targetPlayer.allianceId)) {
    return [];
  }

  const canSeeAttackPreferences = requester.id === playerId ||
    ((requester.allianceId !== null || requester.isBotAdmin) && canPlanAllianceWar(requester, requester.isBotAdmin));
  const [roster, preferences] = await Promise.all([
    prisma.roster.findMany({
      where: { playerId },
      select: {
        id: true,
        championId: true,
        stars: true,
        rank: true,
        isAscended: true,
        ascensionLevel: true,
        isAwakened: true,
        sigLevel: true,
        reservedForAttack: true,
        champion: {
          select: {
            id: true,
            name: true,
            class: true,
            images: true,
            tags: { select: { name: true } },
          },
        },
      },
      orderBy: [
        { stars: 'desc' },
        { rank: 'desc' },
        { isAscended: 'desc' },
        { isAwakened: 'desc' },
        { sigLevel: 'desc' },
        { champion: { name: 'asc' } }
      ],
    }),
    canSeeAttackPreferences ? prisma.playerAttackPreference.findMany({
      where: { playerId }, select: { championId: true },
    }) : [],
  ]);
  const avoidedChampions = new Set(preferences.map(preference => preference.championId));
  return roster.map(({ champion: { images, ...champion }, ...entry }) => ({
    ...entry,
    champion: { ...champion, portrait: getChampionImageUrl(images, "64") },
    preferAvoidOnAttack: avoidedChampions.has(entry.championId),
  }));
});

export const getOwnersOfChampion = withActionContext('getOwnersOfChampion', async (championId: number, allianceId: string, battlegroup?: number) => {
  const requester = await getUserPlayerWithAlliance();

  if (!requester) return [];
  
  if (typeof allianceId !== "string" || !allianceId || (!requester.isBotAdmin && requester.allianceId !== allianceId)) {
    return [];
  }

  const playerFilter = { allianceId, ...(battlegroup ? { battlegroup } : {}) };
  const [roster, preferences] = await Promise.all([
    prisma.roster.findMany({
      where: { championId, player: playerFilter },
      include: { player: { select: { id: true, ingameName: true, avatar: true } } },
      orderBy: [
        { stars: 'desc' },
        { rank: 'desc' },
        { isAscended: 'desc' },
        { isAwakened: 'desc' },
        { sigLevel: 'desc' },
        { player: { ingameName: 'asc' } }
      ],
    }),
    canPlanAllianceWar(requester, requester.isBotAdmin) ? prisma.playerAttackPreference.findMany({
      where: { championId, player: playerFilter }, select: { playerId: true },
    }) : [],
  ]);
  const playersPreferringToAvoid = new Set(preferences.map(preference => preference.playerId));
  return roster.map(entry => ({ ...entry, preferAvoidOnAttack: playersPreferringToAvoid.has(entry.playerId) }));
});

export const updateWarStatus = withActionContext('updateWarStatus', async (
  warId: string,
  status: WarStatus,
  data?: { result?: WarResult; enemyDeaths?: number }
): Promise<WarMutationResult> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      return { success: false, error: "You must be signed in to update a war." };
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    return {
      success: false,
      error: "You must be an Alliance Planner, Officer, or Bot Admin to update war status.",
    };
  }

  if (data?.enemyDeaths !== undefined && (typeof data.enemyDeaths !== 'number' || data.enemyDeaths < 0)) {
    return { success: false, error: "Enemy deaths must be a non-negative number." };
  }

  const war = await prisma.war.findUnique({ where: { id: warId } });
  if (!war) return { success: false, error: "War not found." };

  if (!player.isBotAdmin && war.allianceId !== player.allianceId) {
      return { success: false, error: "You cannot update a war outside your alliance." };
  }

  if (status === WarStatus.FINISHED) {
      const effectiveResult = data?.result !== undefined ? data.result : war.result;
      const effectiveDeaths = data?.enemyDeaths !== undefined ? data.enemyDeaths : war.enemyDeaths;

      if (effectiveResult === WarResult.UNKNOWN || effectiveDeaths === null) {
          return {
            success: false,
            error: "Set the war result and enemy deaths before finishing the war.",
          };
      }
  }

  await prisma.war.update({
    where: { id: warId },
    data: { 
        status,
        ...(data?.result !== undefined && { result: data.result }),
        ...(data?.enemyDeaths !== undefined && { enemyDeaths: data.enemyDeaths }),
    },
  });

  revalidatePath("/planning");
  revalidatePath(`/planning/${warId}`);
  return { success: true };
});

export const deleteWar = withActionContext('deleteWar', async (warId: string) => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      throw new Error("Unauthorized");
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    throw new Error("You must be an Alliance Planner, Officer, or Bot Admin to delete a war.");
  }

  if (!player.isBotAdmin) {
      const war = await prisma.war.findUnique({ where: { id: warId } });
      if (!war || war.allianceId !== player.allianceId) {
          throw new Error("Unauthorized.");
      }
  }

  await prisma.war.delete({ where: { id: warId } });

  revalidatePath("/planning");
});

export const addExtraChampion = withActionContext('addExtraChampion', async (warId: string, battlegroup: number, playerId: string, championId: number) => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      throw new Error("Unauthorized");
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    throw new Error("You must be an Alliance Planner, Officer, or Bot Admin to manage extra champions.");
  }

  const targetWar = await prisma.war.findUnique({ where: { id: warId } });

  if (!targetWar) throw new Error("War not found.");

  if (!player.isBotAdmin && targetWar.allianceId !== player.allianceId) {
      throw new Error("Unauthorized: Cannot add extra champions to a war outside your alliance.");
  }

  const newExtra = await prisma.warExtraChampion.create({
    data: {
      warId,
      battlegroup,
      playerId,
      championId,
    },
    include: {
        champion: { select: { id: true, name: true, images: true } }
    }
  });

  return newExtra;
});

export const removeExtraChampion = withActionContext('removeExtraChampion', async (id: string): Promise<WarMutationResult> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      return { success: false, error: "You must be signed in to manage extra champions." };
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    return {
      success: false,
      error: "You must be an Alliance Planner, Officer, or Bot Admin to manage extra champions.",
    };
  }

  await prisma.warExtraChampion.deleteMany({
    where: {
      id,
      ...(!player.isBotAdmin && player.allianceId
        ? { war: { allianceId: player.allianceId } }
        : {}),
    },
  });

  // Deleting something that is already absent is a successful, idempotent operation.
  return { success: true };
});

export const addWarBan = withActionContext('addWarBan', async (warId: string, championId: number) => {
    const player = await getUserPlayerWithAlliance();

    if (!player || (!player.allianceId && !player.isBotAdmin)) {
        throw new Error("Unauthorized");
    }

    if (!canPlanAllianceWar(player, player.isBotAdmin)) {
        throw new Error("You must be an Alliance Planner, Officer, or Bot Admin to manage war bans.");
    }

    const targetWar = await prisma.war.findUnique({ where: { id: warId } });

    if (!targetWar) throw new Error("War not found.");

    if (!player.isBotAdmin && targetWar.allianceId !== player.allianceId) {
        throw new Error("Unauthorized: Cannot add bans to a war outside your alliance.");
    }

    const newBan = await prisma.warBan.create({
        data: {
            warId,
            championId,
        },
        include: {
            champion: { select: { id: true, name: true, images: true } }
        }
    });
    
    return newBan;
});

export const removeWarBan = withActionContext('removeWarBan', async (id: string): Promise<WarMutationResult> => {
    const player = await getUserPlayerWithAlliance();

    if (!player || (!player.allianceId && !player.isBotAdmin)) {
        return { success: false, error: "You must be signed in to manage war bans." };
    }

    if (!canPlanAllianceWar(player, player.isBotAdmin)) {
        return {
          success: false,
          error: "You must be an Alliance Planner, Officer, or Bot Admin to manage war bans.",
        };
    }

    await prisma.warBan.deleteMany({
      where: {
        id,
        ...(!player.isBotAdmin && player.allianceId
          ? { war: { allianceId: player.allianceId } }
          : {}),
      },
    });

    // A repeated click or stale client has the same desired end state.
    return { success: true };
});

export const getExtraChampions = withActionContext('getExtraChampions', async (warId: string, battlegroup: number): Promise<ExtraChampion[]> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) return [];
  
  const extras = await prisma.warExtraChampion.findMany({
    where: {
      warId,
      battlegroup,
      ...(player.isBotAdmin ? {} : { war: { allianceId: player.allianceId as string } })
    },
    include: {
        champion: { select: { id: true, name: true, images: true } }
    }
  });

  return extras.map(e => ({
    id: e.id,
    warId: e.warId,
    playerId: e.playerId,
    championId: e.championId,
    battlegroup: e.battlegroup,
    champion: {
      id: e.champion.id,
      name: e.champion.name,
      images: e.champion.images as unknown as ChampionImages
    }
  }));
});

export const distributePlan = withActionContext('distributePlan', async (warId: string, battlegroup?: number, targetChannelId?: string, targetPlayerId?: string): Promise<DistributePlanResult> => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      throw new Error("Unauthorized");
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    throw new Error("You must be an Alliance Planner, Officer, or Bot Admin to distribute plans.");
  }

  const war = await prisma.war.findUnique({ 
    where: { id: warId },
    include: {
      alliance: true,
      fights: {
        select: { battlegroup: true }
      }
    }
  });

  if (!war) throw new Error("War not found.");

  if (!player.isBotAdmin && war.allianceId !== player.allianceId) {
      throw new Error("Unauthorized: Cannot distribute plans for another alliance.");
  }

  const alliance = war.alliance;
  if (!alliance) throw new Error("Alliance not found");

  // We only check for missing channels if we are distributing to a whole BG (not a single player or custom channel)
  if (!targetChannelId && !targetPlayerId) {
      const requiredBgs = battlegroup ? [battlegroup] : Array.from(new Set(war.fights.map(p => p.battlegroup)));
      const missingBattlegroups = findMissingBattlegroupChannels(alliance, requiredBgs);

      if (missingBattlegroups.length > 0) {
          return {
            success: false,
            error: createMissingDiscordChannelMessage({
              code: "MISSING_DISCORD_CHANNELS",
              missingBattlegroups,
              context: "attack-plan",
            }),
          };
      }
  }

  await prisma.botJob.create({
    data: {
      type: 'DISTRIBUTE_WAR_PLAN',
      payload: {
        allianceId: war.allianceId,
        warId,
        battlegroup,
        targetChannelId,
        targetPlayerId
      } as { allianceId: string; warId: string; battlegroup?: number; targetChannelId?: string; targetPlayerId?: string }
    }
  });

  return { success: true };
});

export const updateWarDetails = withActionContext('updateWarDetails', async (warId: string, data: Partial<War>) => {
  const player = await getUserPlayerWithAlliance();

  if (!player || (!player.allianceId && !player.isBotAdmin)) {
      throw new Error("Unauthorized");
  }

  if (!canPlanAllianceWar(player, player.isBotAdmin)) {
    throw new Error("You must be an Alliance Planner, Officer, or Bot Admin to update war details.");
  }

  const war = await prisma.war.findUnique({ where: { id: warId } });
  if (!war) throw new Error("War not found");

  if (!player.isBotAdmin && war.allianceId !== player.allianceId) {
      throw new Error("Unauthorized: Cannot update wars outside your alliance.");
  }

  const effectiveStatus = war.status;
  const effectiveResult = data.result !== undefined ? data.result : war.result;
  const effectiveDeaths = data.enemyDeaths !== undefined ? data.enemyDeaths : war.enemyDeaths;

  if (effectiveStatus === WarStatus.FINISHED) {
      if (effectiveResult === WarResult.UNKNOWN || effectiveDeaths === null) {
          throw new Error("A finished war must have a valid result and enemy deaths.");
      }
  }

  await prisma.war.update({
    where: { id: warId },
    data: {
        name: data.name,
        enemyAlliance: data.enemyAlliance,
        season: data.season,
        warNumber: data.warNumber,
        warTier: data.warTier,
        mapType: data.mapType,
        result: data.result,
        enemyDeaths: data.enemyDeaths,
    },
  });

  revalidatePath("/planning");
  revalidatePath(`/planning/${warId}`);
});

const matchups = z.array(z.object({
  id: z.string().max(128), nodeId: z.number().int(), attackerId: z.number().int(), defenderId: z.number().int(),
})).max(50);

export const getBriefingVideos = withActionContext("getBriefingVideos", async (tier: number, fights: Matchup[]) => {
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer) throw new Error("Sign in to view matchup videos");
  return getMatchupVideos(viewer, z.number().int().parse(tier), matchups.parse(fights));
});

export const getWarMapPng = withActionContext('getWarMapPng', async (warId: string, battlegroup: number, playerId?: string): Promise<string> => {
    const player = await getUserPlayerWithAlliance();
    if (!player || (!player.allianceId && !player.isBotAdmin)) {
        throw new Error("Unauthorized");
    }

    const war = await prisma.war.findUnique({
        where: { id: warId },
        include: {
            alliance: true,
            fights: {
                where: { attemptOfId: null },
                include: {
                    attacker: { include: { tags: true } },
                    defender: { include: { tags: true } },
                    node: { include: { allocations: { include: { nodeModifier: true } } } },
                    player: true,
                    prefightChampions: { include: { champion: true, player: true } }
                }
            },
            extraChampions: {
                include: {
                    champion: true,
                    player: true
                }
            },
            bans: {
                include: {
                    champion: true
                }
            }
        }
    });

    if (!war) throw new Error("War not found");
    if (!player.isBotAdmin && war.allianceId !== player.allianceId) {
        throw new Error("Unauthorized");
    }

    const alliance = war.alliance;

    // Filter fights and extras by BG for map generation
    const bgFights = war.fights.filter(f => f.battlegroup === battlegroup);
    const bgExtras = war.extraChampions.filter(e => e.battlegroup === battlegroup);

    const activeTactic = await prisma.warTactic.findFirst({
        where: {
            season: war.season,
            AND: [
                { OR: [{ minTier: null }, { minTier: { lte: war.warTier } }] },
                { OR: [{ maxTier: null }, { maxTier: { gte: war.warTier } }] }
            ]
        },
        include: { attackTag: true, defenseTag: true }
    });

    const seasonBans = await prisma.seasonBan.findMany({
        where: {
            season: war.season,
            OR: [
                { minTier: null, maxTier: null },
                { minTier: { lte: war.warTier }, maxTier: null },
                { minTier: null, maxTier: { gte: war.warTier } },
                { minTier: { lte: war.warTier }, maxTier: { gte: war.warTier } }
            ]
        },
        include: { champion: true }
    });

    const bannedChampionsMap = new Map<number, { url: string, class: ChampionClass }>();
    const uniqueImageUrls = new Set<string>();

    seasonBans.forEach(b => {
        if (b.champion && b.champion.images) {
            const url = getChampionImageUrl(b.champion.images, '64', 'primary');
            bannedChampionsMap.set(b.champion.id, { url, class: b.champion.class });
            uniqueImageUrls.add(url);
        }
    });

    war.bans.forEach(b => {
        if (b.champion && b.champion.images) {
            const url = getChampionImageUrl(b.champion.images, '64', 'primary');
            bannedChampionsMap.set(b.champion.id, { url, class: b.champion.class });
            uniqueImageUrls.add(url);
        }
    });

    const bannedChampions = Array.from(bannedChampionsMap.values());

    // COLOR CONSISTENCY: Use ALL alliance members sorted by BG+name — mirrors PlayerColorProvider
    const allianceMembers = await prisma.player.findMany({
        where: { allianceId: alliance.id },
        select: { id: true, ingameName: true, battlegroup: true, avatar: true },
    });
    const sortedPlayers = [...allianceMembers].sort((a, b) => {
        const bgA = a.battlegroup ?? 999;
        const bgB = b.battlegroup ?? 999;
        if (bgA !== bgB) return bgA - bgB;
        return a.ingameName.localeCompare(b.ingameName);
    });
    const palette = MapImageService.getPlayerPalette(alliance.playerColorPalette ?? undefined);
    const globalColorMap = new Map<string, string>();
    sortedPlayers.forEach((p, index) => {
        globalColorMap.set(p.id, palette[index % palette.length]);
        if (p.avatar) uniqueImageUrls.add(p.avatar);
    });

    const assignments = new Map<number, NodeAssignment>();
    for (const fight of bgFights) {
        if (!fight.node) continue;

        let defenderImage: string | undefined;
        if (fight.defender?.images) {
            defenderImage = getChampionImageUrl(fight.defender.images, '64', 'primary');
            uniqueImageUrls.add(defenderImage);
        }

        let attackerImage: string | undefined;
        if (fight.attacker?.images) {
            attackerImage = getChampionImageUrl(fight.attacker.images, '64', 'primary');
            uniqueImageUrls.add(attackerImage);
        }

        const prefightImages: { url: string; borderColor: string }[] = [];
        fight.prefightChampions.forEach(pf => {
            if (pf.champion?.images) {
                const url = getChampionImageUrl(pf.champion.images, '64', 'primary');
                uniqueImageUrls.add(url);
                prefightImages.push({ url, borderColor: (pf.player?.id && globalColorMap.get(pf.player.id)) || '#94a3b8' });
            }
        });

        const isAttackerTactic = !!(activeTactic?.attackTag && fight.attacker?.tags?.some((t: { id: number }) => t.id === activeTactic.attackTag!.id));
        const isDefenderTactic = !!(activeTactic?.defenseTag && fight.defender?.tags?.some((t: { id: number }) => t.id === activeTactic.defenseTag!.id));

        assignments.set(fight.node.nodeNumber, {
            defenderName: fight.defender?.name,
            defenderImage,
            defenderClass: fight.defender?.class,
            attackerImage,
            attackerClass: fight.attacker?.class,
            isTarget: playerId ? fight.player?.id === playerId : false,
            prefightImages,
            isAttackerTactic,
            isDefenderTactic,
            assignedColor: !playerId && fight.player?.id ? globalColorMap.get(fight.player.id) : undefined
        });
    }

    const legend: LegendItem[] = [];
    if (!playerId) {
        // Legend only shows players in THIS BG
        const bgPlayerIds = new Set(bgFights.map(f => f.player?.id).filter(Boolean));
        const bgSortedPlayers = sortedPlayers.filter(p => bgPlayerIds.has(p.id));

        bgSortedPlayers.forEach(p => {
            const pFights = bgFights.filter(f => f.player?.id === p.id);
            const pExtras = bgExtras.filter(e => e.playerId === p.id);

            let pathLabel = "";
            const nodes = pFights.map(f => f.node.nodeNumber).sort((a, b) => a - b);
            if (war.mapType === WarMapType.BIG_THING) {
                pathLabel = `Node ${nodes.join(", ")}`;
            } else {
                const s1Paths = new Set<number>();
                const s2Paths = new Set<number>();
                nodes.forEach(n => {
                    const pathInfo = getPathInfo(n);
                    if (pathInfo?.section === 1) s1Paths.add(pathInfo.path);
                    if (pathInfo?.section === 2) s2Paths.add(pathInfo.path);
                });
                const s1Str = s1Paths.size > 0 ? `P${Array.from(s1Paths).sort((a,b)=>a-b).join(",")}` : "-";
                const s2Str = s2Paths.size > 0 ? `P${Array.from(s2Paths).sort((a,b)=>a-b).join(",")}` : "-";
                pathLabel = `${s1Str} / ${s2Str}`;
            }

            const assignedChampions: { url: string, class: ChampionClass }[] = [];
            const seenIds = new Set<number>();
            pFights.forEach(f => {
                if (f.attacker && !seenIds.has(f.attacker.id)) {
                    seenIds.add(f.attacker.id);
                    assignedChampions.push({ url: getChampionImageUrl(f.attacker.images, '64', 'primary'), class: f.attacker.class });
                }
            });
            bgFights.forEach(f => {
                f.prefightChampions.forEach(pf => {
                    if (pf.playerId === p.id && pf.champion && !seenIds.has(pf.champion.id)) {
                        seenIds.add(pf.champion.id);
                        if (pf.champion.images) {
                            assignedChampions.push({ url: getChampionImageUrl(pf.champion.images, '64', 'primary'), class: pf.champion.class });
                        }
                    }
                });
            });
            pExtras.forEach(e => {
                if (e.champion && !seenIds.has(e.champion.id)) {
                    seenIds.add(e.champion.id);
                    assignedChampions.push({ url: getChampionImageUrl(e.champion.images, '64', 'primary'), class: e.champion.class });
                }
            });

            legend.push({
                name: p.ingameName,
                color: globalColorMap.get(p.id)!,
                championImage: p.avatar || undefined,
                pathLabel,
                assignedChampions
            });
        });
    }

    const mapType = war.mapType || WarMapType.STANDARD;
    const nodesData = mapType === WarMapType.BIG_THING ? warNodesDataBig : warNodesData;
    const bgColors: Record<number, string> = {
        1: alliance.battlegroup1Color || "#ef4444",
        2: alliance.battlegroup2Color || "#22c55e",
        3: alliance.battlegroup3Color || "#3b82f6"
    };

    const imageCache = await MapImageService.preloadImages(Array.from(uniqueImageUrls));
    const mapBuffer = await MapImageService.generateMapImage(
        mapType,
        nodesData,
        assignments,
        imageCache,
        playerId ? undefined : legend,
        bgColors[battlegroup],
        bannedChampions
    );

    return mapBuffer.toString('base64');
});

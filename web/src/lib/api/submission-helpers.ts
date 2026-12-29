import { Prisma, PrismaClient, WarMapType, Player, UploadToken, Alliance } from '@prisma/client';
import logger from "@/lib/logger";
import crypto from 'crypto';
import { appendFightRecording, detachFightRecording } from '@cerebro/core/services/warRecordingService';
import { fightHasRecording, getVideoFights } from '@cerebro/core/domain/war-recordings';
import { validFightTime } from '@/lib/war-video-time';

export class FightMismatchError extends Error {
    constructor(
        public readonly mismatches: { nodeId: number; submittedAttackerId: number; existingAttackerId: number | null; submittedDefenderId: number; existingDefenderId: number | null }[],
        public readonly warDetails: { season: number; warNumber: number; battlegroup: number }
    ) {
        const nodeList = mismatches.map(m => `node ${m.nodeId}`).join(', ');
        super(
            `The fight details you submitted don't match the existing data for Season ${warDetails.season}, War ${warDetails.warNumber}, BG${warDetails.battlegroup} ` +
            `on ${nodeList}. You may have entered the wrong war number. No data was changed.`
        );
        this.name = 'FightMismatchError';
    }
}

export type ValidationResult = 
  | { success: true; player: Player & { alliance: Alliance | null }; uploadToken: UploadToken }
  | { success: false; error: string; status: number };

const GLOBAL_ALLIANCE_ID = "GLOBAL";

export interface FightInput {
    nodeId: string;
    attackerId: string;
    defenderId: string;
    death: number;
    prefightChampionIds?: string[];
}

export interface FightUpdate extends FightInput {
    id: string;
    battlegroup?: string;
}

export type EditableFightInput = FightInput & {
    id?: string;
    startSeconds?: number | null;
};

export class InvalidFightInput extends Error {}

function isGameId(value: unknown): boolean {
    return (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) &&
        Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= 2147483647;
}

export function validateFightInputs(fights: EditableFightInput[]) {
    if (!Array.isArray(fights) || !fights.length || fights.some(f =>
        !f || ![f.nodeId, f.attackerId, f.defenderId].every(isGameId) ||
        !Number.isInteger(f.death) || f.death < 0 ||
        (f.prefightChampionIds !== undefined &&
            (!Array.isArray(f.prefightChampionIds) || !f.prefightChampionIds.every(isGameId))))) {
        throw new InvalidFightInput("Invalid fight details");
    }
}

export type SyncWarVideoEditParams = {
    videoId: string;
    allianceId: string | null;
    season: number;
    warNumber: number | null;
    warTier: number;
    battlegroup: number;
    mapType: WarMapType;
    fights: EditableFightInput[];
    playerId: string;
    customPlayerName?: string;
    isGlobal?: boolean;
    videoUpdates?: { url?: string | null; description?: string; visibility?: string };
    notifySourceChange?: boolean;
};

type PrismaLike = PrismaClient | Prisma.TransactionClient;

export async function validateUploadToken(
  prisma: PrismaClient, 
  token: string, 
  requireFileUploadPermission: boolean
): Promise<ValidationResult> {
  if (typeof token !== 'string' || !token) {
    logger.warn("Upload token validation failed: Missing token");
    return { success: false, error: 'Missing upload token', status: 400 };
  }

  const uploadToken = await prisma.uploadToken.findUnique({
    where: { token },
    include: { 
      player: {
        include: { alliance: true }
      } 
    },
  });
  
  if (!uploadToken || uploadToken.expiresAt < new Date()) {
    logger.warn("Upload token validation failed: Invalid or expired");
    if (uploadToken) await prisma.uploadToken.deleteMany({ where: { id: uploadToken.id } });
    return { success: false, error: 'Invalid or expired upload token', status: 401 };
  }

  const { player } = uploadToken;

  if (requireFileUploadPermission) {
    if (!player.alliance?.canUploadFiles) {
        logger.warn({ playerId: player.id, allianceId: player.allianceId }, "Upload restricted: Alliance permission denied");
        return { success: false, error: 'Direct video upload is restricted to authorized alliances only.', status: 403 };
    }
  }

  logger.info({ playerId: player.id }, "Upload token validated successfully");
  return { success: true, player, uploadToken };
}

export async function processNewFights(
    prisma: PrismaLike,
    params: {
        allianceId: string | null;
        season: number;
        warNumber: number | null;
        warTier: number;
        battlegroup: number;
        mapType: WarMapType;
        fights: FightInput[];
        playerId: string;
        customPlayerName?: string;
        isGlobal?: boolean; // New param
    }
): Promise<string[]> {
    const { allianceId, season, warNumber, warTier, battlegroup, mapType, fights, playerId, customPlayerName, isGlobal } = params;

    logger.info({ allianceId, season, warNumber, warTier, battlegroup, mapType, isGlobal }, "Processing new fights");

    let targetAllianceId = allianceId;
    let targetBattlegroup = battlegroup;

    // Handle "Global/Mercenary" Uploads (No Alliance OR Forced Global)
    if (!targetAllianceId || isGlobal) {
        logger.info("No alliance ID provided or Global mode forced. Falling back to Global/Mercenary Alliance.");
        
        // Ensure the Global Alliance exists
        const globalAlliance = await prisma.alliance.upsert({
            where: { id: GLOBAL_ALLIANCE_ID },
            update: {},
            create: {
                id: GLOBAL_ALLIANCE_ID,
                guildId: "GLOBAL",
                name: "Mercenaries (Global)",
                canUploadFiles: false, // Strict default
            }
        });
        
        targetAllianceId = globalAlliance.id;
        targetBattlegroup = 0; // Force BG 0 for global uploads
    }

    // Resolve Player (Existing ID vs Custom Name)
    let finalPlayerId = playerId;
    if (customPlayerName && (!playerId || playerId === "")) {
        logger.info({ customPlayerName }, "Resolving custom player name");
        // Try to find existing player by name (case-insensitive search would be better but exact match for now)
        // Prisma default is case-sensitive usually unless configured otherwise.
        let player = await prisma.player.findFirst({
            where: { 
                ingameName: {
                    equals: customPlayerName,
                    mode: 'insensitive' 
                } 
            }
        });

        if (!player) {
            logger.info("Creating new Guest Player");
            const guestId = `guest_${crypto.randomBytes(8).toString('hex')}`;
            
            player = await prisma.player.create({
                data: {
                    ingameName: customPlayerName,
                    discordId: guestId,
                    isActive: false,
                    // If context is Global, we can link them to Global Alliance so they appear in lists?
                    // Or keep them alliance-less. Let's keep them alliance-less to avoid cluttering the Mercenaries roster excessively unless needed.
                    allianceId: null, 
                }
            });
        }
        finalPlayerId = player.id;
    }

    // 1. Find or Create War
    let war;
    if (warNumber === null) {
        // Offseason
        war = await prisma.war.findFirst({
            where: {
                allianceId: targetAllianceId,
                season,
                warNumber: null,
                mapType,
            },
            orderBy: { createdAt: 'desc' },
        });

        if (!war) {
            logger.info("Creating new Offseason war");
            war = await prisma.war.create({
                data: {
                    season,
                    warTier,
                    warNumber: null,
                    enemyAlliance: 'Offseason',
                    allianceId: targetAllianceId,
                    mapType,
                    status: 'FINISHED',
                },
            });
        }
    } else {
        // Regular War
        logger.info("Upserting Regular War");
        war = await prisma.war.upsert({
            where: {
                allianceId_season_warNumber: {
                    allianceId: targetAllianceId,
                    season,
                    warNumber,
                },
            },
            update: {},
            create: {
                season,
                warTier,
                warNumber,
                allianceId: targetAllianceId,
                mapType,
                status: 'FINISHED',
            },
        });
    }

    // 2. Resolve fight IDs — match submitted fights against existing records
    if (warNumber !== null) {
        // Regular war: fights already exist from war planning, just verify and link
        const nodeIds = fights.map(f => parseInt(f.nodeId));
        const existingFights = await prisma.warFight.findMany({
            where: {
                warId: war.id,
                battlegroup: targetBattlegroup,
                nodeId: { in: nodeIds },
            },
            select: { id: true, nodeId: true, attackerId: true, defenderId: true, playerId: true, attemptCount: true },
        });

        // A node can have multiple attempts. Never choose by row order or silently attach
        // a recording to another player's attempt with the same attacker.
        const match = (fight: FightInput) => {
            const candidates = existingFights.filter(f => f.nodeId === Number(fight.nodeId));
            if (candidates.length <= 1 && !candidates.some(f => f.attemptCount > 1)) return candidates[0];
            const matches = candidates.filter(f => f.playerId === finalPlayerId &&
                f.attackerId === Number(fight.attackerId) && f.defenderId === Number(fight.defenderId));
            if (matches.length !== 1) throw new InvalidFightInput("Choose the specific attempt in the War Archive to add this video.");
            return matches[0];
        };

        // Check every submitted fight matches the existing record for that node
        const mismatches = fights.flatMap(fight => {
            const nodeId = parseInt(fight.nodeId);
            const existing = match(fight);
            if (!existing) return []; // fight not in DB yet — will be created below
            const attackerMatch = existing.attackerId === parseInt(fight.attackerId);
            const defenderMatch = existing.defenderId === parseInt(fight.defenderId);
            if (!attackerMatch || !defenderMatch) {
                return [{
                    nodeId,
                    submittedAttackerId: parseInt(fight.attackerId),
                    existingAttackerId: existing.attackerId,
                    submittedDefenderId: parseInt(fight.defenderId),
                    existingDefenderId: existing.defenderId,
                }];
            }
            return [];
        });

        if (mismatches.length > 0) {
            logger.warn({ warId: war.id, mismatches }, "Upload rejected: submitted fight details don't match existing war data");
            throw new FightMismatchError(mismatches, { season, warNumber: warNumber!, battlegroup: targetBattlegroup });
        }

        // All verified — return existing IDs (and create any that don't exist yet)
        // Keep submitted order for per-recording timestamps, even when some nodes already exist.
        return Promise.all(fights.map(async fight => {
            const nodeId = parseInt(fight.nodeId);
            const existing = match(fight);
            if (existing) {
                return existing.id;
            } else {
                logger.info({ nodeId }, "Fight not found in DB, creating");
                const created = await prisma.warFight.create({
                    data: {
                        warId: war.id,
                        playerId: finalPlayerId,
                        nodeId,
                        attackerId: parseInt(fight.attackerId),
                        defenderId: parseInt(fight.defenderId),
                        death: fight.death,
                        battlegroup: targetBattlegroup,
                        prefightChampions: fight.prefightChampionIds && fight.prefightChampionIds.length > 0 ? {
                            create: fight.prefightChampionIds
                                .map((id: string) => parseInt(id))
                                .filter((id: number) => !isNaN(id))
                                .map((id: number) => ({ championId: id, playerId: finalPlayerId }))
                        } : undefined,
                    },
                });
                return created.id;
            }
        }));
    }

    // 3. Offseason / no war number: always create fights
    const createdFights = await Promise.all(fights.map(async (fight: FightInput) => {
        logger.debug({ nodeId: fight.nodeId, attackerId: fight.attackerId }, "Creating offseason fight entry");
        return prisma.warFight.create({
            data: {
                warId: war.id,
                playerId: finalPlayerId,
                nodeId: parseInt(fight.nodeId),
                attackerId: parseInt(fight.attackerId),
                defenderId: parseInt(fight.defenderId),
                death: fight.death,
                battlegroup: targetBattlegroup,
                prefightChampions: fight.prefightChampionIds && fight.prefightChampionIds.length > 0 ? {
                    create: fight.prefightChampionIds
                        .map((id: string) => parseInt(id))
                        .filter((id: number) => !isNaN(id))
                        .map((id: number) => ({ championId: id, playerId: finalPlayerId }))
                } : undefined,
            },
        });
    }));

    return createdFights.map(f => f.id);
}

function verifyAttempt(row: { nodeId: number; attackerId: number | null; defenderId: number | null; death: number }, input: FightInput) {
    if (row.nodeId !== Number(input.nodeId) || row.attackerId !== Number(input.attackerId) ||
        row.defenderId !== Number(input.defenderId) || row.death !== input.death) {
        throw new Error("This shared fight changed. Review attempts in the war planner before uploading.");
    }
}

export async function processFightUpdates(prisma: PrismaLike, updates: FightUpdate[]): Promise<string[]> {
    logger.info({ count: updates.length }, "Processing fight updates");
    
    try {
        const ids = await Promise.all(updates.map(async (update: FightUpdate) => {
            logger.debug({ 
                fightId: update.id, 
                nodeId: update.nodeId, 
                attackerId: update.attackerId, 
                defenderId: update.defenderId 
            }, "Updating fight record");

            const existingFight = await prisma.warFight.findUnique({
                where: { id: update.id },
                include: { prefightChampions: true }
            });

            if (existingFight && existingFight.attemptCount > 1) {
                verifyAttempt(existingFight, update);
                return existingFight.id;
            }
            await prisma.warFight.update({
                where: { id: update.id, attemptCount: 1 },
                data: {
                    nodeId: parseInt(update.nodeId),
                    attackerId: parseInt(update.attackerId),
                    defenderId: parseInt(update.defenderId),
                    death: update.death,
                    battlegroup: update.battlegroup ? parseInt(update.battlegroup) : undefined,
                    prefightChampions: prefightChanges(existingFight?.prefightChampions ?? [], update.prefightChampionIds, null),
                }
            });
            return update.id;
        }));
        logger.info({ count: ids.length }, "Successfully processed all fight updates");
        return ids;
    } catch (error) {
        logger.error({ count: updates.length }, "Failed to process fight updates");
        throw error;
    }
}

export async function syncWarVideoEditedFights(
    database: PrismaClient,
    params: SyncWarVideoEditParams
): Promise<{ fightIds: string[]; fightListChanged: boolean }> {
    validateFightInputs(params.fights);
    return database.$transaction(async tx => {
        const currentFights = await tx.warFight.findMany({
            where: fightHasRecording({ id: params.videoId }),
            include: { prefightChampions: { select: { championId: true } } },
        });
        const currentIds = new Set(currentFights.map(fight => fight.id));
        const existingUpdates = params.fights.filter((fight): fight is EditableFightInput & { id: string } => !!fight.id);
        if (existingUpdates.some(fight => !currentIds.has(fight.id))) throw new Error("One or more fights do not belong to this video");
        const submittedIds = new Set(existingUpdates.map(fight => fight.id));
        const idsToDetach = [...currentIds].filter(id => !submittedIds.has(id));
        const newFights = params.fights.filter(fight => !fight.id);
        const resolved = await resolveWarAndPlayer(tx, params);
        if (params.warNumber !== null) {
            await assertRegularWarFightMatches(tx, {
                warId: resolved.warId, season: params.season, warNumber: params.warNumber,
                battlegroup: resolved.battlegroup, fights: params.fights, allowedExistingIds: currentIds,
            });
        }
        await detachFightRecording(tx, idsToDetach, params.videoId);
        for (const fight of existingUpdates) {
            const current = currentFights.find(row => row.id === fight.id)!;
            if (current.attemptCount > 1) {
                verifyAttempt(current, fight);
                if (current.warId !== resolved.warId || current.battlegroup !== resolved.battlegroup || current.playerId !== resolved.playerId) {
                    throw new Error("Shared fights cannot be moved through the video editor.");
                }
                continue;
            }
            await updateFightForVideoEdit(tx, { fight, ...resolved, prefights: current.prefightChampions });
        }
        const fightIds = existingUpdates.map(fight => fight.id);
        for (const fight of newFights) {
            const existing = params.warNumber !== null ? await tx.warFight.findFirst({
                where: { warId: resolved.warId, battlegroup: resolved.battlegroup, nodeId: parseInt(fight.nodeId), attemptCount: 1 }, select: { id: true },
            }) : null;
            if (existing) {
                fightIds.push(existing.id);
            } else {
                const created = await tx.warFight.create({ data: {
                    warId: resolved.warId, playerId: resolved.playerId, nodeId: parseInt(fight.nodeId),
                    attackerId: parseInt(fight.attackerId), defenderId: parseInt(fight.defenderId), death: fight.death,
                    battlegroup: resolved.battlegroup, prefightChampions: buildPrefightCreate(fight.prefightChampionIds, resolved.playerId),
                } });
                fightIds.push(created.id);
            }
        }
        if (new Set(fightIds).size !== fightIds.length) throw new InvalidFightInput("Duplicate fights");
        await appendFightRecording(tx, fightIds, params.videoId);
        const ordered = [...existingUpdates, ...newFights];
        for (const [index, fightId] of fightIds.entries()) {
            const startSeconds = ordered[index].startSeconds;
            if (startSeconds === undefined) continue;
            if (startSeconds !== null && !validFightTime(startSeconds)) throw new Error("Invalid fight timestamp");
            await tx.warFightVideo.update({
                where: { fightId_videoId: { fightId, videoId: params.videoId } }, data: { startSeconds },
            });
        }
        if (params.videoUpdates) await tx.warVideo.update({ where: { id: params.videoId }, data: params.videoUpdates });
        const fightListChanged = idsToDetach.length > 0 || newFights.length > 0;
        if (params.notifySourceChange || fightListChanged) await queueVideoNotification(tx, { videoId: params.videoId, title: 'War Video Updated' });
        return { fightIds, fightListChanged };
    });
}

async function resolveWarAndPlayer(
    prisma: PrismaLike,
    params: Omit<SyncWarVideoEditParams, "videoId" | "fights">
): Promise<{ warId: string; playerId: string; battlegroup: number }> {
    let targetAllianceId = params.allianceId;
    let targetBattlegroup = params.battlegroup;

    if (!targetAllianceId || params.isGlobal) {
        const globalAlliance = await prisma.alliance.upsert({
            where: { id: GLOBAL_ALLIANCE_ID },
            update: {},
            create: {
                id: GLOBAL_ALLIANCE_ID,
                guildId: "GLOBAL",
                name: "Mercenaries (Global)",
                canUploadFiles: false,
            },
        });
        targetAllianceId = globalAlliance.id;
        targetBattlegroup = 0;
    }

    let finalPlayerId = params.playerId;
    if (params.customPlayerName && (!params.playerId || params.playerId === "")) {
        let player = await prisma.player.findFirst({
            where: {
                ingameName: {
                    equals: params.customPlayerName,
                    mode: 'insensitive',
                },
            },
        });

        if (!player) {
            player = await prisma.player.create({
                data: {
                    ingameName: params.customPlayerName,
                    discordId: `guest_${crypto.randomBytes(8).toString('hex')}`,
                    isActive: false,
                    allianceId: null,
                },
            });
        }
        finalPlayerId = player.id;
    }

    if (!finalPlayerId) {
        throw new Error("Player in video is required");
    }

    let war;
    if (params.warNumber === null) {
        war = await prisma.war.findFirst({
            where: {
                allianceId: targetAllianceId,
                season: params.season,
                warNumber: null,
                mapType: params.mapType,
            },
            orderBy: { createdAt: 'desc' },
        });

        if (!war) {
            war = await prisma.war.create({
                data: {
                    season: params.season,
                    warTier: params.warTier,
                    warNumber: null,
                    enemyAlliance: 'Offseason',
                    allianceId: targetAllianceId,
                    mapType: params.mapType,
                    status: 'FINISHED',
                },
            });
        }
    } else {
        war = await prisma.war.upsert({
            where: {
                allianceId_season_warNumber: {
                    allianceId: targetAllianceId,
                    season: params.season,
                    warNumber: params.warNumber,
                },
            },
            // Recording edits must not finish or reconfigure an existing plan.
            update: {},
            create: {
                season: params.season,
                warTier: params.warTier,
                warNumber: params.warNumber,
                allianceId: targetAllianceId,
                mapType: params.mapType,
                status: 'FINISHED',
            },
        });
    }

    return {
        warId: war.id,
        playerId: finalPlayerId,
        battlegroup: targetBattlegroup,
    };
}

async function assertRegularWarFightMatches(
    prisma: PrismaLike,
    params: {
        warId: string;
        season: number;
        warNumber: number;
        battlegroup: number;
        fights: EditableFightInput[];
        allowedExistingIds: Set<string>;
    }
) {
    const nodeIds = params.fights.map(fight => parseInt(fight.nodeId));
    const existingFights = await prisma.warFight.findMany({
        where: {
            warId: params.warId,
            battlegroup: params.battlegroup,
            nodeId: { in: nodeIds },
        },
        select: { id: true, nodeId: true, attackerId: true, defenderId: true, playerId: true, attemptCount: true },
    });

    const submittedByNode = new Map(params.fights.map(fight => [parseInt(fight.nodeId), fight]));
    const mismatches = existingFights.flatMap(existing => {
        const submitted = submittedByNode.get(existing.nodeId);
        if (!submitted) return [];
        if (existing.attemptCount > 1) {
            if (params.fights.some(f => !f.id && Number(f.nodeId) === existing.nodeId)) {
                throw new Error("Add the recording from the specific attempt in the War Archive.");
            }
            return [];
        }
        if (params.allowedExistingIds.has(existing.id)) return [];
        const attackerMatch = existing.attackerId === parseInt(submitted.attackerId);
        const defenderMatch = existing.defenderId === parseInt(submitted.defenderId);
        if (attackerMatch && defenderMatch) return [];
        return [{
            nodeId: existing.nodeId,
            submittedAttackerId: parseInt(submitted.attackerId),
            existingAttackerId: existing.attackerId,
            submittedDefenderId: parseInt(submitted.defenderId),
            existingDefenderId: existing.defenderId,
        }];
    });

    if (mismatches.length > 0) {
        throw new FightMismatchError(mismatches, {
            season: params.season,
            warNumber: params.warNumber,
            battlegroup: params.battlegroup,
        });
    }
}

async function updateFightForVideoEdit(
    prisma: Prisma.TransactionClient,
    params: {
        fight: EditableFightInput & { id: string };
        prefights: { championId: number }[];
        warId: string;
        playerId: string;
        battlegroup: number;
    }
) {
    await prisma.warFight.update({
        where: { id: params.fight.id, attemptCount: 1 },
        data: {
            warId: params.warId,
            playerId: params.playerId,
            nodeId: parseInt(params.fight.nodeId),
            attackerId: parseInt(params.fight.attackerId),
            defenderId: parseInt(params.fight.defenderId),
            death: params.fight.death,
            battlegroup: params.battlegroup,
            prefightChampions: prefightChanges(params.prefights, params.fight.prefightChampionIds, params.playerId),
        },
    });
}

function prefightChanges(current: { championId: number }[], ids: string[] | undefined, playerId: string | null) {
    if (ids === undefined) return undefined;
    const before = new Set(current.map(p => p.championId));
    const after = new Set(parsePrefightIds(ids));
    const removed = [...before].filter(id => !after.has(id));
    const added = [...after].filter(id => !before.has(id));
    if (!removed.length && !added.length) return undefined;
    return {
        ...(removed.length && { deleteMany: { championId: { in: removed } } }),
        ...(added.length && { create: added.map(championId => ({ championId, playerId })) }),
    };
}

function buildPrefightCreate(prefightChampionIds: string[] | undefined, playerId: string) {
    const championIds = parsePrefightIds(prefightChampionIds);
    if (championIds.length === 0) return undefined;
    return {
        create: championIds.map(championId => ({
            championId,
            playerId,
        })),
    };
}

function parsePrefightIds(prefightChampionIds: string[] | undefined): number[] {
    return (prefightChampionIds || [])
        .map((id: string) => parseInt(id))
        .filter((id: number) => !isNaN(id));
}

export async function queueVideoNotification(
    prisma: PrismaLike,
    params: { videoId: string; title: string; }
) {
    logger.info({ videoId: params.videoId }, "Starting notification queue process");

    const record = await prisma.warVideo.findUnique({
        where: { id: params.videoId },
        include: {
            submittedBy: { include: { alliance: true } },
            fights: {
                include: {
                    attacker: true,
                    defender: true,
                    node: true,
                    player: true,
                    war: true
                }
            },
            fightLinks: {
                include: { fight: { include: { attacker: true, defender: true, node: true, player: true, war: true } } }
            }
        }
    });

    if (!record) {
        logger.warn({ videoId: params.videoId }, "Skipping notification: Video not found");
        return;
    }

    const video = { ...record, fights: getVideoFights(record) };

    if (!video.submittedBy.alliance) {
        logger.info({ videoId: params.videoId, uploader: video.submittedBy.ingameName }, "Skipping notification: Uploader has no alliance");
        return;
    }

    const alliance = video.submittedBy.alliance;
    const fights = video.fights;
    // Fallback for season/warNumber if no fights attached (unlikely but possible)
    const season = fights.length > 0 ? fights[0].war.season : 0;
    const warNumber = fights.length > 0 ? fights[0].war.warNumber : null;

    const basePayload = {
        videoId: video.id,
        mediaUrl: video.url || video.gcsUrl,
        title: params.title, // Use title from parameters
        description: video.description,
        uploaderName: video.submittedBy.ingameName,
        season: season,
        warNumber: warNumber,
        fights: fights.map(f => ({
            attackerName: f.attacker?.name || 'Unknown',
            defenderName: f.defender?.name || 'Unknown',
            nodeNumber: f.node.nodeNumber,
            playerInVideo: f.player?.ingameName || 'Unknown',
            death: f.death
        }))
    };

    // 1. Notify War Videos Channel
    if (alliance.warVideosChannelId) {
        logger.info({ 
            videoId: video.id, 
            channelId: alliance.warVideosChannelId, 
            allianceName: alliance.name 
        }, "Queuing NOTIFY_WAR_VIDEO job");
        
        await prisma.botJob.create({
            data: {
                type: 'NOTIFY_WAR_VIDEO',
                payload: { ...basePayload, channelId: alliance.warVideosChannelId }
            }
        });
        logger.debug("NOTIFY_WAR_VIDEO job created successfully");
    } else {
        logger.info({ allianceId: alliance.id, allianceName: alliance.name }, "No war videos channel configured for this alliance");
    }

    // 2. Notify Death Channel (if applicable)
    const totalDeaths = fights.reduce((sum, f) => sum + f.death, 0);
    if (totalDeaths > 0 && alliance.deathChannelId) {
        logger.info({ 
            videoId: video.id, 
            channelId: alliance.deathChannelId,
            deaths: totalDeaths
        }, "Queuing NOTIFY_DEATH_VIDEO job");
        
        await prisma.botJob.create({
            data: {
                type: 'NOTIFY_DEATH_VIDEO',
                payload: { ...basePayload, channelId: alliance.deathChannelId, totalDeaths }
            }
        });
        logger.debug("NOTIFY_DEATH_VIDEO job created successfully");
    }
}

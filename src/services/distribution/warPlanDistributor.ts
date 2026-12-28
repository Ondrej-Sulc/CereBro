import { getFightRecordings, fightHasRecording, canViewFightRecording } from '../../domain/war-recordings';
import { Client, TextChannel, MessageFlags, ContainerBuilder, TextDisplayBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ThreadChannel, AttachmentBuilder, ChannelType, MediaGalleryBuilder, MediaGalleryItemBuilder, SeparatorBuilder } from 'discord.js';
import { prisma } from '../prismaService';
import { createChampionEmojiResolver, capitalize } from '../../commands/aw/utils';
import { masteryLines } from '../../commands/aw/mastery-lines';
import { MapImageService, NodeAssignment, LegendItem } from '../mapImageService';
import { warNodesData, warNodesDataBig } from '../../data/war-planning/nodes-data';
import { getPathInfo } from '../../data/war-planning/path-logic';
import { type Champion, WarMapType } from '@prisma/client';
import logger from '../loggerService';
import { getChampionImageUrl } from '../../utils/championHelper';
import { stripEmojis } from '../../utils/emojiHelper';
import { config } from '../../config';
import { publishWarBriefings } from './publishWarBriefings';
import type { MessageCreateOptions } from 'discord.js';

// Discord counts all Text Displays in a Components V2 message together.
// Prefer a page break between fights so rules and notes stay with their node.
function personalPlanPages(first: ContainerBuilder, color: number) {
    const pages = [first];
    const budget = 3900;
    let remaining = budget;
    function addSection(title: string, lines: string[]) {
        let block = title;
        const flush = () => {
            pages[pages.length - 1].addTextDisplayComponents(new TextDisplayBuilder().setContent(block));
            remaining -= block.length;
        };
        const nextPage = () => {
            pages.push(new ContainerBuilder().setAccentColor(color));
            remaining = budget;
            block = title + ' (continued)';
        };
        for (let line of lines) {
            const needsBreak = block.length + 1 + line.length > remaining;
            const fitsFreshPage = title.length + 1 + line.length <= budget;
            if (needsBreak && (block !== title || fitsFreshPage || remaining < budget / 2)) {
                if (block !== title) flush();
                nextPage();
            }
            // A single unusually long fight note can exceed even an empty page.
            while (block.length + 1 + line.length > remaining) {
                let cut = remaining - block.length - 1;
                if (/[\uD800-\uDBFF]/.test(line[cut - 1])) cut--;
                block += '\n' + line.slice(0, cut);
                flush();
                nextPage();
                line = line.slice(cut);
            }
            block += '\n' + line;
        }
        flush();
    }
    return { pages, addSection };
}

function chunkArray<T>(arr: T[], size: number): T[][] {
    if (size <= 0) throw new RangeError(`chunkArray: size must be greater than 0, got ${size}`);
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
    return chunks;
}

export interface DistributeResult {
    sent: string[];
    notFound: string[];
    noData: string[];
    errors: string[];
}

export async function distributeWarPlan(
    client: Client,
    allianceId: string,
    warId: string,
    targetBattlegroup?: number,
    targetPlayerId?: string,
    targetChannelId?: string
): Promise<DistributeResult> {
    const result: DistributeResult = { sent: [], notFound: [], noData: [], errors: [] };

    const alliance = await prisma.alliance.findUnique({ where: { id: allianceId } });
    if (!alliance) {
        result.errors.push("Alliance not found");
        return result;
    }

    const capturedAt = new Date();
    const war = await prisma.war.findUnique({
        where: { id: warId },
        include: {
            fights: {
                where: { attemptOfId: null, battlegroup: targetBattlegroup || undefined },
                include: {
                    attacker: { include: { tags: true } },
                    defender: { include: { tags: true } },
                    node: true,
                    player: true,
                    prefightChampions: { include: { champion: true, player: true } }
                }
            },
            extraChampions: {
                where: targetBattlegroup ? { battlegroup: targetBattlegroup } : undefined,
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

    if (!war || war.allianceId !== allianceId) {
        result.errors.push("War not found");
        return result;
    }

    // --- Fetch Active Tactic ---
    const activeTactic = await prisma.warTactic.findFirst({
        where: {
            season: war.season,
            AND: [
                {
                    OR: [
                        { minTier: null },
                        { minTier: { lte: war.warTier } }
                    ]
                },
                {
                    OR: [
                        { maxTier: null },
                        { maxTier: { gte: war.warTier } }
                    ]
                }
            ]
        },
        include: {
            attackTag: true,
            defenseTag: true
        }
    });

    // --- Fetch Season Bans ---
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

    // Combine Bans
    const bannedChampionsMap = new Map<number, { url: string, class: any }>();
    const uniqueImageUrls = new Set<string>(); // Initialized here

    // 1. Season Bans
    seasonBans.forEach(b => {
        if (b.champion && b.champion.images) {
            bannedChampionsMap.set(b.champion.id, {
                url: getChampionImageUrl(b.champion.images, '64', 'primary'),
                class: b.champion.class
            });
        }
    });

    // 2. War Bans
    war.bans.forEach(b => {
        if (b.champion && b.champion.images) {
            bannedChampionsMap.set(b.champion.id, {
                url: getChampionImageUrl(b.champion.images, '64', 'primary'),
                class: b.champion.class
            });
        }
    });

    const bannedChampions = Array.from(bannedChampionsMap.values());
    bannedChampions.forEach(b => uniqueImageUrls.add(b.url));

    // --- Global Color Assignment (Moved Up) ---
    // 1. Fetch all alliance members — same source as the UI's PlayerColorProvider
    const allianceMembers = await prisma.player.findMany({
        where: { allianceId },
        select: { id: true, ingameName: true, battlegroup: true },
    });

    // 2. Sort them: BG (asc, null → last), then Name (asc) — mirrors PlayerColorContext
    const sortedPlayers = [...allianceMembers].sort((a, b) => {
        const bgA = a.battlegroup ?? 999;
        const bgB = b.battlegroup ?? 999;
        if (bgA !== bgB) return bgA - bgB;
        return a.ingameName.localeCompare(b.ingameName);
    });

    // 3. Assign Colors
    const palette = MapImageService.getPlayerPalette(alliance.playerColorPalette ?? undefined);
    const globalColorMap = new Map<string, string>(); // PlayerID -> Color
    sortedPlayers.forEach((p, index) => {
        globalColorMap.set(p.id, palette[index % palette.length]);
    });

    // 1. Prepare Global Node & Image Data
    const bgNodeMaps = new Map<number, Map<number, NodeAssignment>>();

    for (const fight of war.fights) {
        if (!bgNodeMaps.has(fight.battlegroup)) {
            bgNodeMaps.set(fight.battlegroup, new Map());
        }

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

        // Collect Prefight Images with Border Colors
        const prefightImages: { url: string; borderColor: string }[] = [];
        if (fight.prefightChampions?.length > 0) {
            for (const pf of fight.prefightChampions) {
                if (pf.champion?.images) {
                    const pfImg = getChampionImageUrl(pf.champion.images, '64', 'primary');
                    uniqueImageUrls.add(pfImg);

                    const borderColor = (pf.player?.id && globalColorMap.get(pf.player.id)) || '#94a3b8';
                    prefightImages.push({ url: pfImg, borderColor });
                }
            }
        }

        // Tactic Logic
        const isAttackerTactic = !!(activeTactic?.attackTag && fight.attacker?.tags?.some(t => t.name === activeTactic.attackTag!.name));
        const isDefenderTactic = !!(activeTactic?.defenseTag && fight.defender?.tags?.some(t => t.name === activeTactic.defenseTag!.name));

        bgNodeMaps.get(fight.battlegroup)!.set(fight.node.nodeNumber, {
            defenderName: fight.defender?.name,
            defenderImage,
            defenderClass: fight.defender?.class,
            attackerImage,
            attackerClass: fight.attacker?.class,
            isTarget: false, // Default
            prefightImages, // Added
            isAttackerTactic,
            isDefenderTactic
        });
    }

    const globalImageCache = await MapImageService.preloadImages(Array.from(uniqueImageUrls));

    // --- Fetch Historical Videos ---
    // 1. Gather keys
    const fightKeys = new Set<string>();
    const keyMap = new Map<string, { nodeId: number, defenderId: number, attackerId: number }>();

    for (const fight of war.fights) {
        if (fight.attackerId && fight.defenderId) {
            const key = `${fight.nodeId}-${fight.defenderId}-${fight.attackerId}`;
            fightKeys.add(key);
            keyMap.set(key, {
                nodeId: fight.nodeId,
                defenderId: fight.defenderId,
                attackerId: fight.attackerId
            });
        }
    }

    // 2. Batch Query
    const videoMap = new Map<string, { url: string, videoId: string, death: number, playerId: string, playerName: string }[]>();

    if (fightKeys.size > 0) {
        const criterias = Array.from(keyMap.values());
        const chunks = chunkArray(criterias, 200);
        const chunkResults = await Promise.all(chunks.map(batch =>
            prisma.warFight.findMany({
                where: {
                    OR: batch,
                    AND: [fightHasRecording({ status: 'PUBLISHED' })],
                    war: { status: 'FINISHED' }
                },
                select: {
                    nodeId: true,
                    defenderId: true,
                    attackerId: true,
                    death: true,
                    video: true,
                    recordings: { include: { video: true } },
                    war: { select: { allianceId: true } },
                    player: { select: { id: true, ingameName: true } }
                },
                orderBy: [
                    { death: 'asc' },
                    { createdAt: 'desc' }
                ]
            })
        ));
        const historicalFights = chunkResults.flat();

        for (const hf of historicalFights) {
            if (!hf.defenderId || !hf.attackerId || !hf.player) continue;
            const key = `${hf.nodeId}-${hf.defenderId}-${hf.attackerId}`;
            if (!videoMap.has(key)) videoMap.set(key, []);
            for (const video of getFightRecordings(hf).filter(video => canViewFightRecording(video, hf.war.allianceId, { id: '', allianceId: war.allianceId }))) {
              if (!video.url) continue;
              videoMap.get(key)!.push({ url: video.url, videoId: video.id, death: hf.death, playerId: hf.player.id, playerName: hf.player.ingameName });
            }
        }
    }

    // Keep an individual delivery scoped to one profile and one battlegroup.
    type Recipient = {
        player: NonNullable<(typeof war.fights)[number]["player"]>;
        bg: number;
        fights: typeof war.fights;
    };
    const recipients = new Map<string, Recipient>();
    const key = (bg: number, id: string) => `${bg}:${id}`;
    function recipient(bg: number, player: Recipient["player"]) {
        const id = key(bg, player.id);
        const value = recipients.get(id) ?? { player, bg, fights: [] };
        recipients.set(id, value);
        return value;
    }
    for (const fight of war.fights) {
        if (fight.player && (!targetPlayerId || fight.player.id === targetPlayerId)) {
            recipient(fight.battlegroup, fight.player).fights.push(fight);
        }
        // A planner can explicitly send a support-only briefing.
        if (targetPlayerId) {
            for (const pf of fight.prefightChampions) {
                if (pf.player?.id === targetPlayerId) recipient(fight.battlegroup, pf.player);
            }
        }
    }
    if (targetPlayerId) {
        for (const extra of war.extraChampions) {
            if (extra.playerId === targetPlayerId) recipient(extra.battlegroup, extra.player);
        }
    }
    if (!recipients.size && (targetPlayerId || targetChannelId || !await prisma.warBriefing.count({
        where: { warId, battlegroup: targetBattlegroup },
    }))) {
        result.noData.push("No fights found for this war/battlegroup");
        return result;
    }

    // --- Fetch Roster Data for Attackers ---
    const allAttackerPlayerIds = new Set<string>();
    const allAttackerChampionIds = new Set<number>();

    war.fights.forEach(f => {
        if (f.playerId) allAttackerPlayerIds.add(f.playerId);
        if (f.attackerId) allAttackerChampionIds.add(f.attackerId);
    });
    war.extraChampions.forEach(e => {
        if (e.playerId) allAttackerPlayerIds.add(e.playerId);
        if (e.championId) allAttackerChampionIds.add(e.championId);
    });
    // Prefights can also have different players
    war.fights.forEach(f => {
        f.prefightChampions.forEach(pf => {
            if (pf.playerId) allAttackerPlayerIds.add(pf.playerId);
            if (pf.championId) allAttackerChampionIds.add(pf.championId);
        });
    });

    const rosterEntries = await prisma.roster.findMany({
        where: {
            playerId: { in: Array.from(allAttackerPlayerIds) },
            championId: { in: Array.from(allAttackerChampionIds) }
        },
        select: {
            playerId: true,
            championId: true,
            stars: true,
            rank: true,
            sigLevel: true,
            isAwakened: true
        },
        orderBy: [
            { stars: 'desc' },
            { rank: 'desc' }
        ]
    });

    // Map: playerId -> Map: championId -> { stars, rank, sigLevel, isAwakened } (Best one)
    const bestRosterMap = new Map<string, Map<number, { stars: number, rank: number, sigLevel: number, isAwakened: boolean }>>();
    rosterEntries.forEach(r => {
        if (!bestRosterMap.has(r.playerId)) bestRosterMap.set(r.playerId, new Map());
        const playerMap = bestRosterMap.get(r.playerId)!;
        if (!playerMap.has(r.championId)) {
            // Since it's ordered by stars desc, rank desc, the first one we see is the best
            playerMap.set(r.championId, { stars: r.stars, rank: r.rank, sigLevel: r.sigLevel, isAwakened: r.isAwakened });
        }
    });

    // Pre-process Prefights (Who places what)
    type PrefightTask = { champion: Champion; fight: (typeof war.fights)[number] };
    const playerPrefightTasks = new Map<string, PrefightTask[]>();
    for (const fight of war.fights) {
        if (fight.prefightChampions && fight.prefightChampions.length > 0) {
            for (const pf of fight.prefightChampions) {
                if (pf.playerId) {
                    const placerId = key(fight.battlegroup, pf.playerId);
                    if (!playerPrefightTasks.has(placerId)) playerPrefightTasks.set(placerId, []);
                    playerPrefightTasks.get(placerId)!.push({ champion: pf.champion, fight });
                }
            }
        }
    }

    // Prepare Channels and Threads
    const channelMap = {
        1: alliance.battlegroup1ChannelId,
        2: alliance.battlegroup2ChannelId,
        3: alliance.battlegroup3ChannelId
    };

    const threadCache = new Map<string, Map<string, ThreadChannel>>();
    const channelCache = new Map<string, TextChannel | null>();

    const getChannel = async (bg: number): Promise<TextChannel | null> => {
        const channelId = channelMap[bg as keyof typeof channelMap];
        if (!channelId) return null;

        if (channelCache.has(channelId)) return channelCache.get(channelId)!;

        try {
            const channel = await client.channels.fetch(channelId);
            if (channel && channel.isTextBased()) {
                channelCache.set(channelId, channel as TextChannel);
                return channel as TextChannel;
            }
        } catch (e) {
            logger.warn({ channelId, err: e }, 'warPlanDistributor: failed to fetch channel');
        }

        channelCache.set(channelId, null);
        return null;
    }

    const getThread = async (bg: number, playerName: string): Promise<ThreadChannel | null> => {
        const channelId = channelMap[bg as keyof typeof channelMap];
        if (!channelId) return null;

        // Populate cache for this channel if needed
        if (!threadCache.has(channelId)) {
            try {
                const channel = await getChannel(bg);
                if (!channel) {
                    threadCache.set(channelId, new Map());
                    return null;
                }

                // Fetch active threads
                const active = await channel.threads.fetch();

                const map = new Map<string, ThreadChannel>();
                active.threads.forEach(t => map.set(t.name.toLowerCase(), t));
                threadCache.set(channelId, map);
            } catch (e) {
                threadCache.set(channelId, new Map());
                return null;
            }
        }

        const existing = threadCache.get(channelId)?.get(playerName.toLowerCase());
        if (existing) return existing;

        // Attempt to create new thread
        try {
            const channel = await getChannel(bg);
            if (channel) {
                // Determine user ID to mention if possible, otherwise just name
                // We have playerObj available in the loop, but here we just have name.
                // Just create with name for now.
                const newThread = await channel.threads.create({
                    name: capitalize(playerName), // Capitalize for nicer display
                    type: ChannelType.PrivateThread,
                    autoArchiveDuration: 10080, // 1 week
                });

                // Update cache
                threadCache.get(channelId)?.set(playerName.toLowerCase(), newThread);
                return newThread;
            }
        } catch (e) {
            logger.error({ err: e, playerName }, `Failed to create thread for ${playerName}`);
        }

        return null;
    };

    // Prepare Map Data
    const mapType = war.mapType || WarMapType.STANDARD;
    const nodesData = mapType === WarMapType.BIG_THING ? warNodesDataBig : warNodesData;

    const bgColors: Record<number, string> = {
        1: alliance.battlegroup1Color || "#ef4444",
        2: alliance.battlegroup2Color || "#22c55e",
        3: alliance.battlegroup3Color || "#3b82f6"
    };

    // A custom channel is often used for review. Only official deliveries publish.
    const publishedGroups = new Set<number>();
    const publish = async (bg: number, playerId?: string) => {
        if (targetChannelId || war.status !== "PLANNING") return;
        try {
            await publishWarBriefings(war, bg, capturedAt, playerId);
            if (!playerId) publishedGroups.add(bg);
        } catch (error) {
            logger.error({ err: error, warId, bg, playerId }, "Failed to publish My War");
            result.errors.push(`Discord sent for BG ${bg}, but My War could not be updated.`);
        }
    };

    // --- Overview Map Distribution ---
    if (!targetPlayerId) {
        // Iterate over unique BGs in the current scope
        const distinctBgs = new Set<number>();
        if (targetBattlegroup) distinctBgs.add(targetBattlegroup);
        else {
            war.fights.forEach(f => distinctBgs.add(f.battlegroup));
        }

        for (const bg of distinctBgs) {
            try {
                let channel: TextChannel | null = null;

                if (targetChannelId) {
                    try {
                        const fetched = await client.channels.fetch(targetChannelId);
                        if (fetched && (fetched.type === ChannelType.GuildText || fetched.type === ChannelType.GuildAnnouncement)) {
                            channel = fetched as TextChannel;
                        }
                    } catch (e) {
                        result.errors.push(`Target channel ${targetChannelId} not found`);
                        continue;
                    }
                } else {
                    // Check config first
                    const channelId = channelMap[bg as keyof typeof channelMap];
                    if (!channelId) {
                        result.errors.push(`BG ${bg} channel not configured (use /alliance config-channels)`);
                        continue;
                    }

                    channel = await getChannel(bg);
                    if (!channel) {
                        result.errors.push(`BG ${bg} channel (ID: ${channelId}) not found or inaccessible`);
                        continue;
                    }
                }

                if (!channel) {
                    result.errors.push(`Could not determine channel for BG ${bg}`);
                    continue;
                }

                // Gather players and fights for this BG
                const bgFights = war.fights.filter(f => f.battlegroup === bg);
                if (bgFights.length === 0) continue;

                // Build Legend & Assignments using Global Colors
                const legend: LegendItem[] = [];
                const distinctPlayers = Array.from(new Set(bgFights.map(f => f.player?.ingameName))).filter(Boolean);

                // Sort for legend display (alphabetical is fine for legend, color is already fixed)
                distinctPlayers.sort().forEach((name) => {
                    const pObj = bgFights.find(f => f.player?.ingameName === name)?.player;
                    const pFights = bgFights.filter(f => f.player?.ingameName === name);

                    let pathLabel = "";
                    if (pFights.length > 0) {
                        if (mapType === WarMapType.BIG_THING) {
                            const nodes = pFights.map(f => f.node.nodeNumber).sort((a, b) => a - b);
                            pathLabel = `Node ${nodes.join(", ")}`;
                        } else {
                            const s1Paths = new Set<number>();
                            const s2Paths = new Set<number>();

                            pFights.forEach(f => {
                                const info = getPathInfo(f.node.nodeNumber);
                                if (info?.section === 1) s1Paths.add(info.path);
                                if (info?.section === 2) s2Paths.add(info.path);
                            });

                            const s1Str = s1Paths.size > 0 ? `P${Array.from(s1Paths).sort((a, b) => a - b).join(",")}` : "-";
                            const s2Str = s2Paths.size > 0 ? `P${Array.from(s2Paths).sort((a, b) => a - b).join(",")}` : "-";
                            pathLabel = `${s1Str} / ${s2Str}`;
                        }
                    }

                    // Collect assigned champions images (All types: Attacker, Prefight, Extra)
                    const assignedChampions: { url: string; class: any }[] = [];
                    const seenChampIds = new Set<number>();

                    // 1. Attackers from fights
                    pFights.forEach(f => {
                        if (f.attacker && f.attacker.images && !seenChampIds.has(f.attacker.id)) {
                            seenChampIds.add(f.attacker.id);
                            assignedChampions.push({
                                url: getChampionImageUrl(f.attacker.images, '64', 'primary'),
                                class: f.attacker.class
                            });
                        }
                    });

                    // 2. Prefights assigned to this player
                    // Need to check ALL fights in the war to see if this player placed a prefight
                    war.fights.forEach(f => {
                        if (f.prefightChampions) {
                            f.prefightChampions.forEach(pf => {
                                if (pf.playerId === pObj?.id && pf.champion && !seenChampIds.has(pf.champion.id)) {
                                    seenChampIds.add(pf.champion.id);
                                    if (pf.champion.images) {
                                        assignedChampions.push({
                                            url: getChampionImageUrl(pf.champion.images, '64', 'primary'),
                                            class: pf.champion.class
                                        });
                                    }
                                }
                            });
                        }
                    });

                    // 3. Extra Champions
                    war.extraChampions.forEach(e => {
                        if (e.playerId === pObj?.id && e.champion && !seenChampIds.has(e.champion.id)) {
                            seenChampIds.add(e.champion.id);
                            if (e.champion.images) {
                                assignedChampions.push({
                                    url: getChampionImageUrl(e.champion.images, '64', 'primary'),
                                    class: e.champion.class
                                });
                            }
                        }
                    });

                    if (pObj && globalColorMap.has(pObj.id)) {
                        legend.push({
                            name: name!,
                            color: globalColorMap.get(pObj.id)!,
                            championImage: pObj.avatar || undefined,
                            pathLabel,
                            assignedChampions
                        });
                    }
                });

                // Build assignments with colors
                const bgMap = bgNodeMaps.get(bg);
                const assignments = new Map<number, NodeAssignment>();
                if (bgMap) bgMap.forEach((v, k) => assignments.set(k, { ...v }));

                bgFights.forEach(f => {
                    if (f.player && globalColorMap.has(f.player.id)) {
                        const existing = assignments.get(f.node.nodeNumber) || { isTarget: false };
                        assignments.set(f.node.nodeNumber, {
                            ...existing,
                            assignedColor: globalColorMap.get(f.player.id)
                        });
                    }
                });

                // Generate Image with Accent Color
                const accentColor = bgColors[bg];
                const mapBuffer = await MapImageService.generateMapImage(mapType, nodesData, assignments, globalImageCache, legend, accentColor, bannedChampions);
                const mapFileName = `war-overview-bg${bg}.png`;
                const mapAttachment = new AttachmentBuilder(mapBuffer, { name: mapFileName });

                // Send to Channel
                const mapName = war.mapType === WarMapType.BIG_THING ? "Big Thing" : "Standard";
                const seasonInfo = `📅 Season ${war.season} | War ${war.warNumber || '?'} | Tier ${war.warTier}`;
                const matchInfo = `⚔️ ${alliance.name} vs ${war.enemyAlliance || 'Unknown Opponent'}`;
                const planLink = `${config.botBaseUrl}/planning/${war.id}`;

                const container = new ContainerBuilder().setAccentColor(parseInt(accentColor.replace('#', ''), 16));
                container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
                    `## 🗺️ Battlegroup ${bg} War Plan\n` +
                    `**${matchInfo}**\n` +
                    `${seasonInfo} (🗺️ ${mapName}) | [View Full Plan on Web](${planLink})`
                ));
                container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
                    new MediaGalleryItemBuilder()
                        .setDescription(`**Battlegroup ${bg} Overview**`)
                        .setURL(`attachment://${mapFileName}`)
                ));

                await channel.send({
                    components: [container],
                    flags: [MessageFlags.IsComponentsV2],
                    files: [mapAttachment]
                });

                logger.info(`Sent overview map to BG ${bg} channel`);
                result.sent.push(`BG ${bg} Map`);
                await publish(bg);

            } catch (e) {
                logger.error({ err: e, bg }, "Failed to distribute overview map");
                result.errors.push(`Failed to send the BG ${bg} overview map.`);
            }
        }
    }

    // If we are sharing to a specific channel (e.g. general chat), we stop here.
    // We don't want to spam individual threads.
    if (targetChannelId) return result;

    // Process each player
    for (const [recipientId, { player: playerObj, bg, fights }] of recipients) {
        const playerName = playerObj.ingameName.toLowerCase();

        const thread = await getThread(bg, playerName);

        const myPrefights = playerPrefightTasks.get(recipientId) || [];
        const myExtras = war.extraChampions.filter(e => e.playerId === playerObj.id && e.battlegroup === bg);

        // --- Generate Map Image ---
        const bgMap = bgNodeMaps.get(bg);
        const assignments = new Map<number, NodeAssignment>();

        // Copy BG map base state
        if (bgMap) {
            bgMap.forEach((val, key) => assignments.set(key, { ...val }));
        }

        // Mark player targets
        fights.forEach((f: any) => {
            const existing = assignments.get(f.node.nodeNumber) || { isTarget: false };
            assignments.set(f.node.nodeNumber, { ...existing, isTarget: true });
        });

        let mapAttachment: AttachmentBuilder | undefined;
        let mapMediaGallery: MediaGalleryBuilder | undefined;
        const accentColor = bgColors[bg];

        try {
            const mapBuffer = await MapImageService.generateMapImage(mapType, nodesData, assignments, globalImageCache, undefined, accentColor);
            const mapFileName = `war-plan-${playerObj.id}.png`; // Unique file name
            mapAttachment = new AttachmentBuilder(mapBuffer, { name: mapFileName });

            mapMediaGallery = new MediaGalleryBuilder().addItems(
                new MediaGalleryItemBuilder()
                    .setDescription(`**${playerObj.ingameName}'s War Plan Map**`)
                    .setURL(`attachment://${mapFileName}`)
            );
        } catch (e) {
            logger.error({ err: e }, "Failed to generate map image");
        }

        // --- Build Message ---
        const color = parseInt(accentColor.replace('#', ''), 16);
        const container = new ContainerBuilder().setAccentColor(color);
        const { pages, addSection } = personalPlanPages(container, color);

        // Add Media Gallery to the container if map was generated
        if (mapMediaGallery) {
            container.addMediaGalleryComponents(mapMediaGallery);
        }

        // 1. Header
        const mapName = war.mapType === WarMapType.BIG_THING ? "Big Thing" : "Standard";
        const seasonInfo = `📅 Season ${war.season} | War ${war.warNumber || '?'} | Tier ${war.warTier}`;
        const matchInfo = `⚔️ ${alliance.name} vs ${war.enemyAlliance || 'Unknown Opponent'}`;
        const planLink = `${config.botBaseUrl}/planning/${war.id}`;

        addSection(`## AW Plan for ${playerObj.ingameName}`, [
            `**${matchInfo}**`,
            `${seasonInfo} (🗺️ ${mapName}) | [View Full Plan on Web](${planLink})` +
                (war.status === "PLANNING" ? `\n[Open My War](${planLink}/my-war)` : ""),
        ]);
        container.addSeparatorComponents(new SeparatorBuilder());

        // 2. Team (Unique Attackers + Prefight Champs + Extra Champs)
        const resolveChampionEmoji = createChampionEmojiResolver(client);
        const attackers = new Map<number, Champion>();
        fights.forEach(({ attacker }) => {
            if (attacker) attackers.set(attacker.id, attacker);
        });
        myPrefights.forEach(({ champion }) => attackers.set(champion.id, champion));
        myExtras.forEach(({ champion }) => {
            if (champion) attackers.set(champion.id, champion);
        });

        if (attackers.size > 0) {
            const teamLines = Array.from(attackers.values(), champion => {
                const emoji = resolveChampionEmoji(champion);
                const roster = bestRosterMap.get(playerObj.id)?.get(champion.id);
                let info = "";
                if (roster) {
                    const awakened = roster.isAwakened || roster.sigLevel > 0;
                    const starSymbol = awakened ? "★" : "☆";
                    info = ` ${roster.stars}${starSymbol} R${roster.rank}`;
                }
                return `${emoji} **${champion.name}**${info}`;
            });

            addSection("**Your Team:**", [teamLines.join(" ")]);
        }

        // 3. Assignments
        const assignmentLines = fights.sort((a, b) => a.node.nodeNumber - b.node.nodeNumber).map(f => {
            const attackerEmoji = resolveChampionEmoji(f.attacker);
            const defenderEmoji = resolveChampionEmoji(f.defender);
            const node = f.node.nodeNumber;

            let line = `- Node ${node}: ${attackerEmoji} **${f.attacker?.name || 'Unknown'}** vs ${defenderEmoji} **${f.defender?.name || 'Unknown'}**`;

            if (f.prefightChampions.length > 0) {
                const prefightInfos = f.prefightChampions.map(p => {
                    const emoji = resolveChampionEmoji(p.champion);
                    if (p.player && p.player.id !== playerObj.id) {
                        return `${emoji} (by ${p.player.ingameName})`;
                    }
                    return emoji;
                });
                line += ` (Prefight: ${prefightInfos.join(' ')})`;
            }

            // Video Link Logic
            if (f.attackerId && f.defenderId) {
                const key = `${f.nodeId}-${f.defenderId}-${f.attackerId}`;
                const videos = videoMap.get(key);
                if (videos) {
                    // Include the player's own eligible recordings alongside teammates' videos.
                    const validVideos = videos.slice(0, 3);

                    if (validVideos.length > 0) {
                        const videoLinks = validVideos.map(v => {
                            const deathNote = v.death > 0 ? ` (💀 ${v.death})` : '';
                            const videoLink = `${config.botBaseUrl}/war-videos/${v.videoId}`;
                            const cleanPlayerName = stripEmojis(v.playerName);
                            return `🎥 [${cleanPlayerName}${deathNote}](${videoLink})`;
                        });
                        line += ` | ${videoLinks.join(' ')}`;
                    }
                }
            }

            line += masteryLines(f.masteryRequirements);
            if (f.notes) line += `\n  > *${f.notes}*`;

            return line;
        });

        addSection("**Assignments**", assignmentLines.length ? assignmentLines : [""]);

        // 4. Pre-fights to Place
        if (myPrefights.length > 0) {
            const pfLines = myPrefights.map(({ champion, fight }) => {
                const champEmoji = resolveChampionEmoji(champion);
                const defenderEmoji = resolveChampionEmoji(fight.defender);
                const targetPlayer = fight.player?.ingameName || 'Unknown';
                const owner = targetPlayer.toLowerCase() === playerName ? 'my' : `${targetPlayer}'s`;
                return `- ${champEmoji} **${champion.name}** for ${owner} ${defenderEmoji} **${fight.defender?.name || 'Unknown'}** on Node ${fight.node.nodeNumber}`;
            });
            addSection("**Pre-Fights to Place**", pfLines);
        }
        const lastPage = pages[pages.length - 1];
        lastPage.addSeparatorComponents(new SeparatorBuilder());
        // 5. Upload Button
        const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setCustomId(`generate_upload_link:${war.id}:${playerObj.id}`)
                .setLabel("Add/Upload Video(s) to CereBro")
                .setStyle(ButtonStyle.Primary)
        );
        lastPage.addActionRowComponents(actionRow);

        const sendPages = async (send: (message: MessageCreateOptions) => Promise<unknown>) => {
            for (const page of pages) {
                await send({
                    components: [page],
                    flags: [MessageFlags.IsComponentsV2],
                    files: page === container && mapAttachment ? [mapAttachment] : [],
                });
            }
        };

        try {
            if (thread) {
                await sendPages(message => thread.send(message));

                // Add player to thread if they have a discord ID and are not already in it
                if (playerObj.discordId) {
                    try {
                        await thread.members.add(playerObj.discordId);
                    } catch (e) {
                        // Ignore if already member or cant add
                    }
                }
            } else if (playerObj.discordId) {
                // FALLBACK: Send via DM
                try {
                    const user = await client.users.fetch(playerObj.discordId);
                    if (user) {
                        await sendPages(message => user.send(message));
                        logger.info({ playerName }, "Sent war plan via DM (fallback)");
                    } else {
                        throw new Error("User not found for DM");
                    }
                } catch (dmErr) {
                    logger.error({ err: dmErr, playerName }, "Failed to send DM fallback");
                    throw new Error(`Thread unavailable and DM failed: ${dmErr instanceof Error ? dmErr.message : String(dmErr)}`);
                }
            } else {
                result.notFound.push(playerObj.ingameName);
                continue;
            }

            result.sent.push(playerObj.ingameName);
            if (!publishedGroups.has(bg)) await publish(bg, playerObj.id);
        } catch (e) {
            result.errors.push(`Failed to send to ${playerName}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    return result;
}

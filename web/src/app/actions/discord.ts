'use server'

import { isCleanupCandidate } from "../admin/discord/guilds";
import { prisma } from "@/lib/prisma";
import { requireBotAdmin } from "@/lib/auth-helpers";
import { revalidatePath } from "next/cache";
import { BotJobType } from "@prisma/client";
import { config } from "@cerebro/core/config";
import { getFromCache } from "@/lib/cache";
import { withActionContext } from "@/lib/with-request-context";
import logger from "@/lib/logger";

export interface DiscordGuild {
    id: string;
    name: string;
    icon: string | null;
    owner: boolean;
    permissions: string;
    features: string[];
    approximate_member_count?: number;
    approximate_presence_count?: number;
    alliances?: {
        id: string;
        name: string;
        playerCount: number;
    }[];
}

async function fetchWithRetry(url: string, options: RequestInit, retries = 2, timeout = 10000): Promise<Response> {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeout);

    try {
        const signal = options.signal 
            ? AbortSignal.any([options.signal, controller.signal]) 
            : controller.signal;

        const response = await fetch(url, {
            ...options,
            signal
        });

        clearTimeout(timerId);

        if (response.status === 429 && retries > 0) {
            const retryAfter = parseInt(response.headers.get('Retry-After') || '1') * 1000;
            logger.warn({ url, retryAfter, retries }, "Discord rate limit hit, retrying");
            await new Promise(resolve => setTimeout(resolve, retryAfter));
            return fetchWithRetry(url, options, retries - 1, timeout);
        }

        return response;
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError' && retries > 0) {
            logger.warn({ url, timeout, retries }, "Discord fetch timed out, retrying");
            return fetchWithRetry(url, options, retries - 1, timeout);
        }
        throw error;
    } finally {
        clearTimeout(timerId);
    }
}

/**
 * Splits an array into chunks of a given size.
 */
function chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
        chunks.push(array.slice(i, i + size));
    }
    return chunks;
}

// Unknown counts must stay distinct from zero for cleanupSmallGuilds.
function memberCount(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export const getDiscordGuilds = withActionContext('getDiscordGuilds', async () => {
    await requireBotAdmin("MANAGE_SYSTEM");

    if (!config.BOT_TOKEN) {
        throw new Error("BOT_TOKEN not configured");
    }

    return getFromCache('discord-guilds-detailed', 900, async () => {
        const headers = { Authorization: `Bot ${config.BOT_TOKEN}` };
        const response = await fetchWithRetry('https://discord.com/api/v10/users/@me/guilds?with_counts=true', { headers });

        if (!response.ok) {
            throw new Error(`Failed to fetch guilds: ${response.statusText} (${response.status})`);
        }

        const guilds = await response.json() as DiscordGuild[];

        // Fetch all alliances with their member counts from DB
        const dbAlliances = await prisma.alliance.findMany({
            where: { guildId: { in: guilds.map(g => g.id) } },
            select: {
                id: true,
                name: true,
                guildId: true,
                _count: {
                    select: { members: true }
                }
            }
        });

        // Group alliances by guildId
        const allianceGroupByGuild = dbAlliances.reduce((acc, alliance) => {
            if (!alliance.guildId) return acc;
            if (!acc[alliance.guildId]) acc[alliance.guildId] = [];
            acc[alliance.guildId].push({
                id: alliance.id,
                name: alliance.name,
                playerCount: alliance._count.members
            });
            return acc;
        }, {} as Record<string, { id: string, name: string, playerCount: number }[]>);

        const detailedGuilds: DiscordGuild[] = guilds.map(guild => ({
            ...guild,
            approximate_member_count: memberCount(guild.approximate_member_count),
            alliances: allianceGroupByGuild[guild.id] || []
        }));

        // Only request details where Discord omitted a usable count.
        const missingCounts = detailedGuilds.filter(guild => guild.approximate_member_count === undefined);
        for (const [index, chunk] of chunkArray(missingCounts, 10).entries()) {
            if (index > 0) await new Promise(resolve => setTimeout(resolve, 100));
            await Promise.all(chunk.map(async (guild) => {
                try {
                    const detailRes = await fetchWithRetry(`https://discord.com/api/v10/guilds/${guild.id}?with_counts=true`, { headers });

                    if (detailRes.ok) {
                        const data = await detailRes.json();
                        guild.approximate_member_count = memberCount(data.approximate_member_count);
                        guild.features = data.features || guild.features;
                        guild.icon = data.icon || guild.icon;
                    } else if (detailRes.status === 429) {
                        logger.error({ guildId: guild.id }, "Persistent Discord rate limit after retries");
                    }
                } catch (e) {
                    logger.error({ err: e, guildId: guild.id }, "Failed to fetch Discord guild details");
                }
            }));
        }

        return detailedGuilds.sort((a, b) => (a.approximate_member_count || 0) - (b.approximate_member_count || 0));
    });
});

export const leaveDiscordGuild = withActionContext('leaveDiscordGuild', async (guildId: string, skipRevalidate = false) => {
    await requireBotAdmin("MANAGE_SYSTEM");

    // Protection for GLOBAL alliance
    const globalAlliance = await prisma.alliance.findFirst({
        where: { guildId, id: 'GLOBAL' },
        select: { id: true }
    });

    if (globalAlliance) {
        throw new Error("Cannot leave the GLOBAL alliance server.");
    }

    await prisma.botJob.create({
        data: {
            type: 'LEAVE_GUILD' as BotJobType,
            payload: { guildId },
            status: 'PENDING'
        }
    });

    if (!skipRevalidate) {
        revalidatePath('/admin/discord');
    }
    return { success: true };
});

export const cleanupSmallGuilds = withActionContext('cleanupSmallGuilds', async () => {
    const guilds = await getDiscordGuilds();
    const smallGuilds = guilds.filter(isCleanupCandidate);

    let count = 0;
    for (const guild of smallGuilds) {
        try {
            await leaveDiscordGuild(guild.id, true);
            count++;
        } catch (e) {
            logger.error({ err: e, guildId: guild.id }, "Failed to queue Discord guild leave");
        }
    }

    revalidatePath('/admin/discord');
    return { success: true, count };
});

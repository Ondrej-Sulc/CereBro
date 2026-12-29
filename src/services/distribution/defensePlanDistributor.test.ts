import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelType, ComponentType, type Client, type ContainerBuilder } from 'discord.js';
import { getWarMapNodeNumbers } from '../../domain/war-map';
import { distributeDefensePlan } from './defensePlanDistributor';

const db = vi.hoisted(() => ({
    latest: vi.fn(), byId: vi.fn(), roster: vi.fn(), champion: vi.fn(),
}));
vi.mock('../prismaService', () => ({ prisma: {
    alliance: { findUnique: async () => ({
        id: 'alliance', guildId: 'guild', battlegroup1ChannelId: 'bg1', battlegroup2ChannelId: 'bg2', battlegroup3ChannelId: 'bg3',
    }) },
    warDefensePlan: { findFirst: db.latest, findUnique: db.byId },
    roster: { findMany: db.roster },
    champion: { findUnique: db.champion },
} }));
vi.mock('../mapImageService', () => ({ MapImageService: {
    getPlayerPalette: () => ['#123456'],
    preloadImages: async () => new Map(),
    generateMapImage: async () => Buffer.from('test map'),
} }));
vi.mock('../applicationEmojiService', () => ({
    getApplicationEmojiMarkupByName: (name: string) => name === 'Gentle' ? '<a:Gentle:123>' : null,
}));
vi.mock('../loggerService', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../config', () => ({ config: { botBaseUrl: 'https://cerebro.example' } }));

const defenders = [
    { id: 1, name: 'Gentle', discordEmoji: '<:Gentle:1>' },
    { id: 2, name: 'Baron Zemo', discordEmoji: 'Zemo' },
    { id: 3, name: 'Storm', discordEmoji: '<:Storm:789>' },
    { id: 4, name: 'Bishop', discordEmoji: null },
    { id: 5, name: 'Cable', discordEmoji: 'Cable' },
];
const nodes = getWarMapNodeNumbers('STANDARD');
const plan = { id: 'plan', name: 'Test Defense', allianceId: 'alliance', mapType: 'STANDARD' };
function placement(index: number, defender: typeof defenders[number] | null = defenders[index % 5]) {
    const playerId = `p${Math.floor(index / 5)}`;
    return {
        battlegroup: Math.floor(index / 50) + 1, node: { nodeNumber: nodes[index % 50] },
        playerId, player: { id: playerId, ingameName: playerId, discordId: `discord-${playerId}` },
        defender, defenderId: defender?.id ?? null, starLevel: 7,
    };
}

type Message = { components: ContainerBuilder[] };
const personal = vi.fn<(message: Message) => Promise<void>>();
const overview = vi.fn();
const createThread = vi.fn();
const guilds = [
    { available: true, emojis: { cache: [
        { name: 'Gentle', toString: () => '<:Gentle:999>' },
        { name: 'Zemo', toString: () => '<:Zemo:456>' },
    ] } },
    { available: true, emojis: { cache: [{ name: 'Zemo', toString: () => '<a:Zemo:777>' }] } },
];
const client = {
    channels: { fetch: async () => ({
        id: 'parent', guildId: 'guild', type: ChannelType.GuildText, isTextBased: () => true, send: overview,
        threads: { fetch: async () => ({ threads: [] }), create: createThread },
    }) },
    users: { fetch: vi.fn() },
    guilds: { cache: { values: vi.fn(() => guilds.values()) } },
};
const distribute = (planId?: string, channelId?: string) =>
    distributeDefensePlan(client as unknown as Client, plan.allianceId, undefined, planId, channelId);

function assignments(message: Message) {
    return message.components[0].toJSON().components
        .filter(c => c.type === ComponentType.TextDisplay).map(c => c.content).at(-1);
}

describe('defense plan emojis', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        db.roster.mockResolvedValue([]);
        createThread.mockImplementation(async ({ name }) => {
            const members = new Map<string, object>();
            return {
                name, type: ChannelType.PrivateThread, parentId: 'parent', send: personal,
                members: { add: async (id: string) => members.set(id, {}), fetch: async () => members },
            };
        });
    });

    it('requires confirmed membership on new private threads and sends a DM on failure', async () => {
        db.latest.mockResolvedValue({ ...plan, placements: [placement(0)] });
        const add = vi.fn();
        createThread.mockResolvedValue({
            type: ChannelType.PrivateThread, parentId: 'parent', send: personal,
            members: { add, fetch: async () => new Map() },
        });
        const send = vi.fn();
        client.users.fetch.mockResolvedValue({ send });
        const result = await distribute();
        expect(add).toHaveBeenCalledWith('discord-p0');
        expect(personal).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledOnce();
        expect(result.sent).toContain('p0');
    });

    it('keeps same-name players in different battlegroups separate', async () => {
        const first = placement(0);
        const second = placement(51);
        second.player.ingameName = first.player.ingameName.toUpperCase();
        db.latest.mockResolvedValue({ ...plan, placements: [first, second] });
        await distribute();
        expect(personal).toHaveBeenCalledTimes(2);
        expect(assignments(personal.mock.calls[0][0])).not.toContain('Baron Zemo');
        expect(assignments(personal.mock.calls[1][0])).not.toContain('Gentle');
    });

    it('sends 150 placements across three battlegroups without waiting for champion lookups', async () => {
        db.latest.mockResolvedValue({ ...plan, placements: Array.from({ length: 150 }, (_, i) => placement(i)) });
        db.champion.mockImplementation(async ({ where }) => {
            await new Promise(resolve => setTimeout(resolve, 10));
            return defenders.find(d => d.name === where.name);
        });

        const result = await distribute();
        expect(result.errors).toEqual([]);
        expect(db.latest.mock.calls[0][0].include.placements.include.defender).toBeTruthy();
        expect(overview).toHaveBeenCalledTimes(3);
        expect(personal).toHaveBeenCalledTimes(30);
        for (const [i, [message]] of personal.mock.calls.entries()) {
            const offset = (i % 10) * 5;
            expect(assignments(message)).toBe([
                '**Your Assignments:**',
                `- **Node ${nodes[offset]}**: <a:Gentle:123> **Gentle** 7☆`,
                `- **Node ${nodes[offset + 1]}**: <:Zemo:456> **Baron Zemo** 7☆`,
                `- **Node ${nodes[offset + 2]}**: <:Storm:789> **Storm** 7☆`,
                `- **Node ${nodes[offset + 3]}**:  **Bishop** 7☆`,
                `- **Node ${nodes[offset + 4]}**: Cable **Cable** 7☆`,
            ].join('\n'));
        }
        expect(db.champion.mock.calls).toHaveLength(0);
        expect(client.guilds.cache.values).toHaveBeenCalledOnce();
    });

    it('keeps unknown markup per defender and refreshes the first matching guild on the next distribution', async () => {
        db.latest.mockResolvedValue({ ...plan, placements: [
            placement(0, { ...defenders[0], discordEmoji: '<a:Storm:101>' }),
            placement(1, { ...defenders[1], discordEmoji: '<:Zemo:1>' }),
            placement(2),
        ] });

        await distribute();
        expect(assignments(personal.mock.calls[0][0])).toBe([
            '**Your Assignments:**',
            `- **Node ${nodes[0]}**: <a:Storm:101> **Gentle** 7☆`,
            `- **Node ${nodes[1]}**: <:Zemo:456> **Baron Zemo** 7☆`,
            `- **Node ${nodes[2]}**: <:Storm:789> **Storm** 7☆`,
        ].join('\n'));

        client.guilds.cache.values.mockImplementation(() => guilds.slice(1).values());
        await distribute();
        expect(assignments(personal.mock.calls[1][0])).toContain('<a:Zemo:777> **Baron Zemo**');
        expect(client.guilds.cache.values).toHaveBeenCalledTimes(2);
    });

    it('keeps sorted assignments, ranks and missing defenders in fallback DMs when champion reads fail', async () => {
        db.byId.mockResolvedValue({ ...plan, placements: [placement(1, null), placement(0)] });
        db.roster.mockResolvedValue([{ playerId: 'p0', championId: 1, stars: 7, rank: 4, sigLevel: 1 }]);
        db.champion.mockRejectedValue(new Error('Champion lookup failed'));
        createThread.mockRejectedValue(new Error('Cannot create thread'));
        client.users.fetch.mockResolvedValue({ send: personal });

        expect(await distribute(plan.id)).toEqual({ sent: ['BG 1', 'p0'], errors: [], notFound: [], noData: [] });
        expect(client.users.fetch).toHaveBeenCalledWith('discord-p0');
        expect(client.guilds.cache.values).not.toHaveBeenCalled();
        expect(assignments(personal.mock.calls[0][0])).toBe(
            `**Your Assignments:**\n- **Node ${nodes[0]}**: <a:Gentle:123> **Gentle** 7★ R4\n` +
            `- **Node ${nodes[1]}**:  **Unknown Champion** 7☆`);
        expect(db.champion).not.toHaveBeenCalled();
    });

    it('uses the loaded defender snapshot and picks up edits on the next distribution', async () => {
        const updated = { ...defenders[0], discordEmoji: '<:Updated:321>' };
        db.champion.mockResolvedValue(updated);
        db.latest.mockResolvedValueOnce({ ...plan, placements: [placement(0)] })
            .mockResolvedValueOnce({ ...plan, placements: [placement(0, updated)] });

        await distribute();
        await distribute();
        expect(assignments(personal.mock.calls[0][0])).toContain('<a:Gentle:123> **Gentle**');
        expect(assignments(personal.mock.calls[1][0])).toContain('<:Updated:321> **Gentle**');
        expect(db.champion).not.toHaveBeenCalled();
    });

    it('keeps channel overrides overview-only', async () => {
        db.latest.mockResolvedValue({ ...plan, placements: [placement(0)] });
        expect((await distribute(undefined, 'preview')).sent).toEqual(['BG 1']);
        expect(overview).toHaveBeenCalledOnce();
        expect(createThread).not.toHaveBeenCalled();
        expect(client.guilds.cache.values).not.toHaveBeenCalled();
        expect(db.champion).not.toHaveBeenCalled();
    });
});

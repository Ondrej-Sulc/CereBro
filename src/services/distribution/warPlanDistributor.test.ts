import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChannelType, ComponentType, type ChatInputCommandInteraction, type Client, type ContainerBuilder } from 'discord.js';
import { WarMapType, type WarVideo } from '@prisma/client';
import { distributeWarPlan } from './warPlanDistributor';
import { handleDetails } from '../../commands/aw/details';
import { getEmoji } from '../../commands/aw/utils';

const db = vi.hoisted(() => ({
    alliance: vi.fn(), war: vi.fn(), tactic: vi.fn(), bans: vi.fn(),
    players: vi.fn(), history: vi.fn(), roster: vi.fn(), publish: vi.fn(),
    champion: vi.fn(), player: vi.fn(), activeWar: vi.fn(),
}));
vi.mock('./publishWarBriefings', () => ({ publishWarBriefings: db.publish }));
vi.mock('../prismaService', () => ({ prisma: {
    alliance: { findUnique: db.alliance }, war: { findUnique: db.war, findFirst: db.activeWar },
    warTactic: { findFirst: db.tactic }, seasonBan: { findMany: db.bans },
    player: { findMany: db.players, findFirst: db.player }, warFight: { findMany: db.history },
    champion: { findUnique: db.champion },
    roster: { findMany: db.roster },
} }));
vi.mock('../mapImageService', () => ({ MapImageService: {
    getPlayerPalette: () => ['#123456'],
    preloadImages: async () => new Map(),
    generateMapImage: async () => Buffer.from('test map'),
} }));
vi.mock('../../utils/allianceHelper', () => ({ getAlliance: db.alliance }));
vi.mock('../applicationEmojiService', () => ({
    getApplicationEmojiMarkupByName: (name: string) => name === 'Gentle' ? '<a:Gentle:123>' : null,
}));
vi.mock('../loggerService', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../config', () => ({ config: { botBaseUrl: 'https://cerebro.example' } }));

const player = { id: 'assigned-player', ingameName: 'Assigned Player', discordId: 'discord-player', battlegroup: 1 };
const alliance = { guildId: 'guild', id: 'alliance-one', name: 'Test Alliance', battlegroup1ChannelId: null };
const fight = {
    id: 'planned-fight', nodeId: 7, attackerId: 101, defenderId: 102,
    battlegroup: 1, playerId: player.id, player, prefightChampions: [],
    node: { id: 7, nodeNumber: 7 },
    attacker: { id: 101, name: 'Gentle', class: 'MUTANT', images: null, tags: [] },
    defender: { id: 102, name: 'Baron Zemo', class: 'SKILL', images: null, tags: [] },
};
const war = {
    id: 'planned-war', allianceId: alliance.id, enemyAlliance: 'Opponent',
    season: 70, warNumber: 11, warTier: 1, mapType: WarMapType.BIG_THING, status: 'PLANNING',
    fights: [fight], extraChampions: [], bans: [],
};

function video(id: string, overrides: Partial<WarVideo> = {}): WarVideo {
    return { id, url: `https://video.example/${id}`, gcsUrl: null, description: null,
        visibility: 'public', status: 'PUBLISHED', submittedById: player.id,
        createdAt: new Date('2026-10-30T12:00:00Z'), updatedAt: new Date('2026-10-30T12:00:00Z'),
        ...overrides,
    };
}

function historicalFight(clips: WarVideo[], owner = player, allianceId = alliance.id, death = 0) {
    return { nodeId: fight.nodeId, attackerId: fight.attackerId, defenderId: fight.defenderId,
        death, player: owner, war: { allianceId }, video: clips[0] ?? null,
        recordings: clips.map((clip, position) => ({ position, video: clip })),
    };
}

type PlanMessage = { components: ContainerBuilder[] };
const dmSend = vi.fn<(message: PlanMessage) => Promise<void>>();
const threadSend = vi.fn<(message: PlanMessage) => Promise<void>>();
const thread = {
    type: ChannelType.PrivateThread, parentId: 'parent', client: { user: { id: 'bot' } },
    name: player.ingameName, send: threadSend, members: { add: vi.fn(), fetch: vi.fn() },
};
const parent = { id: 'parent', guildId: 'guild', type: ChannelType.GuildText };
const guild = {
    available: true,
    emojis: { cache: [
        { name: 'Gentle', toString: () => '<:Gentle:999>' },
        { name: 'Zemo', toString: () => '<:Zemo:456>' },
    ] },
};
const client = {
    users: { fetch: vi.fn() }, channels: { fetch: vi.fn() },
    guilds: { cache: { values: vi.fn(() => [guild].values()) } },
};

beforeEach(() => {
    vi.resetAllMocks();
    db.alliance.mockResolvedValue(alliance);
    db.war.mockResolvedValue(war);
    db.tactic.mockResolvedValue(null);
    db.bans.mockResolvedValue([]);
    db.players.mockResolvedValue([player]);
    db.roster.mockResolvedValue([]);
    dmSend.mockResolvedValue(undefined);
    threadSend.mockResolvedValue(undefined);
    thread.members.fetch.mockResolvedValue(new Map([[player.discordId, {}], ['bot', {}]]));
    client.users.fetch.mockResolvedValue({ send: dmSend });
    client.channels.fetch.mockResolvedValue({ ...parent, isTextBased: () => true,
        threads: { fetch: async () => ({ threads: new Map([['player-thread', thread]]) }) },
    });
});

async function assignments(delivery: 'dm' | 'thread' = 'dm') {
    if (delivery === 'thread') db.alliance.mockResolvedValue({ ...alliance, battlegroup1ChannelId: 'bg-channel' });
    const result = await distributeWarPlan(client as unknown as Client, alliance.id, war.id, 1, player.id);
    expect(result.errors).toEqual([]);
    expect(result.sent).toEqual([player.ingameName]);
    const send = delivery === 'thread' ? threadSend : dmSend;
    expect(send).toHaveBeenCalledOnce();
    return send.mock.calls[0][0].components[0].toJSON().components
        .filter(component => component.type === ComponentType.TextDisplay)
        .map(component => component.content)
        .find(content => content.startsWith('**Assignments**'))!;
}

const masteryRequirements = [
    { id: 'deep-wounds', mode: 'required', rank: 5 },
    { id: 'recoil', mode: 'disabled', rank: 0 },
    { id: 'assassin', mode: 'recommended', rank: 1 },
];
const masteryText = '- 🔒 **Required** · Deep Wounds 5/5\n  - 🚫 **Disabled** · Recoil\n  - 💡 **Recommended** · Assassin 1+';

describe('private war delivery', () => {
    it.each(['public', 'wrong recipient', 'extra member'])('avoids a matching thread with %s', async reason => {
        db.alliance.mockResolvedValue({ ...alliance, battlegroup1ChannelId: 'parent' });
        db.history.mockResolvedValue([]);
        if (reason === 'wrong recipient') thread.members.fetch.mockResolvedValue(new Map([['other', {}]]));
        if (reason === 'extra member') thread.members.fetch.mockResolvedValue(new Map([[player.discordId, {}], ['other', {}]]));
        const add = vi.fn().mockRejectedValue(new Error('Cannot add recipient'));
        const created = { ...thread, members: { add } };
        const existing = reason === 'public' ? { ...thread, type: ChannelType.PublicThread } : thread;
        client.channels.fetch.mockResolvedValue({ ...parent, isTextBased: () => true,
            threads: { fetch: async () => ({ threads: [existing] }), create: async () => created },
        });
        dmSend.mockRejectedValueOnce(new Error('DM disabled'));
        const result = await distributeWarPlan(client as unknown as Client, alliance.id, war.id, 1, player.id);
        expect(threadSend).not.toHaveBeenCalled();
        expect(thread.members.add).not.toHaveBeenCalled();
        expect(add).toHaveBeenCalledWith(player.discordId);
        expect(result.sent).toEqual([]);
        expect(db.publish).not.toHaveBeenCalled();
    });

    it('does not resolve a player by a public thread name for /aw details', async () => {
        await handleDetails({ guild: {}, deferReply: vi.fn(), editReply: vi.fn(),
            channel: { ...thread, type: ChannelType.PublicThread, isThread: () => true },
        } as unknown as ChatInputCommandInteraction);
        expect(db.player).not.toHaveBeenCalled();
    });
});

describe('war plan emojis', () => {
    const attackers = [
        { ...fight.attacker, discordEmoji: '<:Gentle:1>' },
        { ...fight.attacker, id: 103, name: 'Storm', discordEmoji: 'Storm' },
        { ...fight.attacker, id: 104, name: 'Bishop', discordEmoji: null },
    ];
    const defender = { ...fight.defender, discordEmoji: 'Zemo' };
    const fightsFor = (member: typeof player, offset = 0) => Array.from({ length: 5 }, (_, i) => {
        const attacker = attackers[i % attackers.length];
        const nodeId = offset + i + 1;
        return { ...fight, player: member, playerId: member.id, battlegroup: member.battlegroup,
            attacker, attackerId: attacker.id, defender, nodeId, node: { nodeNumber: nodeId, allocations: [] } };
    });

    beforeEach(() => {
        db.alliance.mockResolvedValue({ ...alliance, battlegroup1Color: '#123456',
            battlegroup1ChannelId: 'bg1', battlegroup2ChannelId: 'bg2', battlegroup3ChannelId: 'bg3' });
        db.player.mockResolvedValue(player);
        db.activeWar.mockResolvedValue(war);
        db.history.mockResolvedValue([]);
        db.champion.mockImplementation(async ({ where }) => {
            await new Promise(resolve => setTimeout(resolve, 10));
            return [...attackers, defender].find(c => c.name === where.name) ?? null;
        });
    });

    async function details(fights: unknown[]) {
        db.history.mockResolvedValueOnce(fights);
        const editReply = vi.fn();
        await handleDetails({ guild: {}, deferReply: vi.fn(), editReply, options: { getString: () => null },
            channel: { ...thread, parentId: 'bg1', name: player.ingameName, isThread: () => true },
        } as unknown as ChatInputCommandInteraction);
        expect(editReply).toHaveBeenCalledOnce();
        return editReply.mock.calls[0][0].components[0].toJSON().components.map((c: { content: string }) => c.content);
    }

    it('sends three battlegroups without per-team or per-fight champion reads', async () => {
        const players = Array.from({ length: 30 }, (_, i) => ({
            ...player, id: `p${i}`, ingameName: `Player ${i}`, battlegroup: Math.floor(i / 10) + 1,
        }));
        db.players.mockResolvedValue(players);
        db.war.mockResolvedValue({ ...war, fights: players.flatMap((p, i) => fightsFor(p, (i % 10) * 5)) });
        const overview = vi.fn();
        client.channels.fetch.mockResolvedValue({ ...parent, isTextBased: () => true, send: overview,
            threads: { fetch: async () => ({ threads: players.map(p => ({ ...thread, name: p.ingameName })) }) } });
        const result = await distributeWarPlan(client as unknown as Client, alliance.id, war.id);
        expect(result.errors).toEqual([]);
        expect(overview).toHaveBeenCalledTimes(3);
        expect(threadSend).toHaveBeenCalledTimes(30);
        expect(client.guilds.cache.values).toHaveBeenCalledTimes(30);
        for (const [message] of threadSend.mock.calls) {
            const text = message.components[0].toJSON().components
                .filter(c => c.type === ComponentType.TextDisplay).map(c => c.content);
            expect(text[1]).toBe('**Your Team:**\n<a:Gentle:123> **Gentle** Storm **Storm**  **Bishop**');
            expect(text[2].match(/<:Zemo:456> \*\*Baron Zemo\*\*/g)).toHaveLength(5);
        }
        expect(db.champion.mock.calls).toHaveLength(0);
    });

    it('shares the guild index across markup and bare names but keeps unknowns per champion', async () => {
        const attacker = { ...attackers[0], discordEmoji: '<:Missing:1>' };
        const fights = fightsFor(player).map((f, index) => ({
            ...f, attacker, attackerId: attacker.id,
            defender: { ...defender, discordEmoji: index ? 'Zemo' : '<a:Zemo:1>' },
        }));
        db.war.mockResolvedValue({ ...war, fights });
        const lines = await assignments('thread');
        expect(lines.match(/<:Missing:1> \*\*Gentle\*\* vs <:Zemo:456>/g)).toHaveLength(5);
        expect(client.guilds.cache.values).toHaveBeenCalledOnce();
    });

    it('renders five /aw details fights with the no-client emoji rules', async () => {
        const lines = await details(fightsFor(player));
        expect(lines).toHaveLength(6);
        expect(lines[1]).toBe('**Node 1**\n- <:Gentle:1> **Gentle** vs  **Baron Zemo**\n');
        expect(lines[2]).toContain('-  **Storm** vs  **Baron Zemo**');
        expect(db.champion.mock.calls).toHaveLength(0);
    });

    it('includes planner rules in /aw details before the fight note', async () => {
        const lines = await details([{ ...fightsFor(player)[0], masteryRequirements, notes: 'Watch the timer' }]);
        expect(lines[1]).toContain('  ' + masteryText + '\n- Note: Watch the timer');
    });

    it('keeps prefights, extras and unassigned slots readable when champion lookups fail', async () => {
        db.champion.mockRejectedValue(new Error('Connection dropped'));
        const teammate = { ...player, id: 'other', ingameName: 'Teammate' };
        const support = { id: 105, name: 'Support', discordEmoji: '<a:Zemo:1>' };
        const extra = { id: 106, name: 'Extra', discordEmoji: '<:Extra:789>' };
        const own = { ...fightsFor(player)[0], attacker: null, attackerId: null, defender: null, defenderId: null,
            prefightChampions: [
                { champion: support, championId: support.id, player, playerId: player.id },
                { champion: { ...attackers[0], discordEmoji: 'Gentle' }, championId: 101, player: teammate, playerId: teammate.id },
            ] };
        const other = { ...fightsFor(teammate)[1],
            prefightChampions: [{ champion: support, championId: support.id, player, playerId: player.id }] };
        db.war.mockResolvedValue({ ...war, fights: [own, other],
            extraChampions: [{ champion: extra, championId: extra.id, player, playerId: player.id, battlegroup: 1 }] });
        const lines = await details([own]);
        await assignments('thread');
        const text = threadSend.mock.calls[0][0].components[0].toJSON().components
            .filter(c => c.type === ComponentType.TextDisplay).map(c => c.content);
        expect(text.slice(1)).toEqual([
            '**Your Team:**\n<:Zemo:456> **Support** <:Extra:789> **Extra**',
            '**Assignments**\n- Node 1:  **Unknown** vs  **Unknown** (Prefight: <:Zemo:456> <a:Gentle:123> (by Teammate))',
            "**Pre-Fights to Place**\n- <:Zemo:456> **Support** for my  **Unknown** on Node 1\n" +
                "- <:Zemo:456> **Support** for Teammate's <:Zemo:456> **Baron Zemo** on Node 2",
        ]);
        expect(lines[1]).toBe(
            '**Node 1**\n-  **Any** vs  **Unknown** (Prefight: <a:Zemo:1> Support, <a:Gentle:123> Gentle)\n');
        expect(db.champion.mock.calls).toHaveLength(0);
    });

    it('still resolves name-only callers through Prisma', async () => {
        db.champion.mockResolvedValueOnce(attackers[0]).mockResolvedValueOnce(null);
        expect(await getEmoji('Gentle', client as unknown as Client)).toBe('<a:Gentle:123>');
        expect(db.champion).toHaveBeenCalledWith({ where: { name: 'Gentle' } });
        expect(await getEmoji('Missing')).toBe('');
        expect(await getEmoji('')).toBe('');
        expect(db.champion).toHaveBeenCalledTimes(2);
    });
});

describe('My War delivery', () => {
    beforeEach(() => { db.history.mockResolvedValue([]); });
    it.each(['dm', 'thread'] as const)('shows rules only under the assigned fight in a %s', async delivery => {
        db.war.mockResolvedValue({ ...war, fights: [
            { ...fight, masteryRequirements, notes: 'Watch the timer' },
            { ...fight, nodeId: 8, node: { nodeNumber: 8 }, masteryRequirements: [] },
            { ...fight, nodeId: 9, node: { nodeNumber: 9 }, masteryRequirements: [{ id: '@everyone', mode: 'disabled', rank: 0 }] },
        ] });
        const text = await assignments(delivery);
        expect(text).toContain('**Baron Zemo**\n  ' + masteryText + '\n  > *Watch the timer*\n- Node 8');
        expect(text.split('- Node 8')[1]).not.toMatch(/Required|Disabled|Recommended|@everyone/);
    });

    it('starts a nested list after a prefight and keeps the note separate', async () => {
        db.war.mockResolvedValue({ ...war, fights: [{ ...fight,
            prefightChampions: [{ champion: fight.attacker, championId: fight.attacker.id, player, playerId: player.id }],
            masteryRequirements: [
                { id: 'mystic-dispersion', rank: 3, mode: 'required' },
                { id: 'liquid-courage', rank: 0, mode: 'disabled' },
                { id: 'inequity', rank: 3, mode: 'recommended' },
            ], notes: 'Last fight',
        }] });
        expect(await assignments('thread')).toMatch(/\(Prefight: [^\n]*\)\n  - 🔒 \*\*Required\*\* · Mystic Dispersion 3\+\n  - 🚫 \*\*Disabled\*\* · Liquid Courage\n  - 💡 \*\*Recommended\*\* · Inequity 3\/3\n  > \*Last fight\*/);
    });

    it('keeps long plans within the message budget and delivers each assignment once', async () => {
        const fights = Array.from({ length: 10 }, (_, i) => ({
            ...fight, nodeId: i + 1, node: { nodeNumber: i + 1 }, masteryRequirements, notes: 'x'.repeat(280),
        }));
        db.war.mockResolvedValue({ ...war, fights });
        const result = await distributeWarPlan(client as unknown as Client, alliance.id, war.id, 1, player.id);
        expect(result.errors).toEqual([]);
        const pages = dmSend.mock.calls.map(([message]) => message.components[0].toJSON().components
            .filter(c => c.type === ComponentType.TextDisplay).map(c => c.content).join('\n'));
        expect(pages).toHaveLength(2);
        expect(pages.every(page => page.length <= 4000)).toBe(true);
        expect(pages.join('\n').match(/- Node \d+:/g)).toEqual(fights.map(f => '- Node ' + f.nodeId + ':'));
        expect(pages.join('\n').split(masteryText)).toHaveLength(11);
        expect(db.publish).toHaveBeenCalledOnce();
    });

    const send = (target?: string, custom?: string) =>
        distributeWarPlan(client as unknown as Client, alliance.id, war.id, 1, target, custom);

    it.each(['dm', 'thread'] as const)('publishes the recipient only after successful %s delivery', async delivery => {
        await assignments(delivery);
        const message = delivery === 'dm' ? dmSend : threadSend;
        expect(message.mock.invocationCallOrder[0]).toBeLessThan(db.publish.mock.invocationCallOrder[0]);
        expect(db.publish).toHaveBeenCalledWith(war, 1, expect.any(Date), player.id);
        expect(JSON.stringify(message.mock.calls[0][0].components[0].toJSON())).toContain('/planning/planned-war/my-war');
    });

    it('does not publish a partial plan if a continuation fails', async () => {
        db.war.mockResolvedValue({ ...war, fights: [{ ...fight, masteryRequirements, notes: '🔥'.repeat(2500) }] });
        dmSend.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('DM closed'));
        const result = await send(player.id);
        expect(result.sent).toEqual([]);
        expect(result.errors[0]).toContain('DM closed');
        expect(db.publish).not.toHaveBeenCalled();
        const text = dmSend.mock.calls.flatMap(([message]) => message.components[0].toJSON().components)
            .filter(c => c.type === ComponentType.TextDisplay).map(c => c.content);
        expect(text.every(s => s.length <= 3900)).toBe(true);
        expect(text.join('\n').match(/🔥/gu)).toHaveLength(2500);
    });

    it('does not publish an undelivered personal message', async () => {
        dmSend.mockRejectedValueOnce(new Error('DM disabled'));
        expect((await send(player.id)).errors).toHaveLength(1);
        expect(db.publish).not.toHaveBeenCalled();
    });

    it('publishes a successfully shared BG exactly once even if a thread fails', async () => {
        db.alliance.mockResolvedValue({ ...alliance, battlegroup1ChannelId: 'bg' });
        const overview = vi.fn();
        client.channels.fetch.mockResolvedValue({ ...parent, isTextBased: () => true, send: overview,
            threads: { fetch: async () => ({ threads: new Map([['thread', thread]]) }) } });
        threadSend.mockRejectedValueOnce(new Error('No permission'));
        const result = await send();
        expect(result.sent).toContain('BG 1 Map');
        expect(result.errors).toHaveLength(1);
        expect(db.publish).toHaveBeenCalledOnce();
        expect(db.publish).toHaveBeenCalledWith(war, 1, expect.any(Date), undefined);
        expect(overview.mock.invocationCallOrder[0]).toBeLessThan(db.publish.mock.invocationCallOrder[0]);
    });

    it('leaves custom channel previews and finished wars unpublished', async () => {
        client.channels.fetch.mockResolvedValue({ type: ChannelType.GuildText, send: vi.fn() });
        expect((await send(undefined, 'review')).sent).toEqual(['BG 1 Map']);
        db.war.mockResolvedValue({ ...war, status: 'FINISHED' });
        await send(player.id);
        expect(db.publish).not.toHaveBeenCalled();
    });
});

describe('historical recordings in distributed AW plans', () => {
    it.each(['dm', 'thread'] as const)("includes the assigned player's own published video in their %s plan", async delivery => {
        const own = video('own-recording');
        // Legacy primary-only recording; no collection link is required.
        db.history.mockResolvedValue([{ ...historicalFight([own]), recordings: [] }]);
        const text = await assignments(delivery);
        expect(text).toContain('[Assigned Player](https://cerebro.example/war-videos/own-recording)');
        expect(text).toContain('Node 7:');
        expect(text).toContain('**Gentle**');
        expect(text).toContain('**Baron Zemo**');
    });

    it.each([true, false])('includes both recordings of an own fight without duplicate links (legacy primary: %s)', async legacyPrimary => {
        const history = historicalFight([video('first-attempt'), video('finishing-attempt')]);
        db.history.mockResolvedValue([{ ...history, video: legacyPrimary ? history.video : null }]);
        const text = await assignments();
        expect(text.match(/\/war-videos\/first-attempt/g)).toHaveLength(1);
        expect(text.match(/\/war-videos\/finishing-attempt/g)).toHaveLength(1);
    });

    it('keeps the existing ranking and three-link limit when own and teammate recordings are mixed', async () => {
        const teammate = { ...player, id: 'teammate', ingameName: 'Teammate' };
        db.history.mockResolvedValue([
            historicalFight([video('own-solo')]),
            historicalFight([video('teammate-solo', { submittedById: teammate.id })], teammate),
            historicalFight([video('own-two-deaths')], player, alliance.id, 2),
            historicalFight([video('fourth-recording')], teammate, alliance.id, 3),
        ]);
        const text = await assignments();
        const ids = [...text.matchAll(/\/war-videos\/([\w-]+)/g)].map(match => match[1]);
        expect(ids).toEqual(['own-solo', 'teammate-solo', 'own-two-deaths']);
        expect(text).toContain('[Assigned Player (💀 2)]');
    });

    it('keeps inaccessible and unpublished clips out of the shared plan, including clips uploaded by the player', async () => {
        db.history.mockResolvedValue([
            historicalFight([
                video('own-alliance', { visibility: 'alliance' }),
                video('own-private', { visibility: 'private' }),
                video('own-planning', { status: 'PLANNING' }),
                video('own-pending', { status: 'UPLOADED' }),
                video('own-rejected', { status: 'REJECTED' }),
                video('missing-url', { url: null }),
            ]),
            historicalFight([video('other-alliance', { visibility: 'alliance' })], player, 'other-alliance'),
        ]);
        const text = await assignments('thread');
        expect([...text.matchAll(/\/war-videos\/([\w-]+)/g)].map(match => match[1])).toEqual(['own-alliance']);
    });

    it('continues to include a published teammate video when the player has none', async () => {
        const teammate = { ...player, id: 'teammate', ingameName: 'Teammate' };
        db.history.mockResolvedValue([historicalFight([video('teammate', { submittedById: teammate.id })], teammate)]);
        expect(await assignments()).toContain('[Teammate](https://cerebro.example/war-videos/teammate)');
    });
});

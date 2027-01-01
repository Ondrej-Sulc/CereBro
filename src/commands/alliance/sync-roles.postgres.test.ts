import { randomUUID } from 'node:crypto';
import type { Guild } from 'discord.js';
import { afterAll, expect, it, vi } from 'vitest';
import { prisma } from '../../services/prismaService';
import logger from '../../services/loggerService';
import { syncRolesForGuild } from './sync-roles';

vi.mock('../../services/prismaService', async () => {
  const { PrismaClient } = await import('@prisma/client');
  const datasourceUrl = process.env.SUPPORT_TEST_DATABASE_URL ?? 'postgresql://unused@127.0.0.1:1/cerebro_test_support';
  const url = new URL(datasourceUrl);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/cerebro_test_support' || url.search) {
    throw new Error('Requires the disposable loopback cerebro_test_support database.');
  }
  return { prisma: new PrismaClient({ datasourceUrl }) };
});
vi.mock('../../services/loggerService', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
afterAll(() => prisma.$disconnect());

it.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL).each(['deleted pointer', 'concurrent signup'])(
  'keeps one owned profile and restores the active reference on %s',
  async (scenario) => {
    const id = randomUUID();
    const member = {
      id, displayName: 'Player', roles: { cache: new Set(['bg']) },
      user: { displayAvatarURL: () => 'https://example.test/avatar.png' },
    };
    const guild = { id, memberCount: 1, members: { list: async () => new Map([[id, member]]) } } as unknown as Guild;
    try {
      await prisma.alliance.create({ data: { id, guildId: id, name: 'Test alliance', battlegroup1Role: 'bg' } });
      if (scenario === 'deleted pointer') {
        await prisma.botUser.create({ data: { discordId: id, activeProfileId: 'deleted' } });
        await prisma.player.create({ data: { discordId: id, ingameName: member.displayName } });
      }
      const results = await Promise.all(Array.from({ length: 5 }, () => syncRolesForGuild(guild, id)));
      expect(logger.error).not.toHaveBeenCalled();
      expect(results.reduce((sum, result) => sum + result.created, 0)).toBe(scenario === 'deleted pointer' ? 0 : 1);
      const owner = await prisma.botUser.findUniqueOrThrow({ where: { discordId: id } });
      const players = await prisma.player.findMany({ where: { discordId: id } });
      expect(players).toHaveLength(1);
      expect(players[0]).toMatchObject({
        id: owner.activeProfileId, botUserId: owner.id, allianceId: id, battlegroup: 1, isActive: true,
      });
    } finally {
      await prisma.player.deleteMany({ where: { discordId: id } });
      await prisma.botUser.deleteMany({ where: { discordId: id } });
      await prisma.alliance.deleteMany({ where: { id } });
    }
  },
);

it.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL)('grants to the selected profile and revokes across the account when it leaves Discord', async () => {
  const id = randomUUID();
  const member = { id, roles: { cache: new Set(['officer', 'planner']) } };
  const unrelated = { id: randomUUID(), roles: { cache: new Set<string>() } };
  const guild = {
    id, memberCount: 1,
    members: { list: vi.fn().mockResolvedValue(new Map([[id, member]])) },
  };
  const sync = () => syncRolesForGuild(guild as unknown as Guild, id);
  try {
    await prisma.alliance.create({ data: {
      id, guildId: id, name: 'Test alliance', officerRole: 'officer', plannerRole: 'planner',
      syncRolesFromDiscord: true, removeMissingMembers: false,
    } });
    const owner = await prisma.botUser.create({ data: { discordId: id } });
    const profile = { discordId: id, botUserId: owner.id, allianceId: id };
    const first = await prisma.player.create({ data: { ...profile, ingameName: 'First' } });
    const second = await prisma.player.create({ data: { ...profile, ingameName: 'Second' } });
    const select = (activeProfileId: string) => prisma.botUser.update({ where: { id: owner.id }, data: { activeProfileId } });
    const profiles = () => prisma.player.findMany({
      where: { discordId: id }, orderBy: { ingameName: 'asc' }, select: { isOfficer: true, isPlanner: true, allianceId: true },
    });
    const granted = { allianceId: id, isOfficer: true, isPlanner: true };
    const revoked = { allianceId: id, isOfficer: false, isPlanner: false };

    await select(first.id);
    expect(await sync()).toEqual({ updated: 1, removed: 0, created: 0 });
    expect(await profiles()).toEqual([granted, revoked]);
    await select(second.id);
    await sync();
    expect(await profiles()).toEqual([granted, granted]);

    guild.members.list.mockResolvedValue(new Map([[unrelated.id, unrelated]]));
    expect(await sync()).toEqual({ updated: 2, removed: 0, created: 0 });
    expect(await profiles()).toEqual([revoked, revoked]);
    expect(await sync()).toEqual({ updated: 0, removed: 0, created: 0 });
  } finally {
    await prisma.player.deleteMany({ where: { discordId: id } });
    await prisma.botUser.deleteMany({ where: { discordId: id } });
    await prisma.alliance.deleteMany({ where: { id } });
  }
});

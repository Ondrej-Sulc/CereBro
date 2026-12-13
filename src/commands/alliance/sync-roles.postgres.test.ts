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

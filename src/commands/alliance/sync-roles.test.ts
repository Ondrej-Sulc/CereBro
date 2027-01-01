import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncRolesForGuild } from './sync-roles';
import { prisma } from '../../services/prismaService';
import { checkAndCleanupAlliance } from '../../services/allianceService.js';
import logger from '../../services/loggerService';

vi.mock('../../services/prismaService', () => ({
  prisma: {
    alliance: {
      findMany: vi.fn(),
    },
    player: {
      findMany: vi.fn(),
      update: vi.fn(),
      createManyAndReturn: vi.fn(),
      findUnique: vi.fn(),
    },
    botUser: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('../../services/allianceService.js', () => ({
  checkAndCleanupAlliance: vi.fn(),
}));

vi.mock('../../services/loggerService', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const baseAlliance = {
  id: 'alliance-1',
  guildId: 'guild-1',
  name: 'Alliance One',
  officerRole: 'officer-role',
  plannerRole: null,
  battlegroup1Role: 'bg-1-role',
  battlegroup2Role: null,
  battlegroup3Role: null,
  removeMissingMembers: false,
  syncRolesFromDiscord: true,
};

const existingOfficer = {
  id: 'player-1',
  discordId: 'discord-1',
  allianceId: 'alliance-1',
  battlegroup: 1,
  isOfficer: true,
  isPlanner: false,
  botUser: { isBotAdmin: false },
};

function makeMember(roleIds: string[]) {
  const roles = new Set(roleIds);

  return {
    id: 'discord-1',
    displayName: 'Discord Player',
    user: {
      tag: 'Discord Player#0001',
      displayAvatarURL: vi.fn().mockReturnValue('https://cdn.example/avatar.png'),
    },
    roles: {
      cache: {
        has: (roleId: string) => roles.has(roleId),
      },
    },
  };
}

function makeGuild(members: unknown[]) {
  return {
    id: 'guild-1',
    members: {
      fetch: vi.fn().mockRejectedValue(new Error("Members didn't arrive in time.")),
      list: vi.fn().mockResolvedValue(new Map(members.map((member: any) => [member.id, member]))),
    },
  };
}

describe('syncRolesForGuild', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([baseAlliance] as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (run) => run(prisma));
    vi.mocked(checkAndCleanupAlliance).mockResolvedValue(false);
    vi.mocked(prisma.player.findMany).mockResolvedValue([]);
  });

  it('reads past the first 1000 members without a gateway request before reconciling leavers', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([{ ...baseAlliance, removeMissingMembers: true }] as never);
    vi.mocked(prisma.player.findMany).mockResolvedValue([existingOfficer] as never);
    const guild = makeGuild([makeMember(['bg-1-role'])]);
    guild.members.list.mockResolvedValueOnce(new Map(Array.from({ length: 1000 }, (_, i) =>
      [String(i + 1), { ...makeMember([]), id: String(i + 1) }])));
    const result = await syncRolesForGuild(guild as never);
    expect(guild.members.fetch).not.toHaveBeenCalled();
    expect(guild.members.list).toHaveBeenNthCalledWith(2, expect.objectContaining({ after: '1000', limit: 1000 }));
    expect(result).toEqual({ updated: 1, removed: 0, created: 0 });
  });

  it('aborts before changing membership or cleaning up if a later page fails', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([{ ...baseAlliance, removeMissingMembers: true }] as never);
    const guild = makeGuild([]);
    guild.members.list.mockResolvedValueOnce(new Map(Array.from({ length: 1000 }, (_, i) =>
      [String(i + 1), { id: String(i + 1) }]))).mockRejectedValueOnce(new Error('page failed'));
    await expect(syncRolesForGuild(guild as never)).rejects.toThrow('page failed');
    expect(prisma.player.findMany).not.toHaveBeenCalled();
    expect(checkAndCleanupAlliance).not.toHaveBeenCalled();
  });

  it('rejects a truncated list before strict removal', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([{ ...baseAlliance, removeMissingMembers: true }] as never);
    const guild = { ...makeGuild([makeMember([])]), memberCount: 2 };
    await expect(syncRolesForGuild(guild as never)).rejects.toThrow(/incomplete/i);
    expect(prisma.player.findMany).not.toHaveBeenCalled();
    expect(checkAndCleanupAlliance).not.toHaveBeenCalled();
  });

  it('does not treat a member whose role update failed as a leaver', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([{ ...baseAlliance, removeMissingMembers: true }] as never);
    vi.mocked(prisma.player.findMany).mockResolvedValue([existingOfficer] as never);
    vi.mocked(prisma.player.update).mockRejectedValueOnce(new Error('failed update'));
    const result = await syncRolesForGuild(makeGuild([makeMember(['bg-1-role'])]) as never);
    expect(result.removed).toBe(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('recovers the sole owned profile when the active pointer is stale', async () => {
    vi.mocked(prisma.botUser.upsert).mockResolvedValue({ id: 'user', activeProfileId: 'stale' } as never);
    vi.mocked(prisma.player.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.player.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([
      { ...existingOfficer, allianceId: null },
    ] as never);
    const result = await syncRolesForGuild(makeGuild([makeMember(['bg-1-role'])]) as never);
    expect(result).toEqual({ updated: 1, created: 0, removed: 0 });
    expect(prisma.player.findUnique).toHaveBeenCalledWith({ where: { id: 'stale', discordId: 'discord-1' } });
    expect(prisma.player.findMany).toHaveBeenLastCalledWith({ where: { discordId: 'discord-1' }, take: 2 });
    expect(prisma.player.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.botUser.update).toHaveBeenCalledWith({
      where: { id: 'user', activeProfileId: 'stale' }, data: { activeProfileId: 'player-1' },
    });
  });

  it('does not guess between profiles when the active profile cannot be resolved', async () => {
    vi.mocked(prisma.botUser.upsert).mockResolvedValue({ id: 'user', activeProfileId: 'stale' } as never);
    vi.mocked(prisma.player.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.player.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([
      existingOfficer, { ...existingOfficer, id: 'other' },
    ] as never);
    const result = await syncRolesForGuild(makeGuild([makeMember(['bg-1-role'])]) as never);
    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(prisma.player.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.player.update).not.toHaveBeenCalled();
    expect(prisma.botUser.update).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('does not transfer a concurrent insert from another alliance or report a duplicate profile', async () => {
    vi.mocked(prisma.botUser.upsert).mockResolvedValue({ id: 'user', activeProfileId: null } as never);
    vi.mocked(prisma.player.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([
      { ...existingOfficer, allianceId: 'other' },
    ] as never);
    vi.mocked(prisma.player.createManyAndReturn).mockResolvedValue([]);
    const result = await syncRolesForGuild(makeGuild([makeMember(['bg-1-role'])]) as never);
    expect(prisma.player.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(prisma.player.update).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('does not demote an existing CereBro officer when inbound Discord role sync is disabled', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([
      { ...baseAlliance, syncRolesFromDiscord: false },
    ] as never);
    const guild = makeGuild([makeMember(['bg-1-role'])]);

    const result = await syncRolesForGuild(guild as never, 'alliance-1');

    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(guild.members.list).not.toHaveBeenCalled();
    expect(prisma.player.update).not.toHaveBeenCalled();
  });

  it('revokes mapped roles when the last Discord role is lost without removing the player', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([{ ...baseAlliance, plannerRole: 'planner' }] as never);
    vi.mocked(prisma.player.findMany).mockResolvedValue([{ ...existingOfficer, isPlanner: true }] as never);
    const result = await syncRolesForGuild(makeGuild([makeMember([])]) as never, 'alliance-1');
    expect(result).toEqual({ updated: 1, removed: 0, created: 0 });
    expect(prisma.player.update).toHaveBeenCalledWith({
      where: { id: 'player-1', allianceId: 'alliance-1' }, data: { isOfficer: false, isPlanner: false },
    });
  });

  it.each(['player-1', null, 'outside'])('only grants roles to a selected profile when the account has two in this alliance (%s)', async (activeProfileId) => {
    const profile = { ...existingOfficer, isOfficer: false, botUser: { discordId: 'discord-1', activeProfileId, isBotAdmin: false } };
    vi.mocked(prisma.player.findMany).mockResolvedValue([profile, { ...profile, id: 'player-2' }] as never);
    const result = await syncRolesForGuild(makeGuild([makeMember(['officer-role', 'bg-1-role'])]) as never);
    expect(result.updated).toBe(activeProfileId === 'player-1' ? 1 : 0);
    if (activeProfileId === 'player-1') {
      expect(prisma.player.update).toHaveBeenCalledExactlyOnceWith({
        where: { id: 'player-1', allianceId: 'alliance-1' }, data: { isOfficer: true },
      });
    } else {
      expect(prisma.player.update).not.toHaveBeenCalled();
    }
  });

  it('keeps a website-managed planner when only the officer and battlegroup roles are mapped', async () => {
    vi.mocked(prisma.player.findMany).mockResolvedValue([{ ...existingOfficer, isPlanner: true }] as never);
    await syncRolesForGuild(makeGuild([makeMember(['bg-1-role'])]) as never);
    expect(prisma.player.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'player-1', allianceId: 'alliance-1' }, data: { isOfficer: false },
    });
  });

  it('scopes a role update to the original alliance when another role remains', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([baseAlliance] as never);
    vi.mocked(prisma.player.findMany).mockResolvedValue([existingOfficer] as never);
    const guild = makeGuild([makeMember(['bg-1-role'])]);

    const result = await syncRolesForGuild(guild as never, 'alliance-1');

    expect(result).toEqual({ updated: 1, created: 0, removed: 0 });
    expect(prisma.player.update).toHaveBeenCalledWith({
      where: { id: 'player-1', allianceId: 'alliance-1' },
      data: { isOfficer: false },
    });
  });

  it('does not create role-matched members when inbound Discord role sync is disabled', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([
      { ...baseAlliance, syncRolesFromDiscord: false },
    ] as never);
    const guild = makeGuild([makeMember(['officer-role', 'bg-1-role'])]);

    const result = await syncRolesForGuild(guild as never, 'alliance-1');

    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(prisma.botUser.upsert).not.toHaveBeenCalled();
    expect(prisma.player.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('does not remove missing members when strict removal is enabled but inbound Discord role sync is disabled', async () => {
    vi.mocked(prisma.alliance.findMany).mockResolvedValue([
      {
        ...baseAlliance,
        removeMissingMembers: true,
        syncRolesFromDiscord: false,
      },
    ] as never);
    const guild = makeGuild([]);

    const result = await syncRolesForGuild(guild as never, 'alliance-1');

    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(guild.members.list).not.toHaveBeenCalled();
    expect(prisma.player.update).not.toHaveBeenCalled();
  });
});

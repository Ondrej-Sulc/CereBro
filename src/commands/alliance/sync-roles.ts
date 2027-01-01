import type { Alliance } from "@prisma/client";
import { ChatInputCommandInteraction, Guild, type GuildMember, MessageFlags } from 'discord.js';
import { prisma } from '../../services/prismaService';
import loggerService from '../../services/loggerService';
import { checkAndCleanupAlliance } from '../../services/allianceService.js';
import { changePlayerAlliance } from '../../services/allianceMembershipService.js';
import type { Prisma } from '@prisma/client';

// Gateway member chunks can time out. Finish the REST snapshot before any writes,
// since a missing page would otherwise look like a mass departure.
async function listGuildMembers(guild: Guild) {
  const members = new Map<string, GuildMember>();
  const limit = 1000;
  let after: string | undefined;
  for (;;) {
    const page = await guild.members.list({ limit, after, cache: false });
    for (const [id, member] of page) {
      if (members.has(id)) throw new Error('Discord returned overlapping member pages.');
      members.set(id, member);
      after = id;
    }
    if (page.size < limit) break;
  }
  if (!members.size || members.size < guild.memberCount) {
    throw new Error('Discord returned an incomplete member list. No roles were synced.');
  }
  return members;
}

async function syncIncomingMember(
  member: GuildMember,
  allianceId: string,
  isManual: boolean,
  roles: { battlegroup?: number | null; isOfficer?: boolean; isPlanner: boolean },
) {
  return prisma.$transaction(async (tx) => {
    // A native upsert serializes competing syncs for this Discord account.
    const user = await tx.botUser.upsert({
      where: { discordId: member.id },
      update: { discordId: member.id },
      create: { discordId: member.id },
    });

    // activeProfileId is not a foreign key. Never follow a stale or foreign
    // pointer without checking for profiles owned by this Discord account.
    const active = user.activeProfileId
      ? await tx.player.findUnique({ where: { id: user.activeProfileId, discordId: member.id } })
      : null;
    const ownedProfiles = () => tx.player.findMany({ where: { discordId: member.id }, take: 2 });
    let profiles = active ? [active] : await ownedProfiles();
    const data = { botUserId: user.id, isActive: true, ...roles };

    let createdId: string | undefined;
    if (!profiles.length) {
      const [created] = await tx.player.createManyAndReturn({
        data: [{
          ...data,
          discordId: member.id,
          ingameName: member.displayName,
          avatar: member.user.displayAvatarURL({ extension: 'png', size: 256 }),
          useDiscordAvatar: true,
          allianceId,
        }],
        select: { id: true },
        skipDuplicates: true,
      });
      createdId = created?.id;
      // Another signup may have won the unique (discordId, ingameName) insert.
      if (!createdId) profiles = await ownedProfiles();
    }

    let profileId = createdId;
    if (!profileId) {
      if (profiles.length !== 1) {
        loggerService.warn({ allianceId, memberId: member.id },
          'Skipping role sync until the member selects an active profile.');
        return 'skipped';
      }
      const player = profiles[0];
      if (!isManual && player.allianceId && player.allianceId !== allianceId) return 'skipped';
      await changePlayerAlliance(tx, player.id, player.allianceId, allianceId, data);
      profileId = player.id;
    }

    if (user.activeProfileId !== profileId) {
      await tx.botUser.update({
        where: { id: user.id, activeProfileId: user.activeProfileId },
        data: { activeProfileId: profileId },
      });
    }
    return createdId ? 'created' : 'updated';
  });
}

/**
 * Synchronizes Discord roles for officers and battlegroups with the database for a specific guild.
 * @param guild The guild to sync roles for.
 * @returns An object containing the count of updated, created, and removed players.
 */
export async function syncRolesForGuild(guild: Guild, allianceId?: string, isManual: boolean = false): Promise<{ updated: number; created: number; removed: number }> {
  const alliances = await prisma.alliance.findMany({
    where: allianceId ? { id: allianceId, guildId: guild.id } : { guildId: guild.id },
  });

  if (alliances.length === 0) {
    return { updated: 0, created: 0, removed: 0 };
  }

  if (alliances.length > 1) {
    throw new Error('Multiple alliances found for this server. Please specify an alliance ID.');
  }

  const alliance = alliances[0];

  if (!alliance.syncRolesFromDiscord) {
    loggerService.info(
      { allianceId: alliance.id, guildId: guild.id },
      'Skipping inbound alliance role sync because syncRolesFromDiscord is disabled.'
    );
    return { updated: 0, created: 0, removed: 0 };
  }

  if (!alliance.officerRole && !alliance.plannerRole && !alliance.battlegroup1Role && !alliance.battlegroup2Role && !alliance.battlegroup3Role) {
    loggerService.warn({ guildId: guild.id }, 'Attempted to sync roles for an alliance with no roles configured.');
    return { updated: 0, created: 0, removed: 0 };
  }

  const members = await listGuildMembers(guild);
  let updatedCount = 0;
  let createdCount = 0;
  let removedCount = 0;

  const dbAllianceMembers = await prisma.player.findMany({
    where: { allianceId: alliance.id },
    select: {
      id: true, discordId: true, battlegroup: true, isOfficer: true, isPlanner: true,
      botUser: { select: { discordId: true, activeProfileId: true, isBotAdmin: true } },
    },
  });

  // One Discord account can have multiple profiles in the same alliance.
  const byAccount = new Map<string, typeof dbAllianceMembers>();
  for (const player of dbAllianceMembers) {
    const profiles = byAccount.get(player.discordId);
    if (profiles) profiles.push(player);
    else byAccount.set(player.discordId, [player]);
  }

  const syncBg = !!(alliance.battlegroup1Role || alliance.battlegroup2Role || alliance.battlegroup3Role);
  function mappedRoles(member?: GuildMember) {
    const has = (role: string | null) => !!role && !!member?.roles.cache.has(role);
    const battlegroup = has(alliance.battlegroup1Role) ? 1
      : has(alliance.battlegroup2Role) ? 2
      : has(alliance.battlegroup3Role) ? 3 : null;
    const isOfficer = has(alliance.officerRole);
    const isPlanner = has(alliance.plannerRole);
    return { battlegroup, isOfficer, isPlanner, matched: !!battlegroup || isOfficer || isPlanner };
  }

  // Reconcile each stored profile once. A failed update cannot turn a present member into a leaver.
  for (const [discordId, profiles] of byAccount) {
    const roles = mappedRoles(members.get(discordId));
    for (const player of profiles) {
      try {
        if (!roles.matched && alliance.removeMissingMembers && !player.botUser?.isBotAdmin && alliance.id !== 'GLOBAL') {
          await prisma.$transaction(async (tx) => {
            await changePlayerAlliance(tx, player.id, alliance.id, null);
          });
          removedCount++;
          continue;
        }

        // Grant roles only to an unambiguous profile. A lost Discord role, including
        // leaving the guild, revokes mapped access on every retained profile.
        const selected = profiles.length === 1 ||
          (player.botUser?.discordId === discordId && player.botUser.activeProfileId === player.id);
        const data: Prisma.PlayerUncheckedUpdateInput = {};
        if (alliance.officerRole && player.isOfficer !== roles.isOfficer && (selected || !roles.isOfficer)) {
          data.isOfficer = roles.isOfficer;
        }
        if (alliance.plannerRole && player.isPlanner !== roles.isPlanner && (selected || !roles.isPlanner)) {
          data.isPlanner = roles.isPlanner;
        }
        if (selected && roles.matched && syncBg && player.battlegroup !== roles.battlegroup) {
          data.battlegroup = roles.battlegroup;
        }
        if (Object.keys(data).length) {
          await prisma.player.update({ where: { id: player.id, allianceId: alliance.id }, data });
          updatedCount++;
        }
      } catch (error) {
        loggerService.error({ error, discordId, playerId: player.id }, 'Failed to sync alliance profile roles');
      }
    }
  }

  for (const member of members.values()) {
    if (byAccount.has(member.id)) continue;
    const roles = mappedRoles(member);
    if (!roles.matched) continue;
    try {
      const result = await syncIncomingMember(member, alliance.id, isManual, {
        ...(syncBg && { battlegroup: roles.battlegroup }),
        ...(alliance.officerRole && { isOfficer: roles.isOfficer }),
        isPlanner: roles.isPlanner,
      });
      if (result === 'created') createdCount++;
      if (result === 'updated') updatedCount++;
    } catch (error) {
      loggerService.error({ error, memberId: member.id }, 'Failed to sync incoming alliance member');
    }
  }

  // Cleanup empty alliance if everyone left or was removed
  await checkAndCleanupAlliance(alliance.id);

  loggerService.info(`Alliance roles synced for guild ${guild.id}. Updated: ${updatedCount}, Created: ${createdCount}, Removed: ${removedCount}.`);
  return { updated: updatedCount, created: createdCount, removed: removedCount };
}


export async function handleAllianceSyncRoles(interaction: ChatInputCommandInteraction, officerAlliance?: Alliance) {
  if (!interaction.guild) {
    await interaction.editReply('This command can only be used in a server.');
    return;
  }

  const { getAlliance } = await import('../../utils/allianceHelper.js');
  const alliance = officerAlliance ?? await getAlliance(interaction);

  if (!alliance) {
      await interaction.editReply('Could not determine your alliance. Please join an alliance first.');
      return;
  }

  try {
    await interaction.editReply('Starting role synchronization... This may take a moment.');
    const result = await syncRolesForGuild(interaction.guild, alliance.id, true);
    await interaction.followUp({
      content: `Role synchronization complete for **${alliance.name}**.\n` +
        `✅ **${result.created}** new profiles created.\n` +
        `🔄 **${result.updated}** existing profiles updated.\n` +
        `❌ **${result.removed}** profiles removed (lost roles or left server).`,
      flags: MessageFlags.Ephemeral
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    loggerService.error({ error: errorMessage }, 'Error syncing alliance roles');
    await interaction.editReply(errorMessage || 'An error occurred while syncing alliance roles.');
  }
}

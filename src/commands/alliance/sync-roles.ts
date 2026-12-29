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

  // Fetch all players currently linked to this alliance in the DB
  const dbAllianceMembers = await prisma.player.findMany({
    where: { allianceId: alliance.id },
    include: { botUser: true }
  });

  // Create a map for quick lookup and tracking processed members
  // Key: Discord ID, Value: Player record
  const dbMembersMap = new Map(dbAllianceMembers.map(p => [p.discordId, p]));

  const anyBgRoleConfigured = !!(alliance.battlegroup1Role || alliance.battlegroup2Role || alliance.battlegroup3Role);
  const isOfficerRoleConfigured = !!alliance.officerRole;
  const isPlannerRoleConfigured = !!alliance.plannerRole;

  for (const member of members.values()) {
    // A failed update must never turn a present member into a leaver.
    const existingAllianceMember = dbMembersMap.get(member.id);
    dbMembersMap.delete(member.id);
    try {
      // 1. Determine "Target State" based on Discord roles
      let battlegroup: number | null = null;
      let isOfficer = false;
      let isPlanner = false;
      let hasRelevantRole = false;

      if (alliance.battlegroup1Role && member.roles.cache.has(alliance.battlegroup1Role)) {
        battlegroup = 1;
        hasRelevantRole = true;
      } else if (alliance.battlegroup2Role && member.roles.cache.has(alliance.battlegroup2Role)) {
        battlegroup = 2;
        hasRelevantRole = true;
      } else if (alliance.battlegroup3Role && member.roles.cache.has(alliance.battlegroup3Role)) {
        battlegroup = 3;
        hasRelevantRole = true;
      }

      if (alliance.officerRole && member.roles.cache.has(alliance.officerRole)) {
        isOfficer = true;
        hasRelevantRole = true;
      }

      if (alliance.plannerRole && member.roles.cache.has(alliance.plannerRole)) {
        isPlanner = true;
        hasRelevantRole = true;
      }

      if (hasRelevantRole) {
        if (existingAllianceMember) {
          // UPDATE existing alliance member
          const shouldUpdateBg = anyBgRoleConfigured && existingAllianceMember.battlegroup !== battlegroup;
          const shouldUpdateOfficer = isOfficerRoleConfigured && existingAllianceMember.isOfficer !== isOfficer;
          const shouldUpdatePlanner = isPlannerRoleConfigured && existingAllianceMember.isPlanner !== isPlanner;
          const shouldClearPlanner = !isPlannerRoleConfigured && existingAllianceMember.isPlanner;

          if (shouldUpdateBg || shouldUpdateOfficer || shouldUpdatePlanner || shouldClearPlanner) {
            const updateData: Prisma.PlayerUncheckedUpdateInput = {};
            if (shouldUpdateBg) updateData.battlegroup = battlegroup;
            if (shouldUpdateOfficer) updateData.isOfficer = isOfficer;
            if (shouldUpdatePlanner) updateData.isPlanner = isPlanner;
            if (shouldClearPlanner) updateData.isPlanner = false;

            await prisma.player.update({
              where: { id: existingAllianceMember.id },
              data: updateData,
            });
            updatedCount++;
          }
        } else {
          const result = await syncIncomingMember(member, alliance.id, isManual, {
            ...(anyBgRoleConfigured && { battlegroup }),
            ...(isOfficerRoleConfigured && { isOfficer }),
            isPlanner,
          });
          if (result === 'created') createdCount++;
          if (result === 'updated') updatedCount++;
        }
      } else {
        // No relevant roles
        if (existingAllianceMember) {
          // Retaining membership does not preserve permissions from a lost Discord role.
          if (!alliance.removeMissingMembers || existingAllianceMember.botUser?.isBotAdmin) {
            const revokeOfficer = isOfficerRoleConfigured && existingAllianceMember.isOfficer;
            const revokePlanner = isPlannerRoleConfigured && existingAllianceMember.isPlanner;
            if (revokeOfficer || revokePlanner) {
              await prisma.player.update({
                where: { id: existingAllianceMember.id, allianceId: alliance.id },
                data: {
                  ...(revokeOfficer && { isOfficer: false }),
                  ...(revokePlanner && { isPlanner: false }),
                },
              });
              updatedCount++;
            }
            continue;
          }
          // They are in the DB as part of this alliance, but don't have relevant roles in Discord.
          // Since this alliance has roles configured, we treat Discord as the source of truth.
          // Protection for GLOBAL alliance
          if (alliance.id === 'GLOBAL') {
            continue;
          }
          await prisma.$transaction(async (tx) => {
            await changePlayerAlliance(tx, existingAllianceMember.id, alliance.id, null);
          });
          removedCount++;
        }
        // If they don't have roles and aren't in the DB for this alliance, we do nothing.
      }

    } catch (error) {
      loggerService.error(
        { error, memberId: member.id, memberTag: member.user.tag },
        'Failed to sync roles for individual member'
      );
      // Continue processing other members
    }
  }

  // 3. Handle "Leavers"
  // Any players remaining in dbMembersMap were not found in the guild member list.
  // They have left the server, so we remove them from the alliance.
  if (alliance.removeMissingMembers) {
    for (const [discordId, player] of dbMembersMap) {
      try {
        // Do not remove Bot Admins
        if (player.botUser?.isBotAdmin) {
          continue;
        }

        // Protection for GLOBAL alliance
        if (alliance.id === 'GLOBAL') {
          continue;
        }

        await prisma.$transaction(async (tx) => {
          await changePlayerAlliance(tx, player.id, alliance.id, null);
        });
        removedCount++;
      } catch (error) {
        loggerService.error(
          { error, discordId },
          'Failed to remove leaver from alliance'
        );
      }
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

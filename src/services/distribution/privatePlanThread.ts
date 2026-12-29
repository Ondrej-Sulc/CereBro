import { ChannelType, type TextChannel, type ThreadChannel } from "discord.js";
import { capitalize } from "../../commands/aw/utils";
import logger from "../loggerService";

export async function isRecipientThread(thread: ThreadChannel, discordId: string | null) {
  if (!discordId || thread.type !== ChannelType.PrivateThread) return false;
  // Fetch all members from Discord. The local cache may be incomplete.
  const members = await thread.members.fetch();
  return members.has(discordId) &&
    [...members.keys()].every(id => id === discordId || id === thread.client.user.id);
}

export function createPlanThreadResolver(
  getChannel: (bg: number) => Promise<TextChannel | null>,
  guildId: string | null,
) {
  const active = new Map<string, ThreadChannel[]>();

  return async (bg: number, name: string, discordId: string | null) => {
    if (!discordId || !guildId) return null;
    const channel = await getChannel(bg);
    if (!channel || channel.guildId !== guildId || channel.type !== ChannelType.GuildText) return null;

    try {
      let candidates = active.get(channel.id);
      if (!candidates) {
        const { threads } = await channel.threads.fetch();
        candidates = [...threads.values()].filter(thread =>
          thread.type === ChannelType.PrivateThread && thread.parentId === channel.id);
        active.set(channel.id, candidates);
      }

      for (const thread of candidates) {
        if (thread.name.toLowerCase() === name && await isRecipientThread(thread, discordId)) {
          return thread;
        }
      }

      // Never invite a player into an existing thread based on its name.
      const thread = await channel.threads.create({
        name: capitalize(name),
        type: ChannelType.PrivateThread,
        invitable: false,
        autoArchiveDuration: 10080,
      });
      if (thread.type !== ChannelType.PrivateThread || thread.parentId !== channel.id) return null;
      await thread.members.add(discordId);
      if (!await isRecipientThread(thread, discordId)) return null;
      candidates.push(thread);
      return thread;
    } catch (error) {
      logger.warn({ error, channelId: channel.id }, "Unable to verify private war thread, falling back to DM");
      return null;
    }
  };
}

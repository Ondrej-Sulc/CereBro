import type { Champion } from "@prisma/client";
import { getChampionByName } from "../../services/championService";
import { getApplicationEmojiMarkupByName } from "../../services/applicationEmojiService";
import { MergedAssignment } from "./types";
import { Client } from "discord.js";
import { createEmojiLookup, createMarkupResolver } from "../../utils/emojiResolver";

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const getEmoji = async (championName: string, client?: Client): Promise<string> => {
  if (!championName) return "";
  return resolveChampionEmoji(await getChampionByName(championName), client);
};

type ChampionEmoji = Pick<Champion, "discordEmoji"> | null;

export function createChampionEmojiResolver(client: Client) {
  const lookup = createEmojiLookup(client);
  return (champion: ChampionEmoji): string => {
    if (!champion?.discordEmoji) return "";

    // Each champion historically had its own markup cache, including misses.
    const resolveMarkup = createMarkupResolver();
    const emoji = resolveMarkup(champion.discordEmoji, lookup);
    return emoji.startsWith("<") ? emoji : lookup(emoji) ?? emoji;
  };
}

export const resolveChampionEmoji = (
  champion: ChampionEmoji,
  client?: Client
): string => {
  if (!champion?.discordEmoji) return "";
  if (client) return createChampionEmojiResolver(client)(champion);

  const emoji = champion.discordEmoji;
  if (emoji.startsWith("<") && emoji.endsWith(">")) {
    return emoji;
  }
  return getApplicationEmojiMarkupByName(emoji) || "";
};

export const formatAssignment = async (
  assignment: MergedAssignment
): Promise<string> => {
  const { attackerName, defenderName, attackTactic, defenseTactic } =
    assignment;
  const [attackerEmoji, defenderEmoji] = await Promise.all([
    getEmoji(attackerName),
    getEmoji(defenderName),
  ]);

  let assignmentString = `${attackerEmoji} **${attackerName}** vs ${defenderEmoji} **${defenderName}**`;
  if (attackTactic) assignmentString += ` | ${attackTactic}`;
  if (defenseTactic) assignmentString += ` | ${defenseTactic}`;

  return assignmentString;
};

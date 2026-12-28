import type { Client, GuildEmoji } from "discord.js";
import { getApplicationEmojiMarkupByName } from "../services/applicationEmojiService";

/** Share only within a response. Discord.js rebuilds client.emojis on every access. */
export function createEmojiLookup(client: Client) {
  let guildEmojis: Map<string, GuildEmoji> | undefined;

  return (name: string): string | null => {
    const fromApp = getApplicationEmojiMarkupByName(name);
    if (fromApp) return fromApp;

    if (!guildEmojis) {
      guildEmojis = new Map();
      // Match client.emojis.cache.find's order and first matching name.
      for (const guild of client.guilds.cache.values()) {
        if (!guild.available) continue;
        for (const emoji of guild.emojis.cache.values()) {
          if (emoji.name && !guildEmojis.has(emoji.name)) {
            guildEmojis.set(emoji.name, emoji);
          }
        }
      }
    }
    return guildEmojis.get(name)?.toString() ?? null;
  };
}

/**
 * Creates a resolver function that rewrites custom emoji markup strings
 * like "<:Name:123>" or "<a:Name:123>" to use the ID of the emoji that
 * exists for the current bot, matching by emoji name. This lets the same
 * stored strings work across prod/dev where IDs differ but names are the same.
 */
export function createEmojiResolver(client: Client): (text: string) => string {
  const lookup = createEmojiLookup(client);
  const resolve = createMarkupResolver();
  return (text) => resolve(text, lookup);
}

export function createMarkupResolver() {
  // Keep misses local. The first occurrence preserves its markup, later ones render empty.
  const nameToMarkupCache = new Map<string, string>();

  return function resolveEmojisInText(text: string, lookup: (name: string) => string | null): string {
    if (!text) return text;

    return text.replace(/<a?:([A-Za-z0-9_]+):\d+>/g, (match, name: string) => {
      const cached = nameToMarkupCache.get(name);
      if (cached !== undefined) return cached;

      const markup = lookup(name);
      nameToMarkupCache.set(name, markup ?? "");
      return markup ?? match;
    });
  };
}

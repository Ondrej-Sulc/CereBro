// Discord account avatars contain a user ID. Generic embed icons only use an index.
// Check the whole URL for account IDs, including cached paths and nested image URLs.
export function questAvatarUrl(value?: string | null): string | null {
  if (!value || !/^(?:https:\/\/|\/(?![\/\\]))/i.test(value)) return null;
  if (/^https:\/\/cdn\.discordapp\.com\/embed\/avatars\/[0-5]\.png(?:\?size=\d{1,4})?$/i.test(value)) return value;
  try {
    let url = value;
    for (let depth = 0; depth < 4 && url.includes("%"); depth++) url = decodeURIComponent(url);
    if (url.includes("%") || /[\\\p{Cc}]/u.test(url)) return null;
    return /discord(?:app)?\.(?:com|net)\b|\d{15,}/i.test(url) ? null : value;
  } catch {
    return null;
  }
}

export function withQuestAvatar<T extends { avatar: string | null }>(player: T) {
  return { ...player, avatar: questAvatarUrl(player.avatar) };
}

// Both the personal and read-only timelines include video credits in their client props.
export function withQuestVideoCredits<T extends { videos: { player: { avatar: string | null } | null }[] }>(encounter: T) {
  return {
    ...encounter,
    videos: encounter.videos.map(video => ({
      ...video, player: video.player && withQuestAvatar(video.player),
    })),
  };
}

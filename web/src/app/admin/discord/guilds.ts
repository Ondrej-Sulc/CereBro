import type { DiscordGuild } from "@/app/actions/discord"

export function isCleanupCandidate(guild: Pick<DiscordGuild, "approximate_member_count" | "alliances">) {
  const count = guild.approximate_member_count
  return count !== undefined && count >= 0 && count <= 1 && !guild.alliances?.some(alliance => alliance.id === "GLOBAL")
}

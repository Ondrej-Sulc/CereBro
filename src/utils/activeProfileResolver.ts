type ActiveProfileIdResult = { id: string } | null;

export interface ActiveProfileResolverPrisma {
  botUser: {
    findUnique(args: {
      where: { discordId: string };
      select: { activeProfileId: true };
    }): Promise<{ activeProfileId: string | null } | null>;
  };
  player: {
    findFirst(args: {
      where: Record<string, unknown>;
      select: { id: true };
      orderBy?: { updatedAt: "desc" };
    }): Promise<ActiveProfileIdResult>;
  };
}

export async function resolveActivePlayerIdForDiscord(
  prisma: ActiveProfileResolverPrisma,
  discordId: string
): Promise<string | null> {
  const botUser = await prisma.botUser.findUnique({
    where: { discordId },
    select: { activeProfileId: true },
  });

  const profile = await resolveOwnedProfile(discordId, botUser?.activeProfileId,
    (where, orderBy) => prisma.player.findFirst({ where, orderBy, select: { id: true } })
  );
  return profile?.id ?? null;
}

// Keep the bot and website on the same profile even while legacy flags disagree.
export async function resolveOwnedProfile<T>(
  discordId: string,
  activeProfileId: string | null | undefined,
  find: (where: { discordId: string; id?: string; isActive?: true }, orderBy?: { updatedAt: "desc" }) => Promise<T | null>,
): Promise<T | null> {
  if (activeProfileId) {
    const active = await find({ id: activeProfileId, discordId });
    if (active) return active;
  }
  return (await find({ discordId, isActive: true })) ?? find({ discordId }, { updatedAt: "desc" });
}

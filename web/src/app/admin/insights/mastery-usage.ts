import { prisma } from "@/lib/prisma"

export type MasteryUsage = {
  accounts: number
  updatedAccounts: number
  profiles: number
  setups: number
  defenseProfiles: number
  one: number
  two: number
  three: number
}

// Presets are mutable. updatedAt can measure recent activity on retained setups,
// but cannot reconstruct first use, deleted setups or individual save events.
export async function getMasteryUsage(startDate: Date): Promise<MasteryUsage> {
  const [usage] = await prisma.$queryRaw<MasteryUsage[]>`
    WITH profiles AS (
      SELECT "playerId", COUNT(*) AS slots, BOOL_OR("isDefense") AS defense,
             MAX("updatedAt") AS latest
      FROM "PlayerMasteryPreset"
      GROUP BY "playerId"
    )
    SELECT COUNT(DISTINCT p."discordId")::int AS accounts,
           (COUNT(DISTINCT p."discordId") FILTER (WHERE latest >= ${startDate}))::int AS "updatedAccounts",
           COUNT(*)::int AS profiles, COALESCE(SUM(slots), 0)::int AS setups,
           (COUNT(*) FILTER (WHERE defense))::int AS "defenseProfiles",
           (COUNT(*) FILTER (WHERE slots = 1))::int AS one,
           (COUNT(*) FILTER (WHERE slots = 2))::int AS two,
           (COUNT(*) FILTER (WHERE slots = 3))::int AS three
    FROM profiles JOIN "Player" p ON p.id = profiles."playerId"
  `
  return usage
}

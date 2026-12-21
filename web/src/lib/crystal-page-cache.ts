import type { NextRequest } from "next/server"

// Keep the ISR key space bounded. These large pools draw frequent repeated
// crystal detail requests in the December production traffic sample.
export const cachedCrystalIds: ReadonlySet<string> = new Set([
  "7_star_nexus_colossal_titan_hero_crystal",
  "7_star_nexus_titan_hero_shard_crystal",
  "7_star_titan_hero_shard_crystal",
  "sg_5star_nexus_crystal",
  "sg_6star_nexus_crystal",
  "sg_4star_nexus_crystal",
  "6_star_hero_shard_crystal",
  "5_star_hero_shard_crystal",
  "7star_nexus_crystal_1_of_5",
  "7star_nexus_crystal",
  "7_star_hero_shard_crystal",
])

export const crystalDocumentHeader = "x-cerebro-crystal-document"

// Next strips Flight headers before middleware and restores them before
// beforeFiles rewrites. Check them here, where the router can see them.
export async function crystalRewrites() {
  return {
    beforeFiles: [{
      source: `/crystals/:id(${[...cachedCrystalIds].join("|")})`,
      destination: "/crystals/:id/cached",
      has: [{ type: "header" as const, key: crystalDocumentHeader, value: "1" }],
      missing: ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch"]
        .map(key => ({ type: "header" as const, key })),
    }],
    afterFiles: [],
    fallback: [],
  }
}

export function canCacheCrystalPage(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return false
  const { pathname, search } = request.nextUrl
  if (search || !pathname.startsWith("/crystals/") || !cachedCrystalIds.has(pathname.slice("/crystals/".length))) return false
  // Only serve full anonymous documents. Leave the client router, actions,
  // previews, and any request carrying credentials on the regular route.
  return !["cookie", "authorization", "next-action", "next-url"].some(header => request.headers.has(header))
}

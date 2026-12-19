import { createHash } from "node:crypto";
import { z } from "zod";
import type { ClassicCounterGuide } from "./counter-stats";
import type { CounterStats } from "./guide-types";
import type { PlanSource } from "./route-types";

type Catalog = readonly { id: number; gameId?: string | null }[];
type Variants = Record<string, Record<string, CounterStats>>;
type Source = Pick<PlanSource, "key" | "version">;
const lifetime = 72 * 60 * 60 * 1000;
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const users = z.number().int().min(3).max(2147483647);
const payload = z.strictObject({
  capturedAt: z.iso.datetime(),
  variants: z.record(digest, z.record(z.string().min(1).max(512), z.strictObject({
    playerCount: users.nullable(),
    picks: z.array(z.strictObject({ champion: digest, playerCount: users })),
    featured: z.array(digest),
  }))),
});
const snapshot = payload.extend({ binding: digest });

export function classicSnapshotKey(sourceKey: string) {
  return "explorer:beta:classic:v1:base:" + sourceKey;
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Account totals span all reviewed variants of this placement. Withdrawing even
// one guide, or changing the mapping of a single encounter, invalidates the batch.
function binding(source: Source, guides: ClassicCounterGuide[], data: z.infer<typeof payload>) {
  const mappings = guides.map(g => [g.key, g.definitionDigest, g.placements]);
  return hash([source.key, source.version, "base", mappings, data.capturedAt, data.variants]);
}

// No assumption that database sequences are aligned across environments.
function catalogIdentities(catalog: Catalog) {
  return catalog.flatMap(({ id, gameId }) => gameId?.trim() ? [[id, hash(gameId)] as const] : []);
}

/** Rebuild the wire value from explicit public fields only. No selections,
 * profile data, editorial text or database-specific champion IDs are copied. */
export function encodeClassicSnapshot(
  source: Source, guides: ClassicCounterGuide[], catalog: Catalog, capturedAt: string, variants: Variants,
) {
  const identities = new Map(catalogIdentities(catalog));
  const encoded = Object.fromEntries(guides.map(({ key }) => [
    key, Object.fromEntries(Object.entries(variants[key]).map(([id, fight]) => [id, {
      playerCount: fight.playerCount,
      picks: fight.picks.map(p => ({ champion: identities.get(p.championId), playerCount: p.playerCount })),
      featured: fight.featuredIds.map(champion => identities.get(champion)),
    }])),
  ]));
  const parsed = payload.safeParse({ capturedAt, variants: encoded });
  if (!parsed.success) throw new Error("Missing champion identity or invalid Classic counts.");
  return JSON.stringify({ ...parsed.data, binding: binding(source, guides, parsed.data) });
}

/** Read the whole population or none of it. Never silently drop an unmapped
 * champion, leave its account in the denominator or substitute a different guide. */
export function decodeClassicSnapshot(
  value: string, source: Source, guides: ClassicCounterGuide[], catalog: Catalog, now = Date.now(),
): { capturedAt: string; variants: Variants } | null {
  if (!guides.length || value.length > 2_000_000) return null;
  let raw: unknown;
  try { raw = JSON.parse(value); } catch { return null; }
  const result = snapshot.safeParse(raw);
  if (!result.success || JSON.stringify(result.data) !== value) return null;
  const { capturedAt, binding: supplied, variants: stored } = result.data;
  const age = now - Date.parse(capturedAt);
  if (!(age >= 0 && age < lifetime) || supplied !== binding(source, guides, result.data) ||
      Object.keys(stored).length !== guides.length) return null;
  const identities = catalogIdentities(catalog);
  const champions = new Map(identities.map(([id, identity]) => [identity, id]));
  if (champions.size !== identities.length) return null;
  const variants: Variants = {};
  for (const { key, placements } of guides) {
    if (!Object.hasOwn(stored, key)) return null;
    const mapped = new Set(Object.values(placements));
    const counters: Record<string, CounterStats> = {};
    for (const [id, { playerCount, picks, featured }] of Object.entries(stored[key])) {
      if (!mapped.has(id) || (picks.length > 0) !== (playerCount !== null) ||
          (!picks.length && !featured.length) || new Set(featured).size !== featured.length ||
          new Set(picks.map(p => p.champion)).size !== picks.length ||
          picks.some(p => p.playerCount > (playerCount ?? 0) || !champions.has(p.champion)) ||
          featured.some(champion => !champions.has(champion))) return null;
      counters[id] = {
        playerCount, classicSnapshotAt: capturedAt,
        picks: picks.map(p => ({ championId: champions.get(p.champion)!, playerCount: p.playerCount })),
        featuredIds: featured.map(champion => champions.get(champion)!),
      };
    }
    variants[key] = counters;
  }
  return Object.values(variants).some(fights => Object.keys(fights).length) ? { capturedAt, variants } : null;
}

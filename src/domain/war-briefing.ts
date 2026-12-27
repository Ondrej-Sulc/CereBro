import { createHash } from "node:crypto";
import { z } from "zod";

// Only assignment data belongs in a snapshot. Artwork, defense conflicts and
// recording access are resolved when the signed-in player opens the briefing.
const prefight = z.object({
  championId: z.number(), playerId: z.string().nullable(), provider: z.string().nullable(),
});
const masteryRequirements = z.array(z.object({
  id: z.string().min(1),
  rank: z.number().int().nonnegative(),
  mode: z.enum(["required", "recommended", "disabled"]),
}).refine(rule => rule.mode === "disabled" ? rule.rank === 0 : rule.rank > 0));

export const briefingSchema = z.object({
  season: z.number(), warNumber: z.number().nullable(), tier: z.number(),
  enemy: z.string().nullable(), mapType: z.enum(["STANDARD", "BIG_THING"]),
  fights: z.array(z.object({
    id: z.string(), nodeId: z.number(), node: z.number(),
    attackerId: z.number().nullable(), defenderId: z.number().nullable(),
    notes: z.string().nullable(), prefights: z.array(prefight),
    masteryRequirements: masteryRequirements.optional(),
  })),
  tasks: z.array(z.object({ championId: z.number(), node: z.number(), target: z.string().nullable() })),
  extras: z.array(z.number()),
});

export type Briefing = z.infer<typeof briefingSchema>;
type Assignment = {
  id: string; battlegroup: number; playerId: string | null; player: { ingameName: string } | null;
  nodeId: number; node: { nodeNumber: number }; notes: string | null;
  attackerId: number | null; defenderId: number | null;
  masteryRequirements?: unknown;
  prefightChampions: { playerId: string | null; player: { ingameName: string } | null; championId: number }[];
};

export type BriefingSource = {
  season: number; warNumber: number | null; warTier: number; enemyAlliance: string | null;
  mapType: Briefing["mapType"]; fights: Assignment[];
  extraChampions: { playerId: string; battlegroup: number; championId: number }[];
};

export function buildBriefings(war: BriefingSource, bg: number) {
  const plans = new Map<string, Briefing>();
  function plan(id: string) {
    let value = plans.get(id);
    if (!value) {
      value = {
        season: war.season, warNumber: war.warNumber, tier: war.warTier, enemy: war.enemyAlliance,
        mapType: war.mapType, fights: [], tasks: [], extras: [],
      };
      plans.set(id, value);
    }
    return value;
  }
  const fights = war.fights.filter(f => f.battlegroup === bg)
    .sort((a, b) => a.node.nodeNumber - b.node.nodeNumber);
  for (const f of fights) {
    const node = f.node.nodeNumber;
    const prefights = f.prefightChampions.map(p => ({
      championId: p.championId, playerId: p.playerId, provider: p.player?.ingameName ?? null,
    })).sort((a, b) => a.championId - b.championId);
    if (f.playerId) {
      // Prisma returns JSON. Copy only the rules, never the player's current setup.
      const rules = masteryRequirements.parse(f.masteryRequirements ?? []);
      plan(f.playerId).fights.push({
        id: f.id, nodeId: f.nodeId, node, attackerId: f.attackerId, defenderId: f.defenderId,
        notes: f.notes?.trim() || null, prefights,
        // Keep pre-mastery fingerprints stable for assignments without rules.
        ...(rules.length ? { masteryRequirements: rules } : {}),
      });
    }
    for (const p of prefights) {
      if (p.playerId) plan(p.playerId).tasks.push({
        championId: p.championId, node,
        target: p.playerId === f.playerId ? "yourself" : f.player?.ingameName ?? null,
      });
    }
  }
  for (const extra of war.extraChampions) {
    if (extra.battlegroup === bg) plan(extra.playerId).extras.push(extra.championId);
  }
  for (const value of plans.values()) value.extras.sort((a, b) => a - b);
  return plans;
}

export function fingerprint(snapshot: Briefing) {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

export function publicationState(drafts: Map<string, Briefing>, published: { playerId: string; fingerprint: string }[]) {
  if (!published.length) return "Draft";
  if (drafts.size !== published.length || published.some(row => {
    const draft = drafts.get(row.playerId);
    return !draft || row.fingerprint !== fingerprint(draft);
  })) return "Unpublished changes";
  return "Published";
}

import { attemptLabel, creditLabel } from "@cerebro/core/domain/war-attempts";
import type { Player } from "@prisma/client";
import { briefingTeam, fightRoute, type Matchup } from "@/lib/war-briefing";
import { getActiveModifiers } from "@/lib/node-modifier-utils";
import { canViewFightRecording, fightHasVisibleRecording, getFightRecordings } from "@cerebro/core/domain/war-recordings";
import { prisma } from "@/lib/prisma";
import { briefingSchema } from "@cerebro/core/domain/war-briefing";
import { checkWarMasteries, readMasteryRequirements } from "@/lib/masteries/war";
import { listMasteryPresets } from "@/lib/masteries/storage";

type Viewer = Pick<Player, "id" | "allianceId" | "isBotAdmin">;
const champion = { select: { id: true, name: true, class: true, images: true } } as const;

export async function getMyWar(viewer: Viewer, warId?: string) {
  if (!viewer.allianceId) return null;
  const playerId = viewer.id;
  // On Home, never revive an older unfinished plan when the newest plan is empty.
  const war = await prisma.war.findFirst({
    where: { id: warId, allianceId: viewer.allianceId, status: "PLANNING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      alliance: { select: { activeDefensePlan: { select: {
        placements: { where: { playerId }, select: { defenderId: true } },
      } } } },
      briefings: {
        where: { playerId }, orderBy: { publishedAt: "desc" },
        select: { battlegroup: true, snapshot: true, publishedAt: true },
      },
    },
  });
  if (!war?.briefings.length) return null;

  // Never fall back to live fights, even on a direct link or after a reassignment.
  const published = war.briefings.map(row => ({ ...row, plan: briefingSchema.parse(row.snapshot) }));
  const { plan: latest, publishedAt } = published[0];
  const ids = new Set<number>();
  for (const { plan } of published) {
    for (const f of plan.fights) {
      if (f.attackerId) ids.add(f.attackerId);
      if (f.defenderId) ids.add(f.defenderId);
      f.prefights.forEach(p => ids.add(p.championId));
    }
    plan.tasks.forEach(t => ids.add(t.championId));
    plan.extras.forEach(id => ids.add(id));
  }
  const champions = await prisma.champion.findMany({ where: { id: { in: [...ids] } }, ...champion });
  const byId = new Map(champions.map(c => [c.id, c]));
  const onDefense = new Set(war.alliance.activeDefensePlan?.placements.map(p => p.defenderId));
  published.sort((a, b) => a.battlegroup - b.battlegroup);
  const fights = published.flatMap(({ battlegroup, plan }) => plan.fights.map(f => {
    const route = fightRoute(f.node, plan.mapType);
    const attacker = f.attackerId ? byId.get(f.attackerId) ?? null : null;
    return {
      id: f.id, battlegroup, season: plan.season, mapType: plan.mapType, warTier: plan.tier,
      node: f.node, nodeId: f.nodeId, route, attacker, notes: f.notes,
      masteryRequirements: readMasteryRequirements(f.masteryRequirements),
      defender: f.defenderId ? byId.get(f.defenderId) ?? null : null,
      prefights: f.prefights.map(p => ({
        name: byId.get(p.championId)?.name ?? "Unknown", provider: p.playerId === playerId ? "You" : p.provider,
      })),
    };
  }));
  const prefights = published.flatMap(({ battlegroup, plan }) => plan.tasks.flatMap(t => {
    const c = byId.get(t.championId);
    if (!c) return [];
    return [{ champion: c, node: t.node, battlegroup, target: t.target }];
  }));
  const extras = published.flatMap(({ plan }) => plan.extras.flatMap(id => {
    const champion = byId.get(id);
    return champion ? [{ champion }] : [];
  }));
  const team = briefingTeam(fights, prefights, extras);

  return {
    id: war.id, season: latest.season, warNumber: latest.warNumber, tier: latest.tier, enemy: latest.enemy,
    publishedAt, groups: published.map(row => row.battlegroup), team, prefights, mapType: latest.mapType,
    conflicts: team.filter(c => onDefense.has(c.id)), fights,
  };
}

export type MyWar = NonNullable<Awaited<ReturnType<typeof getMyWar>>>;
// Enrich only the full briefing. The homepage doesn't need roster, map or history queries.
export async function getBriefingDetails(viewer: Viewer, war: MyWar) {
  const matchups = war.fights.flatMap(f => f.attacker && f.defender
    ? [{ id: f.id, nodeId: f.nodeId, attackerId: f.attacker.id, defenderId: f.defender.id }]
    : []);
  const [roster, nodes, videos, masteryCheck] = await Promise.all([
    war.team.length ? prisma.roster.findMany({
      where: { playerId: viewer.id, championId: { in: war.team.map(c => c.id) } },
      select: { championId: true, stars: true, rank: true, isAwakened: true, sigLevel: true, isAscended: true, ascensionLevel: true },
    }) : [],
    war.fights.length ? prisma.warNode.findMany({
      where: { id: { in: war.fights.map(f => f.nodeId) } },
      select: { id: true, allocations: { include: { nodeModifier: true } } },
    }) : [],
    getMatchupVideos(viewer, war.tier, matchups),
    war.fights.some(f => f.masteryRequirements?.length)
      ? listMasteryPresets(viewer.id).then(setups => checkWarMasteries(war.fights, setups))
        .catch(() => ({ status: "unavailable" as const }))
      : undefined,
  ]);
  const allocations = new Map(nodes.map(n => [n.id, n.allocations]));
  const fights = war.fights.map(f => ({ ...f, modifiers: getActiveModifiers(allocations.get(f.nodeId) ?? [], f) }));
  return { fights, roster, videos, masteryCheck };
}

export type MatchVideo = { id: string; attempt?: string; fightId?: string; season: number; warNumber: number | null; player: string | undefined };
const video = { select: { id: true, status: true, visibility: true, submittedById: true } } as const;

// Match all visible assignments together. A historical fight can also have private sibling recordings.
export async function getMatchupVideos(viewer: Viewer, tier: number, fights: Matchup[]) {
  const results = new Map<string, MatchVideo[]>();
  const matches = fights.map(({ nodeId, attackerId, defenderId }) => ({ nodeId, attackerId, defenderId }));
  if (!matches.length) return results;
  const history = await prisma.warFight.findMany({
    where: {
      war: { status: "FINISHED", warTier: tier },
      AND: [{ OR: matches }, fightHasVisibleRecording(viewer)],
    },
    select: {
      id: true, nodeId: true, defenderId: true, attackerId: true, video,
      attemptCount: true, attemptNumber: true, contribution: true,
      recordings: { select: { position: true, startSeconds: true, video } },
      war: { select: { allianceId: true, season: true, warNumber: true } },
      player: { select: { ingameName: true } },
    },
    orderBy: [{ death: "asc" }, { createdAt: "desc" }, { id: "asc" }],
  });
  for (const fight of fights) {
    const clips = new Map<string, MatchVideo>();
    for (const row of history) {
      if (row.nodeId !== fight.nodeId || row.defenderId !== fight.defenderId || row.attackerId !== fight.attackerId) continue;
      for (const clip of getFightRecordings(row)) {
        if (!canViewFightRecording(clip, row.war.allianceId, viewer) || clips.has(clip.id)) continue;
        const timed = row.recordings.some(link => link.video.id === clip.id && link.startSeconds != null);
        clips.set(clip.id, { id: clip.id,
          ...(row.attemptCount > 1 && { attempt: attemptLabel(row) + " · " + creditLabel(row) }),
          ...(timed && { fightId: row.id }), season: row.war.season, warNumber: row.war.warNumber, player: row.player?.ingameName });
      }
    }
    results.set(fight.id, [...clips.values()]);
  }
  return results;
}

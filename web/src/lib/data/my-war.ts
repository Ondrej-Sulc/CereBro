import type { Player, Prisma } from "@prisma/client";
import { getPathInfo, getNodeCategory } from "@cerebro/core/data/war-planning/path-logic";
import { canViewFightRecording, fightHasVisibleRecording, getFightRecordings } from "@cerebro/core/domain/war-recordings";
import { prisma } from "@/lib/prisma";
import { briefingSchema } from "@cerebro/core/domain/war-briefing";

type Viewer = Pick<Player, "id" | "allianceId" | "isBotAdmin">;
const champion = { select: { id: true, name: true, class: true, images: true } } as const;
export type WarChampion = Prisma.ChampionGetPayload<typeof champion>;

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
  const team = new Map<number, WarChampion>();
  const onDefense = new Set(war.alliance.activeDefensePlan?.placements.map(p => p.defenderId));
  published.sort((a, b) => a.battlegroup - b.battlegroup);
  const fights = published.flatMap(({ battlegroup, plan }) => plan.fights.map(f => {
    const path = plan.mapType === "STANDARD" ? getPathInfo(f.node) : null;
    const route = path ? `Section ${path.section} · Path ${path.path}`
      : plan.mapType === "BIG_THING" ? "Big Thing" : getNodeCategory(f.node) === "boss" ? "Boss" : "Mini-boss";
    const attacker = f.attackerId ? byId.get(f.attackerId) ?? null : null;
    if (attacker) team.set(attacker.id, attacker);
    return {
      id: f.id, battlegroup, node: f.node, nodeId: f.nodeId, route, attacker, notes: f.notes,
      defender: f.defenderId ? byId.get(f.defenderId) ?? null : null,
      prefights: f.prefights.map(p => ({
        name: byId.get(p.championId)?.name ?? "Unknown", provider: p.playerId === playerId ? "You" : p.provider,
      })),
    };
  }));
  const prefights = published.flatMap(({ battlegroup, plan }) => plan.tasks.flatMap(t => {
    const c = byId.get(t.championId);
    if (!c) return [];
    team.set(c.id, c);
    return [{ champion: c, node: t.node, battlegroup, target: t.target }];
  }));
  for (const { plan } of published) {
    for (const id of plan.extras) {
      const c = byId.get(id);
      if (c) team.set(id, c);
    }
  }

  return {
    id: war.id, season: latest.season, warNumber: latest.warNumber, tier: latest.tier, enemy: latest.enemy,
    publishedAt, groups: published.map(row => row.battlegroup), team: [...team.values()], prefights,
    conflicts: [...team.values()].filter(c => onDefense.has(c.id)), fights,
  };
}

export type MyWar = NonNullable<Awaited<ReturnType<typeof getMyWar>>>;
export type MyFight = MyWar["fights"][number];
export type MatchVideo = { id: string; season: number; warNumber: number | null; player: string | undefined };
const video = { select: { id: true, status: true, visibility: true, submittedById: true } } as const;

// Match all visible assignments together. A historical fight can also have private sibling recordings.
export async function getMyWarVideos(viewer: Viewer, tier: number, fights: MyFight[]) {
  const results = new Map<string, MatchVideo[]>();
  const matches = fights.flatMap(f => f.attacker && f.defender
    ? [{ nodeId: f.nodeId, attackerId: f.attacker.id, defenderId: f.defender.id }]
    : []);
  if (!matches.length) return results;
  const history = await prisma.warFight.findMany({
    where: {
      war: { status: "FINISHED", warTier: tier },
      AND: [{ OR: matches }, fightHasVisibleRecording(viewer)],
    },
    select: {
      nodeId: true, defenderId: true, attackerId: true, video,
      recordings: { select: { position: true, video } },
      war: { select: { allianceId: true, season: true, warNumber: true } },
      player: { select: { ingameName: true } },
    },
    orderBy: [{ death: "asc" }, { createdAt: "desc" }, { id: "asc" }],
  });
  for (const fight of fights) {
    const clips = new Map<string, MatchVideo>();
    for (const row of history) {
      if (row.nodeId !== fight.nodeId || row.defenderId !== fight.defender?.id || row.attackerId !== fight.attacker?.id) continue;
      for (const clip of getFightRecordings(row)) {
        if (!canViewFightRecording(clip, row.war.allianceId, viewer) || clips.has(clip.id)) continue;
        clips.set(clip.id, { id: clip.id, season: row.war.season, warNumber: row.war.warNumber, player: row.player?.ingameName });
      }
    }
    results.set(fight.id, [...clips.values()]);
  }
  return results;
}

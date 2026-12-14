import type { Player, Prisma } from "@prisma/client";
import { getPathInfo, getNodeCategory } from "@cerebro/core/data/war-planning/path-logic";
import { canViewFightRecording, fightHasVisibleRecording, getFightRecordings } from "@cerebro/core/domain/war-recordings";
import { prisma } from "@/lib/prisma";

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
      id: true, season: true, warNumber: true, warTier: true, enemyAlliance: true, mapType: true,
      alliance: { select: { activeDefensePlan: { select: {
        placements: { where: { playerId }, select: { defenderId: true } },
      } } } },
      extraChampions: { where: { playerId }, select: { champion, battlegroup: true } },
      fights: {
        where: { OR: [{ playerId }, { prefightChampions: { some: { playerId } } }] },
        orderBy: [{ battlegroup: "asc" }, { node: { nodeNumber: "asc" } }],
        select: {
          id: true, battlegroup: true, notes: true, nodeId: true, node: { select: { nodeNumber: true } },
          playerId: true, player: { select: { ingameName: true } }, attacker: champion, defender: champion,
          prefightChampions: { select: { playerId: true, player: { select: { ingameName: true } }, champion } },
        },
      },
    },
  });
  if (!war || (!war.fights.length && !war.extraChampions.length)) return null;

  const team = new Map<number, WarChampion>();
  const fights = war.fights.filter(f => f.playerId === playerId);
  for (const { attacker } of fights) {
    if (attacker) team.set(attacker.id, attacker);
  }
  const prefights = war.fights.flatMap(f => f.prefightChampions
    .filter(p => p.playerId === playerId)
    .map(p => {
      team.set(p.champion.id, p.champion);
      return {
        champion: p.champion, node: f.node.nodeNumber, battlegroup: f.battlegroup,
        target: f.playerId === playerId ? "yourself" : f.player?.ingameName,
      };
    }));
  for (const extra of war.extraChampions) team.set(extra.champion.id, extra.champion);
  const onDefense = new Set(war.alliance.activeDefensePlan?.placements.map(p => p.defenderId));
  const groups = new Set([...war.fights, ...war.extraChampions].map(f => f.battlegroup));

  return {
    id: war.id, season: war.season, warNumber: war.warNumber, tier: war.warTier, enemy: war.enemyAlliance,
    groups: [...groups].sort(), team: [...team.values()], prefights,
    conflicts: [...team.values()].filter(c => onDefense.has(c.id)),
    fights: fights.map(f => {
      const node = f.node.nodeNumber;
      const path = war.mapType === "STANDARD" ? getPathInfo(node) : null;
      const route = path ? `Section ${path.section} · Path ${path.path}`
        : war.mapType === "BIG_THING" ? "Big Thing" : getNodeCategory(node) === "boss" ? "Boss" : "Mini-boss";
      return {
        id: f.id, battlegroup: f.battlegroup, node, nodeId: f.nodeId, route,
        attacker: f.attacker, defender: f.defender, notes: f.notes?.trim(),
        prefights: f.prefightChampions.map(p => ({
          name: p.champion.name, provider: p.playerId === playerId ? "You" : p.player?.ingameName,
        })),
      };
    }),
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

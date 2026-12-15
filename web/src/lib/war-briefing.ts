import type { ChampionClass, Roster, WarMapType } from "@prisma/client";
import { getNodeCategory, getPathInfo } from "@cerebro/core/data/war-planning/path-logic";

export type BriefingChampion = { id: number; name: string; class: ChampionClass; images: unknown };
export type RosterInfo = Pick<Roster, "championId" | "stars" | "rank" | "sigLevel" | "isAwakened" | "isAscended" | "ascensionLevel">;
export type Matchup = { id: string; nodeId: number; attackerId: number; defenderId: number };

export function fightRoute(node: number, map: WarMapType) {
  if (map === "BIG_THING") return "Big Thing";
  const path = getPathInfo(node);
  return path ? `Section ${path.section} · Path ${path.path}` : getNodeCategory(node) === "boss" ? "Boss" : "Mini-boss";
}

export function briefingTeam(
  attacks: { attacker: BriefingChampion | null }[],
  tasks: { champion: BriefingChampion }[],
  extras: { champion: BriefingChampion; extraId?: string }[],
) {
  type Role = "attacker" | "prefight" | "extra";
  const team = new Map<number, BriefingChampion & { roles: Set<Role>; extraId?: string }>();
  function add(champion: BriefingChampion, role: Role, extraId?: string) {
    const member = team.get(champion.id) ?? { ...champion, roles: new Set<Role>(), extraId };
    member.roles.add(role);
    if (extraId) member.extraId = extraId;
    team.set(champion.id, member);
  }
  for (const { attacker } of attacks) if (attacker) add(attacker, "attacker");
  for (const { champion } of tasks) add(champion, "prefight");
  for (const { champion, extraId } of extras) add(champion, "extra", extraId);
  return [...team.values()];
}

export function bestRosterEntry(roster: RosterInfo[], championId: number) {
  return roster.filter(r => r.championId === championId).sort((a, b) =>
    b.stars - a.stars || b.rank - a.rank || Number(b.isAscended) - Number(a.isAscended) || b.sigLevel - a.sigLevel
  )[0];
}

import type { Prisma } from "@prisma/client";
import { fightHasVisibleRecording, type RecordingViewer } from "@cerebro/core/domain/war-recordings";
import type { ArchiveFilters } from "./war-archive-filters";

// The results and filter preview must agree, including for private alliance fights.
export function archiveWhere(filters: ArchiveFilters, viewer: RecordingViewer): Prisma.WarFightWhereInput {
  const { q, map, attacker, defender, node, season, war, tier, player, alliance, battlegroup, hasVideo, outcome } = filters;
  const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  const visible = fightHasVisibleRecording(viewer);
  return {
    AND: [
      { war: { status: "FINISHED", mapType: map } },
      { attacker: { isNot: null } },
      { defender: { isNot: null } },
      { player: { isNot: null } },
      hasVideo || !viewer?.allianceId ? visible : { OR: [visible, { war: { allianceId: viewer.allianceId } }] },
      q ? { OR: [
        fightHasVisibleRecording(viewer, { description: contains(q) }),
        { player: { ingameName: contains(q) } },
        { attacker: { name: contains(q) } },
        { defender: { name: contains(q) } },
      ] } : {},
      attacker ? { attacker: { name: contains(attacker) } } : {},
      defender ? { defender: { name: contains(defender) } } : {},
      node ? { node: { nodeNumber: Number(node) } } : {},
      war ? { war: { warNumber: war === "0" ? null : Number(war) } } : {},
      season.length ? { war: { season: { in: season.map(Number) } } } : {},
      tier ? { war: { warTier: Number(tier) } } : {},
      player ? { player: { ingameName: contains(player) } } : {},
      alliance ? { war: { alliance: { name: contains(alliance) } } } : {},
      battlegroup ? { battlegroup: Number(battlegroup) } : {},
      outcome === "solo" ? { death: 0, attemptCount: 1 } : {},
      outcome === "deaths" ? { death: { gt: 0 } } : {},
    ],
  };
}

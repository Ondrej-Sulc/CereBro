import { NextResponse } from "next/server";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { withRouteContext } from "@/lib/with-request-context";
import { toMasteryPreset } from "@/lib/masteries/storage";
import { readMasteryRequirements, type WarMasteryData } from "@/lib/masteries/war";

// The open battlegroup is supplied by the editor, including optimistic edits.
// Read the other groups here so a player can't get two conflicting suggestions.
export const GET = withRouteContext(async request => {
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer) return new Response(null, { status: 401 });
  const allianceId = viewer.allianceId;
  if (!allianceId) return new Response(null, { status: 403 });
  const query = new URL(request.url).searchParams;
  const id = query.get("warId");
  const bg = Number(query.get("battlegroup"));
  if (!id || ![1, 2, 3].includes(bg)) return new Response(null, { status: 400 });

  const war = await prisma.war.findFirst({
    where: { id, allianceId, alliance: { members: { some: { id: viewer.id } } } },
    select: {
      alliance: { select: { members: { select: { id: true, masteryPresets: true } } } },
      fights: {
        where: { attemptOfId: null, playerId: { not: null }, battlegroup: { not: bg } },
        select: { playerId: true, node: { select: { nodeNumber: true } }, battlegroup: true, masteryRequirements: true },
      },
    },
  });
  if (!war) return new Response(null, { status: 404 });
  const data: WarMasteryData = {
    setups: war.alliance.members.flatMap(member => member.masteryPresets.map(row => {
      const { slot, name, ranks } = toMasteryPreset(row);
      return { playerId: member.id, slot, name, ranks };
    })),
    assignments: war.fights.flatMap(f => {
      const masteryRequirements = readMasteryRequirements(f.masteryRequirements);
      return f.playerId && masteryRequirements.length
        ? [{ playerId: f.playerId, node: f.node.nodeNumber, battlegroup: f.battlegroup, masteryRequirements }] : [];
    }),
  };
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
});

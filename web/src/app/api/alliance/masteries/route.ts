import { NextResponse } from "next/server";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { toMasteryPreset } from "@/lib/masteries/storage";
import { prisma } from "@/lib/prisma";
import { withRouteContext } from "@/lib/with-request-context";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withRouteContext(async () => {
  const viewer = await getUserPlayerWithAlliance();
  if (!viewer) return json({ error: "Unauthorized" }, 401);
  if (!viewer.allianceId) return json({ error: "Alliance membership required" }, 403);

  // Recheck the viewer's membership in the same query that reads teammates' setups.
  const rows = await prisma.playerMasteryPreset.findMany({
    where: {
      isDefense: true,
      player: {
        allianceId: viewer.allianceId,
        alliance: { members: { some: { id: viewer.id } } },
      },
    },
  });
  const setups = rows.map(row => {
    const { ranks, updatedAt } = toMasteryPreset(row);
    return { playerId: row.playerId, ranks, updatedAt };
  });
  return json({ allianceId: viewer.allianceId, setups });
});

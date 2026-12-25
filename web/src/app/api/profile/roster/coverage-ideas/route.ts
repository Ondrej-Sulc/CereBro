import { NextResponse } from "next/server";
import { getPersonalSupport } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { loadRosterEntries } from "@/lib/data/roster-collection";
import { prisma } from "@/lib/prisma";
import { indexCoverage, rosterCoverage } from "@/lib/roster-coverage";
import { coveragePlans } from "@/lib/roster-coverage-plans";
import { createRosterFilterIndex } from "@/lib/roster-filtering";
import { withRouteContext } from "@/lib/with-request-context";

const headers = { "Cache-Control": "private, no-store" };

export const GET = withRouteContext(async (request: Request) => {
  const player = await getUserPlayerWithAlliance();
  if (!player) return NextResponse.json({ error: "Sign in and select a profile." }, { status: 401, headers });

  const params = new URL(request.url).searchParams;
  if (params.get("playerId") !== player.id) {
    return NextResponse.json({ error: "Active profile changed." }, { status: 403, headers });
  }
  const stars = Number(params.get("stars"));
  const rank = Number(params.get("rank"));
  if (!Number.isInteger(stars) || stars < 1 || stars > 7 || !Number.isInteger(rank) || rank < 1 || rank > 6) {
    return NextResponse.json({ error: "Invalid coverage filters." }, { status: 400, headers });
  }

  const support = await getPersonalSupport(prisma, {
    playerId: player.id, botUserId: player.botUserId, discordId: player.discordId,
  });
  if (!support.reason) return NextResponse.json({ access: "locked" }, { headers });

  const { roster, allChampions } = await loadRosterEntries({ id: player.id, canManageAttackReservations: false });
  const catalog = indexCoverage(createRosterFilterIndex(roster, allChampions));
  const scope = { stars, rank };
  const plans = coveragePlans(catalog, rosterCoverage(catalog, scope, ""), scope);
  return NextResponse.json({ access: "unlocked", plans }, { headers });
});

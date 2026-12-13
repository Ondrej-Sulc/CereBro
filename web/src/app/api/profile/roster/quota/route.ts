import { NextResponse } from "next/server";
import { getRosterScreenshotQuota } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { rosterQuotaSummary } from "@/lib/roster-quota-summary";
import { withRouteContext } from "@/lib/with-request-context";

// The uploader's original tab can recheck access without discarding local files.
export const GET = withRouteContext(async () => {
  const headers = { "Cache-Control": "private, no-store" };
  const actor = await getUserPlayerWithAlliance();
  if (!actor) return NextResponse.json({ error: "Sign in and select a profile." }, { status: 401, headers });

  const quota = await getRosterScreenshotQuota({
    playerId: actor.id,
    botUserId: actor.botUserId,
    discordId: actor.discordId,
    allianceId: actor.allianceId,
  }, 0, { prisma, webRoster: true });

  return NextResponse.json(rosterQuotaSummary(quota), { headers });
});

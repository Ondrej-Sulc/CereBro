import { recordChampionPrestige } from "@cerebro/core/services/playerPrestigeService";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import logger from "@/lib/logger";
import { loadPlayerRosterPrestigeInsightSnapshot } from "@/lib/roster-recommendation-service";
import { withRouteContext } from "@/lib/with-request-context";

export const POST = withRouteContext(async (req: Request) => {
  try {
    const player = await getUserPlayerWithAlliance();
    if (!player) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Bind the request to the profile that was active when the page loaded.
    const body = await req.json().catch(() => null);
    if (body?.playerId !== player.id) {
      return NextResponse.json({ error: "Reload your roster before syncing prestige." }, { status: 409 });
    }
    const { insights: { top30Average } } = await loadPlayerRosterPrestigeInsightSnapshot(player.id, {});
    if (top30Average <= 0 || Math.abs(top30Average - (player.championPrestige ?? 0)) <= 1) {
      return NextResponse.json({ success: true });
    }
    await recordChampionPrestige(prisma, player.id, top30Average);
    revalidatePath("/profile");
    revalidatePath("/relics", "layout");

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error({ error }, "Error in update-prestige route");
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
});

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { canPlanAllianceWar } from "@/lib/alliance-permissions";
import { clearCache } from "@/lib/cache";
import logger from "@/lib/logger";
import { withRouteContext } from "@/lib/with-request-context";

const reservationSchema = z.object({
  rosterId: z.string().min(1),
  reservedForAttack: z.boolean().optional(),
  preferAvoidOnAttack: z.boolean().optional(),
}).refine(data => (data.reservedForAttack === undefined) !== (data.preferAvoidOnAttack === undefined));

export const PATCH = withRouteContext(async (req: Request) => {
  try {
    const player = await getUserPlayerWithAlliance();
    if (!player) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { rosterId, reservedForAttack, preferAvoidOnAttack } = reservationSchema.parse(body);

    const rosterEntry = await prisma.roster.findUnique({
      where: { id: rosterId },
      include: {
        player: {
          select: {
            id: true,
            ingameName: true,
            allianceId: true,
          },
        },
      },
    });

    if (!rosterEntry) {
      return NextResponse.json({ error: "Roster entry not found" }, { status: 404 });
    }

    const isOwner = rosterEntry.playerId === player.id;
    if (!isOwner && preferAvoidOnAttack !== undefined) {
      return NextResponse.json({ error: "Only the roster owner can change this preference" }, { status: 403 });
    }

    const canPlanSameAlliance =
      player.allianceId !== null &&
      player.allianceId === rosterEntry.player.allianceId &&
      canPlanAllianceWar(player, player.isBotAdmin);

    if (!isOwner && !player.isBotAdmin && !canPlanSameAlliance) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    if (!isOwner) {
      logger.info(
        {
          actor: player.id,
          actorName: player.ingameName,
          target: rosterEntry.playerId,
          targetName: rosterEntry.player.ingameName,
          rosterId: rosterEntry.id,
          championId: rosterEntry.championId,
          stars: rosterEntry.stars,
          reservedForAttack,
        },
        "Planner/admin roster attack reservation update"
      );
    }

    let result;
    if (preferAvoidOnAttack !== undefined) {
      const preference = { playerId: rosterEntry.playerId, championId: rosterEntry.championId };
      if (preferAvoidOnAttack) {
        await prisma.playerAttackPreference.createMany({ data: [preference], skipDuplicates: true });
      } else {
        await prisma.playerAttackPreference.deleteMany({ where: preference });
      }
      result = { preferAvoidOnAttack };
    } else {
      result = await prisma.roster.update({ where: { id: rosterId }, data: { reservedForAttack } });
    }

    revalidatePath("/profile/roster");
    revalidatePath("/champions");
    revalidatePath(`/player/${rosterEntry.playerId}/roster`);
    if (rosterEntry.player.allianceId) {
      clearCache(`alliance-members-${rosterEntry.player.allianceId}`);
    }

    return NextResponse.json(result);
  } catch (error) {
    logger.error({ error }, "Error updating roster war preference");
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid data", details: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
});

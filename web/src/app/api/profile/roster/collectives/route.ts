import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { classList, rankField, readCollectives } from "@/lib/strongest-team/settings";
import { withRouteContext } from "@/lib/with-request-context";

const patch = z.strictObject({
  playerId: z.string().min(1),
  change: z.union([
    z.strictObject({ enabled: z.boolean() }),
    z.strictObject({ reset: z.literal(true) }),
    z.strictObject({ className: z.enum(classList), rank: z.int().min(0).max(25).nullable() }),
  ]),
});

export const PATCH = withRouteContext(async (request: Request) => {
  const player = await getUserPlayerWithAlliance();
  if (!player) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid Collective settings" }, { status: 400 });
  if (parsed.data.playerId !== player.id) {
    return NextResponse.json({ error: "Active profile changed" }, { status: 409 });
  }

  // Patch just the selected class so an older tab cannot overwrite other ranks.
  const { change } = parsed.data;
  const data = "reset" in change
    ? Object.fromEntries(classList.map((cls) => [rankField(cls), null]))
    : "enabled" in change
      ? { enabled: change.enabled }
      : { [rankField(change.className)]: change.rank };
  const saved = await prisma.playerCollectiveSettings.upsert({
    where: { playerId: player.id },
    create: { playerId: player.id, ...data },
    update: data,
  });
  return NextResponse.json(readCollectives(saved));
});

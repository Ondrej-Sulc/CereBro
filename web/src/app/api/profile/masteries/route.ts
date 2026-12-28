import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { CATALOG_VERSION, MASTERIES } from "@/lib/masteries/catalog";
import { listMasteryPresets, toMasteryPreset } from "@/lib/masteries/storage";
import { prisma } from "@/lib/prisma";
import { withRouteContext } from "@/lib/with-request-context";

const caps = new Map(MASTERIES.map(node => [node.id, node.maxRank]));
const preset = z.strictObject({
  playerId: z.string().min(1),
  isDefense: z.boolean(),
  name: z.string().trim().min(1).max(48).refine(name => !name.includes("\0")),
  ranks: z.custom<Record<string, number>>(value =>
    !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([key, rank]) => {
      const cap = caps.get(key);
      return cap !== undefined && Number.isInteger(rank) && rank >= 0 && rank <= cap;
    })
  ),
});
const target = z.strictObject({
  playerId: z.string().min(1),
  id: z.string().min(1).max(128).refine(id => !id.includes("\0")),
  revision: z.int32().positive(),
});
const create = preset.extend({ slot: z.int().min(1).max(3) });
const edit = preset.extend(target.shape);

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

const wrongProfile = () => json({ error: "Active profile changed. Reload your masteries." }, 409);
const conflict = () => json({ error: "Your saved setups changed. Reload your masteries." }, 409);

export const GET = withRouteContext(async (request: Request) => {
  const player = await getUserPlayerWithAlliance();
  if (!player) return json({ error: "Unauthorized" }, 401);
  if (new URL(request.url).searchParams.get("playerId") !== player.id) return wrongProfile();
  return json({ presets: await listMasteryPresets(player.id) });
});

function mutation<T extends { playerId: string }>(
  schema: z.ZodType<T>,
  save: (input: T) => Promise<Response>,
) {
  return withRouteContext(async (request: Request) => {
    const player = await getUserPlayerWithAlliance();
    if (!player) return json({ error: "Unauthorized" }, 401);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return json({ error: "Expected a JSON request" }, 415);
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid mastery setup" }, 400);
    if (parsed.data.playerId !== player.id) return wrongProfile();
    return save(parsed.data);
  });
}

async function saveSetup(input: z.infer<typeof create> | z.infer<typeof edit>) {
  const { playerId, name, ranks, isDefense } = input;
  const data = { name, ranks, isDefense, catalogVersion: CATALOG_VERSION };
  try {
    const result = await prisma.$transaction(async tx => {
      if (isDefense) {
        await tx.playerMasteryPreset.updateMany({
          where: { playerId, isDefense: true, ...("id" in input && { id: { not: input.id } }) },
          data: { isDefense: false, revision: { increment: 1 } },
        });
      }

      // A stale revision must throw inside the transaction to undo any defense change.
      const row = "slot" in input
        ? await tx.playerMasteryPreset.create({ data: { ...data, playerId, slot: input.slot } })
        : await tx.playerMasteryPreset.update({
            where: { playerId, id: input.id, revision: input.revision },
            data: { ...data, revision: { increment: 1 } },
          });
      return { preset: toMasteryPreset(row), presets: await listMasteryPresets(playerId, tx) };
    });
    return json(result, "slot" in input ? 201 : 200);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2025", "P2034"].includes(error.code)) return conflict();
    throw error;
  }
}

export const POST = mutation(create, saveSetup);
export const PUT = mutation(edit, saveSetup);

export const DELETE = mutation(target, async where => {
  const result = await prisma.playerMasteryPreset.deleteMany({ where });
  return result.count ? json({ ok: true }) : conflict();
});

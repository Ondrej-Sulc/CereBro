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
const edit = preset.extend(target.shape);

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

const wrongProfile = () => json({ error: "Active profile changed. Reload your masteries." }, 409);
const conflict = () => json({ error: "This preset changed or was deleted. Reload your masteries." }, 409);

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
    if (!parsed.success) return json({ error: "Invalid mastery preset" }, 400);
    if (parsed.data.playerId !== player.id) return wrongProfile();
    return save(parsed.data);
  });
}

export const POST = mutation(preset, async data => {
  const row = await prisma.playerMasteryPreset.create({ data: { ...data, catalogVersion: CATALOG_VERSION } });
  return json({ preset: toMasteryPreset(row) }, 201);
});

// Match profile and revision in the mutation itself so a stale tab cannot overwrite a newer save.
export const PUT = mutation(edit, async ({ playerId, id, revision, name, ranks }) => {
  const [row] = await prisma.playerMasteryPreset.updateManyAndReturn({
    where: { playerId, id, revision },
    data: { name, ranks, catalogVersion: CATALOG_VERSION, revision: { increment: 1 } },
  });
  return row ? json({ preset: toMasteryPreset(row) }) : conflict();
});

export const DELETE = mutation(target, async where => {
  const result = await prisma.playerMasteryPreset.deleteMany({ where });
  return result.count ? json({ ok: true }) : conflict();
});

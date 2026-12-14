import { NextRequest, NextResponse } from "next/server";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { isSameRequestOrigin } from "@/lib/bounded-request";
import { readDiagnostic, withdrawDiagnostic } from "@/lib/roster-diagnostic-storage";
import { withRouteContext } from "@/lib/with-request-context";

type Context = { params: Promise<{ id: string }> };
const status = (code: number) => new NextResponse(null, { status: code });

export const GET = withRouteContext(async (req: NextRequest, { params }: Context) => {
  if (!isSameRequestOrigin(req)) return status(403);
  const actor = await getUserPlayerWithAlliance();
  if (!actor?.isBotAdmin) return status(actor ? 403 : 401);
  const { id } = await params;
  const image = await readDiagnostic(id).catch(() => null);
  if (image === null) return status(503);
  if (!image) return status(404);
  return new NextResponse(new Uint8Array(image), { headers: {
    "Content-Type": "image/webp", "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
  } });
});

export const DELETE = withRouteContext(async (req: NextRequest, { params }: Context) => {
  if (!isSameRequestOrigin(req)) return status(403);
  const actor = await getUserPlayerWithAlliance();
  if (!actor) return status(401);
  const { id } = await params;
  return status(await withdrawDiagnostic(id, actor.id));
});

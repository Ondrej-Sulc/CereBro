import { serveAdminArtwork } from "@/lib/game-artwork/admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string; variant: string }> }) {
  const { id, variant } = await context.params;
  return serveAdminArtwork(request, id, variant);
}
export const HEAD = GET;

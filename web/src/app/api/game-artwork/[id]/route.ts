import { serveAdminArtwork } from "@/lib/game-artwork/admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return serveAdminArtwork(request, (await context.params).id);
}

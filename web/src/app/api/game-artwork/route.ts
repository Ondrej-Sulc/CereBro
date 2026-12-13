import { serveAdminArtwork } from "@/lib/game-artwork/admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return serveAdminArtwork(request);
}

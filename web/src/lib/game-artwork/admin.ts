import { isUserBotAdmin } from "@/lib/auth-helpers";
import { serveArtwork } from "./api";

const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };

// Keep web session handling out of the private artwork service bundle.
export async function serveAdminArtwork(request: Request, id?: string, variant?: string) {
  if (!await isUserBotAdmin()) return new Response(null, { status: 403, headers: privateHeaders });

  const response = await serveArtwork(request, id, variant);
  // Override caching even for upstream responses and conditional requests.
  response.headers.set("Cache-Control", privateHeaders["Cache-Control"]);
  response.headers.append("Vary", "Cookie");
  return response;
}

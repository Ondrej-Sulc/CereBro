import { isUserBotAdmin } from "@/lib/auth-helpers";
import items from "./curated.json";
import { popularArtwork } from "./popular";
import { serveArtwork } from "./api";

const reviewed = new Map(items.map(item => [item.id, item]));

export function catalogPublished() {
  return process.env.GAME_ARTWORK_PUBLIC === "1";
}

export async function serveCatalogImage(request: Request, id: string, variant: string) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  if (!catalogPublished() && !await isUserBotAdmin()) return new Response(null, { status: 403, headers });
  const item = reviewed.get(id);
  if (!item || (variant !== "preview" && variant !== "original")) return new Response(null, { status: 404, headers });
  const response = await serveArtwork(request, item.id, variant);
  const jpeg = variant === "original" && item.format === "JPEG";
  if (response.status !== 304 && (!response.ok || response.headers.get("content-type") !== (jpeg ? "image/jpeg" : "image/png"))) {
    await response.body?.cancel();
    return new Response(null, { status: response.ok ? 404 : response.status, headers });
  }
  const params = new URL(request.url).searchParams;
  const download = params.get("download") === "1";
  if (item.family !== "creator" && catalogPublished() && request.method === "GET" && variant === "original" &&
      response.status === 200 && !download && params.get("fromSearch") === "1") {
    popularArtwork.record(item.name);
  }
  const name = item.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
  response.headers.set("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${name}-${item.family}.${jpeg ? "jpg" : "png"}"`);
  response.headers.set("Cache-Control", headers["Cache-Control"]);
  response.headers.append("Vary", "Cookie");
  return response;
}

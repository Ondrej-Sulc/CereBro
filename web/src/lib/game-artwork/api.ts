import { setTimeout as sleep } from "node:timers/promises";
import { ArtworkError, assetId, parseFilters } from "./contract";
import { artworkFailure, artworkFile } from "./http";
import { artworkLibrary } from "./storage";

type Variant = "preview" | "original";
const noStore = { "Cache-Control": "no-store" };

// The private server always uses local storage. It never forwards a request.
export async function localArtwork(request: Request, id?: string, variant?: Variant) {
  try {
    if (id !== undefined) {
      assetId(id);
      if (variant) return artworkFile(request, id, variant);
      return Response.json(artworkLibrary().detail(id), { headers: noStore });
    }
    const filters = parseFilters(new URL(request.url).searchParams);
    return Response.json(artworkLibrary().search(filters), { headers: noStore });
  } catch (error) {
    return artworkFailure(error);
  }
}

function privateOrigin(value: string) {
  const url = new URL(value);
  if (url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    !(url.hostname.endsWith(".railway.internal") || ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname))) {
    throw new Error("Invalid private artwork origin");
  }
  return url.origin;
}

// The first private request can wake a sleeping container before it listens.
// Retry only reads that haven't started streaming, within one shared deadline.
async function fetchArtwork(url: URL, init: RequestInit & { signal: AbortSignal }) {
  if (url.hostname.endsWith(".railway.internal")) {
    for (const delay of [250, 750, 1500, 2500]) {
      try {
        const response = await fetch(url, init);
        if (![502, 503, 504].includes(response.status)) return response;
        await response.body?.cancel();
      } catch (error) {
        if (!(error instanceof TypeError) || init.signal.aborted) throw error;
      }
      await sleep(delay, undefined, { signal: init.signal });
    }
  }
  return fetch(url, init);
}

export async function serveArtwork(request: Request, id?: string, variant?: string) {
  try {
    if (id !== undefined) assetId(id);
    if (variant !== undefined && variant !== "preview" && variant !== "original") {
      throw new ArtworkError(404, "Image not found.");
    }
    const origin = process.env.GAME_ARTWORK_ORIGIN;
    if (!origin) return localArtwork(request, id, variant);

    // Construct the path from validated fields. Never forward cookies, user
    // authorization, the public Host header or an arbitrary request URL.
    const upstream = new URL("/api/game-artwork", privateOrigin(origin));
    const query = new URL(request.url).searchParams;
    if (id === undefined) {
      parseFilters(query);
      upstream.search = query.toString();
    } else {
      upstream.pathname += "/" + id;
      if (variant) {
        upstream.pathname += "/" + variant;
        if (query.get("download") === "1") upstream.search = "download=1";
      }
    }
    const headers = new Headers({ "accept-encoding": "identity" });
    const validator = request.headers.get("if-none-match");
    if (variant && validator) headers.set("if-none-match", validator);
    const response = await fetchArtwork(upstream, {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      cache: "no-store", redirect: "error", headers,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(variant ? 90_000 : 10_000)]),
    });
    const outgoing = new Headers();
    for (const name of ["content-type", "content-length", "content-disposition", "etag", "cache-control", "x-content-type-options"]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch (error) {
    return artworkFailure(error);
  }
}

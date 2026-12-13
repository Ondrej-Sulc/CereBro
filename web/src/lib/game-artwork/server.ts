import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import { localArtwork } from "./api";
import { artworkLibrary } from "./storage";

// Only serve the public catalog API. Never expose the mount as a file server.
export function createArtworkServer() {
  return createServer(async (req, res) => {
    const abort = new AbortController();
    res.once("close", () => abort.abort());
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }
      const url = new URL(req.url ?? "/", "http://artwork");
      if (url.pathname === "/ready") {
        artworkLibrary();
        res.writeHead(200, { "Cache-Control": "no-store" }).end("ready");
        return;
      }
      const match = /^\/api\/game-artwork(?:\/([a-f0-9]{64})(?:\/(preview|original))?)?$/.exec(url.pathname);
      if (!match) {
        res.writeHead(404).end();
        return;
      }
      const headers = new Headers();
      const validator = req.headers["if-none-match"];
      if (validator) headers.set("if-none-match", validator);
      const request = new Request(url, { method: req.method, headers, signal: abort.signal });
      const result = await localArtwork(request, match[1], match[2] as "preview" | "original" | undefined);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      if (!result.body || req.method === "HEAD") {
        await result.body?.cancel();
        res.end();
        return;
      }
      await pipeline(Readable.fromWeb(result.body as NodeWebStream<Uint8Array>), res);
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(503, { "Cache-Control": "no-store" }).end();
    }
  });
}

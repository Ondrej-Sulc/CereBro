import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssetsPage from "./page";
import FullLibrary from "./library/page";
import { popularArtwork } from "@/lib/game-artwork/popular";
import items from "@/lib/game-artwork/curated.json";
import { GET as catalogImage, HEAD as catalogHead } from "@/app/api/asset-catalog/[id]/[variant]/route";

import { GET as search } from "@/app/api/game-artwork/route";
import { GET as detail } from "@/app/api/game-artwork/[id]/route";
import { GET as file, HEAD as head } from "@/app/api/game-artwork/[id]/[variant]/route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), account: vi.fn(), owner: vi.fn(), serve: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({
  prisma: { account: { findFirst: mocks.account }, botUser: { findUnique: mocks.owner } },
}));
vi.mock("@/lib/game-artwork/api", () => ({ serveArtwork: mocks.serve }));
vi.mock("@/components/game-artwork/artwork-browser", () => ({ ArtworkBrowser: () => null }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error("redirect " + url); } }));

const id = "a".repeat(64);
const baseUrl = "https://example.test/api/asset-catalog";
function requests() {
  const base = "https://example.test/api/game-artwork";
  const params = Promise.resolve({ id });
  const get = (variant: string, method = "GET") => {
    const request = new Request(`${base}/${id}/${variant}?download=1`, {
      method, headers: { "if-none-match": "*" },
    });
    return (method === "HEAD" ? head : file)(request, { params: Promise.resolve({ id, variant }) });
  };
  return Promise.all([
    search(new Request(base)), detail(new Request(base + "/" + id), { params }),
    get("preview"), get("original"), get("preview", "HEAD"), get("original", "HEAD"),
  ]);
}

describe("unreleased asset library", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  beforeEach(() => {
    vi.stubEnv("GAME_ARTWORK_PUBLIC", "0");
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "web-user", isBotAdmin: true } });
    mocks.account.mockResolvedValue({ providerAccountId: "discord-user" });
    mocks.owner.mockResolvedValue({ isBotAdmin: true });
    mocks.serve.mockImplementation(() => new Response(null, { headers: { "Cache-Control": "public" } }));
  });

  it("preserves old admin searches and selected artwork in the main explorer", async () => {
    const searchParams = Promise.resolve({ family: "portraits", q: "Dr Doom", page: "3", asset: id });
    await expect(FullLibrary({ searchParams })).rejects.toThrow(`redirect /assets?usage=portraits&q=Dr+Doom&page=3&asset=${id}`);
  });

  it.each(["guest", "no linked account", "delegated permissions", "missing bot user"])(
    "blocks the page and all data routes before reading storage for %s", async kind => {
      if (kind === "guest") mocks.auth.mockResolvedValue(null);
      if (kind === "no linked account") mocks.account.mockResolvedValue(null);
      if (kind === "missing bot user") mocks.owner.mockResolvedValue(null);
      if (kind === "delegated permissions") mocks.owner.mockResolvedValue({ isBotAdmin: false, permissions: ["MANAGE_SYSTEM"] });
      await expect(AssetsPage()).rejects.toThrow("redirect /");
      await expect(FullLibrary({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect /");
      expect((await catalogImage(new Request(baseUrl), { params: Promise.resolve({ id: items[0].id, variant: "original" }) })).status).toBe(403);
      for (const response of await requests()) {
        expect(response.status).toBe(403);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.body).toBeNull();
      }
      expect(mocks.serve).not.toHaveBeenCalled();
    },
  );

  it("publishes only the reviewed catalog, leaving every admin endpoint restricted", async () => {
    vi.stubEnv("GAME_ARTWORK_PUBLIC", "1");
    mocks.auth.mockResolvedValue(null);
    expect(await AssetsPage()).toBeTruthy();
    await expect(FullLibrary({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect /");
    for (const response of await requests()) expect(response.status).toBe(403);
    for (const method of ["GET", "HEAD"]) {
      for (const variant of ["preview", "original", "detail"]) {
        for (const candidate of [id, "../x", items[0].id]) {
          if (candidate === items[0].id && variant !== "detail") continue;
          const handler = method === "HEAD" ? catalogHead : catalogImage;
          const response = await handler(new Request(baseUrl + "?download=1", { method }), {
            params: Promise.resolve({ id: candidate, variant }),
          });
          expect(response.status).toBe(404);
        }
      }
    }
    expect(mocks.serve).not.toHaveBeenCalled();
    mocks.serve.mockImplementation(() => new Response(null, { headers: { "content-type": "image/png" } }));
    const response = await catalogHead(new Request(baseUrl + "?download=1", { method: "HEAD" }), {
      params: Promise.resolve({ id: items[0].id, variant: "original" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment; filename=");
    expect(response.headers.get("content-disposition")).not.toContain(items[0].id);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    mocks.serve.mockImplementation(() => Response.json({ aliases: ["private"] }));
    const invalid = await catalogImage(new Request(baseUrl), {
      params: Promise.resolve({ id: items[0].id, variant: "preview" }),
    });
    expect(invalid.status).toBe(404);
    expect(invalid.body).toBeNull();
  });

  it("checks creator access and keeps creator names out of general suggestions", async () => {
    const creator = items.find(item => item.family === "creator")!;
    const read = (id: string) => catalogImage(new Request(baseUrl + "?fromSearch=1"), {
      params: Promise.resolve({ id, variant: "original" }),
    });
    mocks.auth.mockResolvedValue(null);
    expect((await read(creator.id)).status).toBe(403);
    expect(mocks.serve).not.toHaveBeenCalled();
    vi.stubEnv("GAME_ARTWORK_PUBLIC", "1");
    mocks.serve.mockImplementation(() => new Response(null, { headers: { "content-type": "image/png" } }));
    const record = vi.spyOn(popularArtwork, "record").mockImplementation(() => {});
    try {
      expect((await read(creator.id)).status).toBe(200);
      expect(record).not.toHaveBeenCalled();
      expect((await read(items[0].id)).status).toBe(200);
      expect(record).toHaveBeenCalledWith(items[0].name);
    } finally {
      record.mockRestore();
    }
  });

  it("serves JPEG originals with PNG previews and rejects swapped formats", async () => {
    const jpeg = items.find(item => item.format === "JPEG")!;
    const read = (variant: string, type: string) => {
      mocks.serve.mockResolvedValueOnce(new Response(null, { headers: { "content-type": type } }));
      return catalogImage(new Request(baseUrl + "?download=1"), {
        params: Promise.resolve({ id: jpeg.id, variant }),
      });
    };
    const download = await read("original", "image/jpeg");
    expect(download.headers.get("content-disposition")).toMatch(/^attachment; filename=".*\.jpg"$/);
    const preview = await read("preview", "image/png");
    expect(preview.headers.get("content-disposition")).toMatch(/\.png"$/);
    expect((await read("original", "image/png")).status).toBe(404);
    expect((await read("preview", "image/jpeg")).status).toBe(404);
  });

  it("allows a verified global admin and rechecks every request after revocation", async () => {
    expect(await AssetsPage()).toBeTruthy();
    for (const response of await requests()) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("vary")).toContain("Cookie");
    }
    expect(mocks.owner).toHaveBeenCalledWith({ where: { discordId: "discord-user" } });
    mocks.owner.mockResolvedValue({ isBotAdmin: false });
    expect((await search(new Request("https://example.test/api/game-artwork"))).status).toBe(403);
    expect(mocks.serve).toHaveBeenCalledTimes(6);
  });
});

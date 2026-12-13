import { beforeEach, describe, expect, it, vi } from "vitest";
import AssetsPage from "./page";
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
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "web-user", isBotAdmin: true } });
    mocks.account.mockResolvedValue({ providerAccountId: "discord-user" });
    mocks.owner.mockResolvedValue({ isBotAdmin: true });
    mocks.serve.mockImplementation(() => new Response(null, { headers: { "Cache-Control": "public" } }));
  });

  it.each(["guest", "no linked account", "delegated permissions", "missing bot user"])(
    "blocks the page and all data routes before reading storage for %s", async kind => {
      if (kind === "guest") mocks.auth.mockResolvedValue(null);
      if (kind === "no linked account") mocks.account.mockResolvedValue(null);
      if (kind === "missing bot user") mocks.owner.mockResolvedValue(null);
      if (kind === "delegated permissions") mocks.owner.mockResolvedValue({ isBotAdmin: false, permissions: ["MANAGE_SYSTEM"] });
      await expect(AssetsPage()).rejects.toThrow("redirect /");
      for (const response of await requests()) {
        expect(response.status).toBe(403);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.body).toBeNull();
      }
      expect(mocks.serve).not.toHaveBeenCalled();
    },
  );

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

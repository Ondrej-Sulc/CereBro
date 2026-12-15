import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(async () => ({ user: { id: "editor" } })), token: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { uploadToken: { findFirst: mocks.token } } }));

const request = (id: string) => new Request("https://example.test/preview", { method: "POST", body: JSON.stringify({ id }) });
afterEach(() => { vi.unstubAllGlobals(); });

it("fetches only the fixed YouTube endpoint and returns a title without the embed HTML", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ title: "War clips", html: "<iframe />" }));
  vi.stubGlobal("fetch", fetcher);
  expect((await POST(request("https://example.com/"))).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await (await POST(request("123456789ab"))).json()).toEqual({ title: "War clips" });
  expect(fetcher.mock.calls[0][0].origin).toBe("https://www.youtube.com");
  expect(fetcher.mock.calls[0][0].searchParams.get("url")).toBe("https://www.youtube.com/watch?v=123456789ab");
  expect(fetcher.mock.calls[0][1].redirect).toBe("error");
});

it("allows the upload to continue without a title if YouTube is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timed out")));
  expect(await (await POST(request("123456789ab"))).json()).toEqual({ title: null });
});

it("requires a valid upload token for Discord previews and keeps it out of the YouTube request", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ title: "Test" }));
  vi.stubGlobal("fetch", fetcher);
  const form = () => new Request("https://example.test/preview", {
    method: "POST", body: JSON.stringify({ id: "123456789ab", token: "form-secret" }),
  });
  mocks.token.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "active" });
  expect((await POST(form())).status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await POST(form())).status).toBe(200);
  expect(mocks.token).toHaveBeenCalledWith(expect.objectContaining({ where: { token: "form-secret", expiresAt: { gt: expect.any(Date) } } }));
  expect(JSON.stringify(fetcher.mock.calls)).not.toContain("form-secret");
});

import { NextRequest } from "next/server";
import sharp from "sharp";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ player: vi.fn(), support: vi.fn(), scan: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.player }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@cerebro/core/services/rosterScreenshotQuotaService", () => ({ getPersonalScreenshotAccess: mocks.support }));
vi.mock("@/lib/masteries/screenshot", () => ({ readMasteryScreenshot: mocks.scan }));

const preview = { tree: "Defense", ranks: { vitality: 0, willpower: 2 } };
const url = "https://example.com/api/profile/masteries/screenshots";
const image = (width = 1100, height = 500) => sharp({ create: { width, height, channels: 3, background: "black" } });

function upload(bytes: Uint8Array, playerId = "active", modify?: (form: FormData) => void) {
  const form = new FormData();
  form.set("image", new File([new Uint8Array(bytes)], "screen.png", { type: "image/png" }));
  form.set("playerId", playerId);
  modify?.(form);
  return new NextRequest(url, { method: "POST", headers: { origin: "https://example.com" }, body: form });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.player.mockResolvedValue({ id: "active", botUserId: "owner", discordId: "discord" });
  mocks.support.mockResolvedValue({ kind: "subscription" });
  mocks.scan.mockResolvedValue(preview);
});

it("requires a signed-in profile and same origin, then checks personal access before reading bytes", async () => {
  const request = upload(await image().png().toBuffer());
  mocks.player.mockResolvedValueOnce(null);
  expect((await POST(request)).status).toBe(401);
  request.headers.set("origin", "https://other.example.com");
  expect((await POST(request)).status).toBe(403);
  expect(mocks.support).not.toHaveBeenCalled();
  request.headers.set("origin", "https://example.com");
  mocks.support.mockResolvedValueOnce({ kind: "locked" });
  const locked = await POST(request);
  expect(locked.status).toBe(403);
  expect(await locked.text()).toContain("active personal subscription");
  expect(mocks.support).toHaveBeenCalledWith({}, { playerId: "active", botUserId: "owner", discordId: "discord" });
  expect(request.bodyUsed).toBe(false);
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("rejects stale profiles, invalid multipart and extra fields", async () => {
  const bytes = await image().png().toBuffer();
  expect((await POST(upload(bytes, "another"))).status).toBe(409);
  expect((await POST(upload(new Uint8Array()))).status).toBe(400);
  for (const change of [
    (form: FormData) => form.append("image", new Blob(["extra"])),
    (form: FormData) => form.append("playerId", "active"),
    (form: FormData) => form.append("name", "Save me"),
    (form: FormData) => form.delete("playerId"),
    (form: FormData) => form.set("image", "text"),
  ]) expect((await POST(upload(bytes, "active", change))).status).toBe(400);
  const malformed = new NextRequest(url, { method: "POST", body: "bad" });
  expect((await POST(malformed)).status).toBe(415);
  malformed.headers.set("content-type", "multipart/form-data; boundary=broken");
  expect((await POST(malformed)).status).toBe(400);
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("bounds both advertised and streamed bodies and enforces the smaller image limit", async () => {
  const max = 8 * 1024 * 1024;
  const request = upload(new Uint8Array(1));
  request.headers.set("content-length", String(max + 65537));
  expect((await POST(request)).status).toBe(413);
  expect(request.bodyUsed).toBe(false);
  expect((await POST(upload(new Uint8Array(max + 65537)))).status).toBe(413);
  expect((await POST(upload(new Uint8Array(max + 1)))).status).toBe(413);
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("checks actual image type, pixel bounds and orientation before scanning", async () => {
  for (const bytes of [
    Buffer.from("invalid image"), await image().gif().toBuffer(), await image(400, 200).png().toBuffer(),
    await image(400, 800).webp().toBuffer(), await image().withMetadata({ orientation: 6 }).jpeg().toBuffer(),
    await image(6001, 4000).png().toBuffer(),
  ]) expect((await POST(upload(bytes))).status).toBe(422);
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("returns only an uncached review preview during grace and for subscribers", async () => {
  mocks.support.mockResolvedValueOnce({ kind: "grace", expiresAt: "2027-03-26T23:00:00.000Z" });
  for (const bytes of [
    await image().png().toBuffer(), await image().webp().toBuffer(),
    await image(500, 1000).withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  ]) {
    const response = await POST(upload(bytes));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(preview);
    expect(mocks.scan).toHaveBeenLastCalledWith(bytes);
  }
});

it("rejects uncertain scans without leaking errors or leaving the scanner occupied", async () => {
  const bytes = await image().png().toBuffer();
  mocks.scan.mockResolvedValueOnce(null).mockResolvedValueOnce({ tree: "Defense", ranks: {} })
    .mockRejectedValueOnce(new Error("internal details"));
  for (let i = 0; i < 3; i++) {
    const response = await POST(upload(bytes));
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain("internal details");
  }
  expect((await POST(upload(bytes))).status).toBe(200);
});

it("limits concurrent image decodes in a worker and releases slots on completion", async () => {
  const bytes = await image().png().toBuffer();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  mocks.scan.mockImplementation(async () => { await pending; return preview; });
  const running = [POST(upload(bytes)), POST(upload(bytes))];
  try {
    await vi.waitFor(() => expect(mocks.scan).toHaveBeenCalledTimes(2));
    expect((await POST(upload(bytes))).status).toBe(429);
  } finally {
    release();
    await Promise.all(running);
  }
  expect((await POST(upload(bytes))).status).toBe(200);
});

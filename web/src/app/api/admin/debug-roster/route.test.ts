import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), admin: vi.fn(), read: vi.fn(), active: vi.fn(), process: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { botUser: { findUnique: mocks.admin } } }));
vi.mock("@/lib/roster-diagnostic-storage", () => ({
  readDiagnostic: mocks.read, activeDiagnosticIds: mocks.active,
}));
vi.mock("@cerebro/core/services/rosterImageService", () => ({
  rosterImageService: { processBGView: mocks.process },
}));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const id = randomUUID();
const file = (name: string) => new File(["local"], name, { type: "image/webp" });
const post = (...items: (string | File)[]) => {
  const body = new FormData();
  for (const item of items) body.append(typeof item === "string" ? "diagnosticIds" : "images", item);
  return POST(new NextRequest("https://example.test/api/admin/debug-roster", {
    method: "POST", headers: { origin: "https://example.test" }, body,
  }));
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "admin", discordId: "discord" } });
  mocks.admin.mockResolvedValue({ isBotAdmin: true });
  mocks.read.mockResolvedValue(Buffer.from("server"));
  mocks.active.mockResolvedValue(new Set([id]));
  mocks.process.mockResolvedValue({ grid: [{ championName: "Silk" }], debugImage: Buffer.from("overlay") });
});

it("requires a full admin before looking up images", async () => {
  mocks.auth.mockResolvedValueOnce(null);
  expect((await post(id)).status).toBe(401);
  mocks.admin.mockResolvedValue({ isBotAdmin: false, permissions: ["MANAGE_SYSTEM"] });
  expect((await post(id)).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
});

it("never processes a withdrawn or expired copy, including stale files from older tabs", async () => {
  mocks.read.mockResolvedValue(undefined);
  mocks.active.mockResolvedValue(new Set());
  for (const entry of [id, file(`diagnostic-${id}.webp`)]) {
    const response = await post(entry);
    expect(await response.json()).toMatchObject({ results: [{ success: false, error: expect.stringContaining("no longer available") }] });
  }
  expect(mocks.process).not.toHaveBeenCalled();
});

it("resolves repeated shared IDs once, using current server bytes and a private response", async () => {
  const response = await post(id, id, file(`diagnostic-${id}.webp`));
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect((await response.json()).results).toHaveLength(1);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith(id);
  expect(mocks.process).toHaveBeenCalledExactlyOnceWith(Buffer.from("server"), { debugMode: true });
});

it("discards results revoked during processing while keeping local files in order", async () => {
  mocks.active.mockResolvedValue(new Set());
  const { results } = await (await post(id, file("local.webp"))).json();
  expect(mocks.active.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.process.mock.invocationCallOrder[1]);
  expect(results[0]).toMatchObject({ success: false });
  expect(results[0]).not.toHaveProperty("debug");
  expect(results[0]).not.toHaveProperty("grid");
  expect(results[1]).toMatchObject({ success: true, fileName: "local.webp" });
});

it("skips duplicate file bytes and rejects malformed references", async () => {
  expect((await post("invalid")).status).toBe(400);
  await post(file("a.webp"), file("renamed.webp"));
  expect(mocks.process).toHaveBeenCalledOnce();
  expect(mocks.read).not.toHaveBeenCalled();
});

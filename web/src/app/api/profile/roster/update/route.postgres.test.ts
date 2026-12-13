import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), player: vi.fn(), scan: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.player }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const datasourceUrl = process.env.SUPPORT_TEST_DATABASE_URL ?? "postgresql://unused@127.0.0.1:1/cerebro_test_support";
  const url = new URL(datasourceUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/cerebro_test_support" || url.search) {
    throw new Error("Requires the disposable loopback cerebro_test_support database.");
  }
  return { prisma: new PrismaClient({ datasourceUrl }) };
});
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: vi.fn() }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@cerebro/core/commands/roster/ocr/process", () => ({ processBGViewScreenshot: mocks.scan, processRosterScreenshot: mocks.scan }));

it.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL)("shares just one retry across simultaneous uploads after an empty batch", async () => {
  const id = randomUUID();
  const actor = { id, discordId: `discord-${id}`, botUserId: null, allianceId: null };
  mocks.auth.mockResolvedValue({ user: { id } });
  mocks.player.mockResolvedValue(actor);
  mocks.scan.mockResolvedValue({ champions: [] });
  const image = await sharp({ create: { width: 800, height: 480, channels: 3, background: "black" } })
    .composite([{ input: { create: { width: 400, height: 240, channels: 3, background: "white" } } }]).png().toBuffer();
  const upload = (count: number) => {
    const body = new FormData();
    body.set("mode", "stats-view");
    for (let i = 0; i < count; i++) body.append("images", new File([new Uint8Array(image)], "test.png", { type: "image/png" }));
    return POST(new NextRequest("https://example.test/api/profile/roster/update", { method: "POST", body }));
  };
  try {
    await prisma.user.create({ data: { id, accounts: { create: { type: "oauth", provider: "discord", providerAccountId: actor.discordId } } } });
    await prisma.player.create({ data: { ...actor, ingameName: "Synthetic retry" } });
    const first = await upload(5);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ count: 0, quota: { remaining: 1 } });
    const attempts = await Promise.all([upload(1), upload(1), upload(1)]);
    expect(attempts.map(r => r.status).sort()).toEqual([200, 403, 403]);
    expect((await upload(1)).status).toBe(403);
    expect(mocks.scan).toHaveBeenCalledTimes(6);
    const rows = await prisma.rosterUploadEvent.findMany({ where: { actorPlayerId: id }, orderBy: { fileCount: "desc" } });
    expect(rows).toMatchObject([{ fileCount: 5, status: "failed" }, { fileCount: 1, status: "failed" }]);
  } finally {
    await prisma.rosterUploadEvent.deleteMany({ where: { actorPlayerId: id } });
    await prisma.player.deleteMany({ where: { id } });
    await prisma.user.deleteMany({ where: { id } });
    await prisma.$disconnect();
  }
});

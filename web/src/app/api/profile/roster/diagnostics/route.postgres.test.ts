import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { diagnosticOffer } from "@/lib/roster-diagnostic-offer";
import { diagnosticConsent } from "@/lib/roster-diagnostics";
import { listDiagnostics, purgeExpiredDiagnostics } from "@/lib/roster-diagnostic-storage";
import { POST } from "./route";
import { GET, DELETE } from "./[id]/route";

const actor = vi.hoisted(() => vi.fn());
// Exercise the SDK's real signing, body handling and status handling against
// a disposable loopback HTTP server. Never resolve a real storage hostname.
const storage = vi.hoisted(() => ({ endpoint: "" }));
vi.mock("@aws-sdk/client-s3", async original => {
  const sdk = await original<typeof import("@aws-sdk/client-s3")>();
  return { ...sdk, S3Client: class extends sdk.S3Client {
    constructor(options: import("@aws-sdk/client-s3").S3ClientConfig) {
      if (!storage.endpoint.startsWith("http://127.0.0.1:")) throw new Error("Missing test endpoint");
      super({ ...options, endpoint: storage.endpoint, forcePathStyle: true, maxAttempts: 1 });
    }
  } };
});
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: actor }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const datasourceUrl = process.env.SUPPORT_TEST_DATABASE_URL ?? "postgresql://unused@127.0.0.1:1/cerebro_test_support";
  const url = new URL(datasourceUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/cerebro_test_support" || url.search) {
    throw new Error("Requires disposable loopback cerebro_test_support database.");
  }
  return { prisma: new PrismaClient({ datasourceUrl }) };
});

it.skipIf(!process.env.SUPPORT_TEST_DATABASE_URL)("shares only by owner consent, isolates admins, honors withdrawal and expires the copy", async () => {
  vi.stubEnv("AUTH_SECRET", "test-only-signing-key");
  vi.stubEnv("ROSTER_DIAGNOSTICS_BUCKET", "diagnostics-test");
  vi.stubEnv("ROSTER_DIAGNOSTICS_ENDPOINT", "https://storage.example.test");
  vi.stubEnv("ROSTER_DIAGNOSTICS_REGION", "auto");
  vi.stubEnv("ROSTER_DIAGNOSTICS_ACCESS_KEY_ID", "test");
  vi.stubEnv("ROSTER_DIAGNOSTICS_SECRET_ACCESS_KEY", "test-only");
  const files = new Map<string, Buffer>();
  const requests: string[] = [];
  let fail = "";
  let beforeRead: (() => Promise<void>) | undefined;
  const bucket = createServer(async (req, res) => {
    const key = req.url!.split("?")[0];
    requests.push(req.method + " " + key);
    if (!req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=test/")) {
      res.writeHead(403).end();
    } else if (req.method === "PUT" && req.headers["content-type"] === "image/webp") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      files.set(key, Buffer.concat(chunks));
      // Simulate the object arriving but the acknowledgement failing.
      res.writeHead(fail === "PUT" ? 503 : 200).end();
    } else if (req.method === fail) {
      res.writeHead(503).end();
    } else if (req.method === "DELETE") {
      files.delete(key);
      res.writeHead(204).end();
    } else if (req.method === "GET" && files.has(key)) {
      const body = files.get(key);
      await beforeRead?.();
      res.writeHead(200, { "Content-Type": "image/webp" }).end(body);
    } else {
      res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
    }
  });
  bucket.listen(0, "127.0.0.1");
  await once(bucket, "listening");
  const address = bucket.address();
  if (!address || typeof address === "string") throw new Error("Missing test server");
  storage.endpoint = "http://127.0.0.1:" + address.port;
  const id = randomUUID();
  const owner = { id, discordId: id, isBotAdmin: false };
  const admin = { id: "admin", isBotAdmin: true };
  const image = await sharp({ create: { width: 800, height: 480, channels: 3, background: "black" } })
    .withMetadata().jpeg().toBuffer();
  const url = "https://example.test/api/profile/roster/diagnostics";
  const post = (index = 0, consent = diagnosticConsent, bytes = image, origin = "https://example.test") => POST(new NextRequest(url, {
    method: "POST", body: new Uint8Array(bytes),
    headers: { origin, "x-roster-consent": consent, "x-roster-feedback": "missed_card",
      "x-roster-offer": JSON.stringify(diagnosticOffer(id, id, index, "empty", image)) },
  }));
  const read = (key: string) => GET(new NextRequest(url + "/" + key), { params: Promise.resolve({ id: key }) });
  const remove = (key: string) => DELETE(new NextRequest(url + "/" + key, { method: "DELETE" }), { params: Promise.resolve({ id: key }) });
  try {
    await prisma.player.create({ data: { id, discordId: id, ingameName: "Synthetic diagnostics" } });
    await prisma.rosterUploadEvent.create({ data: {
      id, source: "web", mode: "stats-view", status: "failed", fileCount: 4, actorPlayerId: id, targetPlayerId: id,
    } });
    actor.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
    actor.mockResolvedValue(owner);
    expect((await post(0, diagnosticConsent, image, "https://other.example")).status).toBe(403);
    expect((await post(4)).status).toBe(410);
    expect((await post(0, "")).status).toBe(400);
    expect((await post(0, diagnosticConsent, Buffer.from("different file"))).status).toBe(403);
    actor.mockResolvedValue({ id: "other" });
    expect((await post()).status).toBe(403);
    expect(await listDiagnostics(id)).toHaveLength(0);
    actor.mockResolvedValue(owner);
    expect(requests).toEqual([]);
    fail = "PUT";
    expect((await post()).status).toBe(503);
    expect(files.size).toBe(0);
    expect(await listDiagnostics(id)).toHaveLength(0);
    fail = "";
    requests.length = 0;
    expect((await Promise.all([post(), post()])).map(r => r.status).sort()).toEqual([201, 409]);
    const [copy] = await listDiagnostics(id);
    expect([...files.keys()]).toEqual([`/diagnostics-test/roster-diagnostics/${copy.id}.webp`]);
    expect(copy.reason).toBe("missed_card");
    expect(await listDiagnostics("other")).toHaveLength(0);
    expect(copy).not.toHaveProperty("image");
    expect(copy.expiresAt.getTime() - copy.sharedAt.getTime()).toBe(7 * 86400000);
    expect((await read(copy.id)).status).toBe(403);
    actor.mockResolvedValue({ id: "other", permissions: ["MANAGE_SYSTEM"] });
    expect((await read(copy.id)).status).toBe(403);
    expect((await remove(copy.id)).status).toBe(404);
    expect(requests).toHaveLength(1);
    actor.mockResolvedValue(admin);
    fail = "GET";
    expect((await read(copy.id)).status).toBe(503);
    fail = "";
    const response = await read(copy.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const shared = sharp(Buffer.from(await response.arrayBuffer()));
    expect((await shared.metadata()).exif).toBeUndefined();
    expect((await shared.raw().toBuffer()).equals(await sharp(image).raw().toBuffer())).toBe(true);
    // The bucket can finish a GET after the player has already withdrawn consent.
    let withdrawal: number | undefined;
    beforeRead = async () => {
      actor.mockResolvedValue(owner);
      withdrawal = (await remove(copy.id)).status;
    };
    expect((await read(copy.id)).status).toBe(404);
    beforeRead = undefined;
    expect(withdrawal).toBe(204);
    expect(files.size).toBe(0);
    actor.mockResolvedValue(admin);
    expect((await read(copy.id)).status).toBe(404);
    actor.mockResolvedValue(owner);
    expect((await post()).status).toBe(409);
    expect(await listDiagnostics(id)).toHaveLength(0);
    expect((await post(1)).status).toBe(201);
    const [second] = await listDiagnostics(id);
    expect((await post(2)).status).toBe(201);
    const third = (await listDiagnostics(id)).find(row => row.imageIndex === 2)!;
    fail = "DELETE";
    expect((await remove(third.id)).status).toBe(202);
    expect(files.size).toBe(2);
    actor.mockResolvedValue(admin);
    expect((await read(third.id)).status).toBe(404);
    await expect(purgeExpiredDiagnostics()).rejects.toThrow("cleanup incomplete");
    fail = "";
    await purgeExpiredDiagnostics();
    expect(files.size).toBe(1);
    actor.mockResolvedValue(owner);
    expect((await post(2)).status).toBe(409);
    await prisma.rosterUploadEvent.update({ where: { id }, data: { createdAt: new Date(0) } });
    expect((await post()).status).toBe(410);
    await prisma.rosterDiagnostic.updateMany({ where: { ownerId: id }, data: { expiresAt: new Date(0) } });
    actor.mockResolvedValue(admin);
    expect((await read(copy.id)).status).toBe(404);
    expect((await read(second.id)).status).toBe(404);
    expect(await listDiagnostics(id)).toHaveLength(0);
    await purgeExpiredDiagnostics();
    expect(files.size).toBe(0);
    expect(await prisma.rosterDiagnostic.count({ where: { ownerId: id } })).toBe(0);
    await prisma.rosterUploadEvent.update({ where: { id }, data: { createdAt: new Date() } });
    actor.mockResolvedValue(owner);
    // A worker crashed between writing the object and publishing it.
    const pending = await prisma.rosterDiagnostic.create({
      data: { ownerId: id, uploadId: id, imageIndex: 3, reason: "empty", consentVersion: diagnosticConsent },
    });
    files.set(`/diagnostics-test/roster-diagnostics/${pending.id}.webp`, image);
    expect(await listDiagnostics(id)).toHaveLength(0);
    await purgeExpiredDiagnostics();
    expect(files.size).toBe(1);
    await prisma.rosterDiagnostic.update({
      where: { id: pending.id }, data: { sharedAt: new Date(Date.now() - 6 * 60_000) },
    });
    await purgeExpiredDiagnostics();
    expect(files.size).toBe(0);
    expect((await post(3)).status).toBe(201);
    const [orphan] = await listDiagnostics(id);
    await prisma.rosterUploadEvent.delete({ where: { id } });
    actor.mockResolvedValue(admin);
    expect((await read(orphan.id)).status).toBe(404);
    await purgeExpiredDiagnostics();
    expect(files.size).toBe(0);
  } finally {
    bucket.close();
    bucket.closeAllConnections();
    vi.unstubAllEnvs();
    await prisma.rosterUploadEvent.deleteMany({ where: { id } });
    await prisma.player.deleteMany({ where: { id } });
    await prisma.$disconnect();
  }
}, 20000);

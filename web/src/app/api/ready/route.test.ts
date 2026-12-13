import { createServer, type RequestListener, type Server } from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn() } }));

let server: Server | undefined;
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("WEBSITE_WARMUP", "1");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server!.close(() => resolve()));
    server = undefined;
  }
});

async function listen(handler: RequestListener) {
  server = createServer(handler);
  await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  vi.stubEnv("PORT", String(address.port));
}

it("keeps local development and disabled deployments independent of the database", async () => {
  vi.stubEnv("WEBSITE_WARMUP", "0");
  vi.stubEnv("PORT", "");
  const { GET } = await import("./route");
  const result = await GET();
  expect(result.status).toBe(200);
  expect(await result.text()).toBe("ready");
  expect(result.headers.get("cache-control")).toBe("no-store");
});

it("runs one sequential loopback pass and waits for the full body before admitting traffic", async () => {
  const paths: string[] = [];
  let release: (() => void) | undefined;
  await listen((req, res) => {
    expect(req.method).toBe("GET");
    expect(req.headers.cookie).toBeUndefined();
    expect(req.headers.authorization).toBeUndefined();
    paths.push(req.url!);
    res.write("part");
    if (paths.length === 1) release = () => res.end("end");
    else res.end();
  });
  const { GET } = await import("./route");
  const checks = await Promise.all(Array.from({ length: 10 }, () => GET()));
  expect(checks.every(r => r.status === 503 && r.headers.get("cache-control") === "no-store")).toBe(true);
  await vi.waitFor(() => expect(release).toBeDefined());
  expect(paths).toEqual(["/api/champions"]);
  expect((await GET()).status).toBe(503);
  release!();
  await vi.waitFor(async () => expect((await GET()).status).toBe(200));
  expect(await (await GET()).text()).toBe("ready");
  expect(paths).toEqual(["/api/champions", "/champions", "/crystals", "/crystals/compare", "/relics", "/"]);
});

it.each([302, 500])("keeps a failed deployment out of rotation on %i and retries after a pause", async status => {
  let calls = 0;
  await listen((req, res) => {
    calls++;
    if (calls === 1) res.writeHead(status, { Location: "/should-not-follow" });
    res.end("body");
  });
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  const { GET } = await import("./route");
  const logger = (await import("@/lib/logger")).default;
  expect((await GET()).status).toBe(503);
  await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled());
  expect((await GET()).status).toBe(503);
  expect(calls).toBe(1);
  now.mockReturnValue(106_000);
  await vi.waitFor(async () => expect((await GET()).status).toBe(200));
  expect(calls).toBe(7);
});

it("aborts stalled reads and resumes at the failed page without repeating the catalog query", async () => {
  const paths: string[] = [];
  const stall = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms =>
    ms === 15_000 && paths.length === 1 ? stall.signal : new AbortController().signal,
  );
  await listen((req, res) => {
    paths.push(req.url!);
    if (paths.length === 2) res.write("unfinished");
    else res.end("complete");
  });
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  const { GET } = await import("./route");
  const logger = (await import("@/lib/logger")).default;
  expect(GET().status).toBe(503);
  await vi.waitFor(() => expect(paths).toEqual(["/api/champions", "/champions"]));
  expect(timeout).toHaveBeenCalledWith(60_000);
  stall.abort();
  await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledOnce());
  expect(GET().status).toBe(503);
  now.mockReturnValue(106_000);
  await vi.waitFor(() => expect(GET().status).toBe(200));
  expect(paths.slice(0, 3)).toEqual(["/api/champions", "/champions", "/champions"]);
  expect(paths).toHaveLength(7);
});

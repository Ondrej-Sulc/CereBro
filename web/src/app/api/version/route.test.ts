import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { NextAuthConfig } from "next-auth";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import { getRequestContext } from "@/lib/request-context";
import { withRouteContext } from "@/lib/with-request-context";
import { middleware } from "@/middleware";
import { GET } from "./route";

const { auth, prisma, logger } = vi.hoisted(() => ({
  auth: vi.fn(),
  prisma: {
    session: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    account: { findFirst: vi.fn() },
    botUser: { findUnique: vi.fn() },
  },
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/logger", () => ({ default: logger }));
vi.mock("@/lib/discord-alert", () => ({ sendErrorToDiscord: vi.fn() }));

// As in auth.test.ts, replace the Next.js bridge but exercise the installed
// Auth.js core, Prisma adapter, session callback and account cache.
vi.mock("next-auth", async () => {
  const authRequire = createRequire(createRequire(import.meta.url).resolve("next-auth"));
  const { Auth } = await import(pathToFileURL(authRequire.resolve("@auth/core")).href);
  return {
    default: (config: NextAuthConfig) => ({
      auth: auth.mockImplementation(async () => {
        const request = new Request("https://cerebro.example/api/auth/session", { headers });
        const response = await Auth(request, { ...config, basePath: "/api/auth", secret: "test-secret" });
        return response.json();
      }),
    }),
  };
});

const headers = { cookie: "__Secure-authjs.session-token=example" };
const capture = vi.fn();
const day = 86_400_000;

function versionRequest() {
  return new NextRequest("https://cerebro.example/api/version", { headers });
}

function session(expires: Date) {
  return { sessionToken: "example", userId: "user", user: { id: "user" }, expires };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("__POSTHOG_SERVER__", { capture });
  vi.stubEnv("OBSERVABILITY_SUCCESS_SAMPLE_RATE", "1");
  clearCache("user_discord_id_user");
  prisma.session.findUnique.mockResolvedValue(session(new Date(Date.now() + 30 * day)));
  prisma.account.findFirst.mockResolvedValue({ providerAccountId: "discord" });
  prisma.botUser.findUnique.mockResolvedValue({ isBotAdmin: false, permissions: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("traces an hour of visible polls without looking up the signed-in user", async () => {
  const ids = new Set<string | null>();
  for (let i = 0; i < 30; i++) {
    vi.setSystemTime(Date.now() + 120_000);
    const version = i < 29 ? "current" : "next";
    vi.stubEnv("APP_VERSION", version);
    const request = versionRequest();
    expect(middleware(request).headers.get("x-app-version")).toBe(version);
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ version });
    expect(response.headers.has("set-cookie")).toBe(false);
    const id = response.headers.get("x-correlation-id");
    expect(id).toBeTruthy();
    ids.add(id);
    expect(capture.mock.lastCall?.[0]).toMatchObject({
      event: "web_server_operation_completed",
      properties: {
        correlation_id: id, operation_kind: "api_route", operation_name: "/api/version",
        method: "GET", status: 200, outcome: "success", duration_ms: expect.any(Number),
      },
    });
  }
  expect(ids.size).toBe(30);
  expect(capture).toHaveBeenCalledTimes(30);
  expect(logger.debug).toHaveBeenCalledTimes(30);
  expect({
    auth: auth.mock.calls.length,
    sessions: prisma.session.findUnique.mock.calls.length,
    accounts: prisma.account.findFirst.mock.calls.length,
    permissions: prisma.botUser.findUnique.mock.calls.length,
  }).toEqual({ auth: 0, sessions: 0, accounts: 0, permissions: 0 });
  expect(capture.mock.calls.every(([event]) => event.distinctId === "anonymous")).toBe(true);
});

it("leaves renewal and expired-session cleanup to normal authenticated requests", async () => {
  const normal = withRouteContext(async () => Response.json(getRequestContext()));
  const request = new NextRequest("https://cerebro.example/api/example", { headers });
  prisma.session.findUnique.mockResolvedValue(session(new Date(Date.now() + 28 * day)));
  const poll = await GET(versionRequest());
  expect(poll.headers.has("set-cookie")).toBe(false);
  expect(prisma.session.update).not.toHaveBeenCalled();
  const active = await normal(request);
  expect(await active.json()).toMatchObject({ userId: "user", discordId: "discord" });
  expect(prisma.session.update).toHaveBeenCalledOnce();
  expect(prisma.botUser.findUnique).toHaveBeenCalledOnce();
  expect(capture.mock.lastCall?.[0].distinctId).toBe("user");

  prisma.session.findUnique.mockResolvedValue(session(new Date(Date.now() - 1)));
  expect((await GET(versionRequest())).status).toBe(200);
  expect(prisma.session.delete).not.toHaveBeenCalled();
  const expired = await normal(request);
  expect(await expired.json()).not.toHaveProperty("userId");
  expect(prisma.session.delete).toHaveBeenCalledOnce();
});

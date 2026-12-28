import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCache } from "@/lib/cache";
import { cleanupSmallGuilds, getDiscordGuilds } from "./discord";

const mocks = vi.hoisted(() => ({
    admin: vi.fn(),
    alliances: vi.fn(),
    globalAlliance: vi.fn(),
    createJob: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ requireBotAdmin: mocks.admin }));
vi.mock("@/lib/prisma", () => ({ prisma: {
    alliance: { findMany: mocks.alliances, findFirst: mocks.globalAlliance },
    botJob: { create: mocks.createJob },
} }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, fn: unknown) => fn }));
vi.mock("@cerebro/core/config", () => ({ config: { BOT_TOKEN: "test-token" } }));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const api = "https://discord.com/api/v10";
const fetchMock = vi.fn<typeof fetch>();

describe("getDiscordGuilds", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal("fetch", fetchMock);
        mocks.alliances.mockResolvedValue([]);
    });

    afterEach(() => {
        clearCache("discord-guilds-detailed");
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("loads 200 counted guilds in one slow request and checks admin access even on cache hits", async () => {
        vi.useFakeTimers();
        const guilds = Array.from({ length: 200 }, (_, i) => ({
            id: String(i), approximate_member_count: 199 - i, icon: "logo", features: ["NEWS"],
        }));
        fetchMock.mockImplementationOnce(async () => {
            await new Promise(resolve => setTimeout(resolve, 9000));
            return Response.json(guilds);
        });
        const pending = getDiscordGuilds();
        await vi.runAllTimersAsync();
        const result = await pending;
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${api}/users/@me/guilds?with_counts=true`,
            expect.objectContaining({ headers: { Authorization: "Bot test-token" } }));
        expect(result).toEqual(guilds.reverse().map(g => ({ ...g, alliances: [] })));
        expect(await getDiscordGuilds()).toBe(result);
        mocks.admin.mockRejectedValueOnce(new Error("forbidden"));
        await expect(getDiscordGuilds()).rejects.toThrow("forbidden");
        expect(mocks.admin).toHaveBeenCalledWith("MANAGE_SYSTEM");
        expect(mocks.alliances).toHaveBeenCalledOnce();
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("fills only missing or invalid counts, preserving tied order and alliance membership", async () => {
        fetchMock.mockResolvedValueOnce(Response.json([
            { id: "a", approximate_member_count: 2 },
            { id: "b", icon: null, features: [] },
            { id: "c", approximate_member_count: 2 },
            { id: "d", approximate_member_count: "1" },
            { id: "e", approximate_member_count: -1 },
            { id: "f", approximate_member_count: 0.5 },
        ])).mockResolvedValueOnce(Response.json({ approximate_member_count: 2, icon: "new", features: ["NEWS"] }))
            .mockImplementation(async () => Response.json({ approximate_member_count: 3 }));
        mocks.alliances.mockResolvedValue([{ guildId: "c", id: "ally", name: "Team", _count: { members: 8 } }]);
        const result = await getDiscordGuilds();
        expect(fetchMock.mock.calls.slice(1).map(([url]) => url)).toEqual(
            ["b", "d", "e", "f"].map(id => `${api}/guilds/${id}?with_counts=true`));
        expect(result.map(g => g.id)).toEqual(["a", "b", "c", "d", "e", "f"]);
        expect(result[1]).toMatchObject({ icon: "new", features: ["NEWS"], approximate_member_count: 2 });
        expect(result[2].alliances).toEqual([{ id: "ally", name: "Team", playerCount: 8 }]);
    });

    it("never queues cleanup for unknown counts or GLOBAL, even after a dropped connection", async () => {
        fetchMock.mockResolvedValueOnce(Response.json([
            { id: "global", approximate_member_count: 1 },
            { id: "empty", approximate_member_count: 0 },
            { id: "dropped", approximate_member_count: null },
            { id: "bad" },
            { id: "missing" },
        ])).mockRejectedValueOnce(new TypeError("connection reset"))
            .mockResolvedValueOnce(Response.json({ approximate_member_count: 0.5 }))
            .mockResolvedValueOnce(Response.json({}));
        mocks.alliances.mockResolvedValue([{ guildId: "global", id: "GLOBAL", name: "Home", _count: { members: 0 } }]);
        const result = await getDiscordGuilds();
        expect(result.map(g => g.approximate_member_count)).toEqual([0, undefined, undefined, undefined, 1]);
        expect(await cleanupSmallGuilds()).toEqual({ success: true, count: 1 });
        expect(mocks.createJob).toHaveBeenCalledExactlyOnceWith({
            data: { type: "LEAVE_GUILD", payload: { guildId: "empty" }, status: "PENDING" },
        });
    });

    it("propagates a dropped list request without caching a partial result", async () => {
        fetchMock.mockRejectedValueOnce(new TypeError("connection reset"))
            .mockResolvedValueOnce(Response.json([{ id: "a", approximate_member_count: 7 }]));
        await expect(getDiscordGuilds()).rejects.toThrow("connection reset");
        expect(mocks.alliances).not.toHaveBeenCalled();
        expect(await getDiscordGuilds()).toMatchObject([{ id: "a", approximate_member_count: 7 }]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("bounds concurrent detail requests when an entire page lacks counts", async () => {
        vi.useFakeTimers();
        let active = 0;
        let peak = 0;
        fetchMock.mockResolvedValueOnce(Response.json(Array.from({ length: 200 }, (_, id) => ({ id: String(id) }))))
            .mockImplementation(async () => {
                peak = Math.max(peak, ++active);
                await new Promise(resolve => setTimeout(resolve, 250));
                active--;
                return Response.json({ approximate_member_count: 42 });
            });
        const pending = getDiscordGuilds();
        await vi.runAllTimersAsync();
        expect((await pending).filter(g => g.approximate_member_count === 42)).toHaveLength(200);
        expect(fetchMock).toHaveBeenCalledTimes(201);
        expect(peak).toBe(10);
    });

    it("retries rate limits and timeouts and leaves exhausted detail counts unknown", async () => {
        vi.useFakeTimers();
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "2" } }))
            .mockResolvedValueOnce(Response.json([{ id: "a" }]))
            .mockImplementation((_url, options) => new Promise((_resolve, reject) => {
                const signal = options!.signal!;
                signal.addEventListener("abort", () => reject(signal.reason));
            }));
        const pending = getDiscordGuilds();
        await vi.advanceTimersByTimeAsync(1999);
        expect(fetchMock).toHaveBeenCalledOnce();
        await vi.runAllTimersAsync();
        expect((await pending)[0].approximate_member_count).toBeUndefined();
        expect(fetchMock).toHaveBeenCalledTimes(5);
    });
});

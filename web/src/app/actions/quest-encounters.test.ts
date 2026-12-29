import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    questRouteSection: { findMany: vi.fn() },
    questEncounter: { findMany: vi.fn(), create: vi.fn() },
    champion: { findFirst: vi.fn() },
    nodeModifier: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    questEncounterNode: { upsert: vi.fn() },
}));
const requireBotAdmin = vi.hoisted(() => vi.fn());
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => ({ requireBotAdmin }));
vi.mock("@/lib/admin-audit", () => ({}));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_: string, fn: unknown) => fn }));
vi.mock("next/cache", () => cache);

import { bulkImportNodeModifiersFromJson, reorderQuestEncounters, reorderQuestEncountersByRoute, sortQuestEncountersByRoute } from "./quest-encounters";

describe("quest encounter ordering", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        db.$transaction.mockImplementation(callback => callback(db));
        db.$executeRaw.mockResolvedValue(2);
        db.$queryRaw.mockResolvedValue([{ id: "quest" }]);
    });

    it("checks admin permission before a direct route sort", async () => {
        requireBotAdmin.mockRejectedValueOnce(new Error("Forbidden"));
        await expect(sortQuestEncountersByRoute("quest")).rejects.toThrow("Forbidden");
        expect(requireBotAdmin).toHaveBeenCalledWith("MANAGE_QUESTS");
        expect(db.$transaction).not.toHaveBeenCalled();
    });

    it("locks the parent plan and gives both order paths 20 seconds", async () => {
        const ids = ["b", "a"];
        db.questEncounter.findMany.mockResolvedValueOnce(ids.map(id => ({ id, questPlanId: "quest" })))
            .mockResolvedValue([]);
        db.questRouteSection.findMany.mockResolvedValue([{
            id: "section", paths: [{ id: "path", encounters: ids.map(id => ({ id })) }],
        }]);

        await reorderQuestEncounters("quest", ids);
        await reorderQuestEncountersByRoute("quest");

        expect(db.$queryRaw).toHaveBeenCalledTimes(2);
        for (const [sql, id] of db.$queryRaw.mock.calls) {
            expect(sql.join("?")).toContain("FOR UPDATE");
            expect(id).toBe("quest");
        }
        const options = { isolationLevel: "ReadCommitted", timeout: 20_000 };
        expect(db.$transaction.mock.calls.map(call => call[1])).toEqual([options, options]);
    });

    it("reserves distinct free positions for a partial reorder and binds both updates to the plan", async () => {
        db.questEncounter.findMany
            .mockResolvedValueOnce(["a", "b"].map(id => ({ id, questPlanId: "quest" })))
            .mockResolvedValueOnce([3, 5, 1002, 2147483647].map(sequence => ({ sequence })));

        const ids = ["b", "a"];
        await expect(reorderQuestEncounters("quest", ids)).resolves.toEqual({ success: true });
        expect(db.$executeRaw.mock.calls.map(call => call.slice(1))).toEqual([
            [ids, [4, 6], "quest"],
            [ids, "quest"],
        ]);
        expect(cache.revalidateTag).toHaveBeenCalledWith("quest-plan-detail", "default");
    });

    it.each([1, 2])("rejects a short write in phase %i before cache invalidation", async phase => {
        db.questRouteSection.findMany.mockResolvedValue([{
            id: "section", paths: [{ id: "path", encounters: [{ id: "a", sequence: 2 }] }],
        }]);
        db.questEncounter.findMany.mockResolvedValueOnce([{ id: "b", sequence: 1 }]).mockResolvedValueOnce([]);
        if (phase === 2) db.$executeRaw.mockResolvedValueOnce(2);
        db.$executeRaw.mockResolvedValueOnce(1);

        await expect(reorderQuestEncountersByRoute("quest")).rejects.toThrow("not found");
        expect(db.$executeRaw).toHaveBeenCalledTimes(phase);
        expect(db.$executeRaw.mock.calls[0][1]).toEqual(["a", "b"]);
        expect(cache.revalidatePath).not.toHaveBeenCalled();
        expect(cache.revalidateTag).not.toHaveBeenCalled();
    });

    it("rejects malformed, duplicate, missing and foreign IDs before writing", async () => {
        db.questEncounter.findMany.mockResolvedValue([{ id: "a", questPlanId: "other" }]);
        await expect(reorderQuestEncounters("quest", [null as unknown as string])).rejects.toThrow("not found");
        await expect(reorderQuestEncounters("quest", ["a", "a"])).rejects.toThrow("not found");
        await expect(reorderQuestEncounters("quest", ["a", "missing"])).rejects.toThrow("not found");
        await expect(reorderQuestEncounters("quest", ["a"])).rejects.toThrow("do not belong");
        expect(db.$executeRaw).not.toHaveBeenCalled();
        expect(cache.revalidatePath).not.toHaveBeenCalled();
    });
});

const entry = (titles: string[], champion = "Alpha") => ({
    champion, nodes: titles.map(title => ({ title, description: " effect " })),
});
const run = (...entries: unknown[]) => bulkImportNodeModifiersFromJson("quest", JSON.stringify(entries));
const links = () => db.questEncounterNode.upsert.mock.calls.map(([args]) => args.create);

describe("bulk quest node import", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        db.$transaction.mockImplementation(edit => edit(db));
        db.$queryRaw.mockResolvedValue([{ id: "quest" }]);
        db.questEncounter.findMany.mockResolvedValue([
            { id: "first", sequence: 1, defender: { name: "Alpha" } },
            { id: "second", sequence: 3, defender: { name: "Alpha" } },
        ]);
        db.nodeModifier.findMany.mockResolvedValue([
            { id: "b", name: "Beta" }, { id: "a", name: "A" },
        ]);
    });

    it("checks permissions before parsing or accessing quest data", async () => {
        requireBotAdmin.mockRejectedValue(new Error("denied"));
        await expect(bulkImportNodeModifiersFromJson("quest", "bad")).rejects.toThrow("denied");
        expect(requireBotAdmin).toHaveBeenCalledWith("MANAGE_QUESTS");
        expect(db.questEncounter.findMany).not.toHaveBeenCalled();
    });

    it("batches known names but upserts each occurrence in order without changing highlights", async () => {
        const result = await run(entry([" A ", "Health", "BETA", "A", "warning", "champion boost"], " alpha "));
        expect(db.nodeModifier.findMany).toHaveBeenCalledExactlyOnceWith({
            where: { name: { in: ["A", "BETA"], mode: "insensitive" } },
            select: { id: true, name: true },
        });
        expect(db.nodeModifier.findFirst).not.toHaveBeenCalled();
        expect(links().map(link => link.nodeModifierId)).toEqual(["a", "b", "a"]);
        for (const [args] of db.questEncounterNode.upsert.mock.calls) {
            expect(args).toEqual({
                where: { questEncounterId_nodeModifierId: args.create },
                create: { questEncounterId: "first", nodeModifierId: expect.any(String) },
                update: {},
            });
        }
        expect(result.results).toEqual([{
            champion: " alpha ", encounterId: "first", encounterCreated: false,
            nodesLinked: 3, nodesCreated: 0, nodesSkipped: 3,
        }]);
        expect(cache.revalidatePath).toHaveBeenCalledWith("/admin/quests/quest");
        expect(cache.revalidatePath).toHaveBeenCalledWith("/planning/quests/quest");
        expect(cache.revalidateTag).toHaveBeenCalledWith("quest-plan-detail", "default");
    });

    it("resolves ambiguous names and misses individually, including repeats after creation", async () => {
        db.nodeModifier.findMany.mockResolvedValue([
            { id: "one", name: "A" }, { id: "two", name: "a" }, { id: "three", name: "A" },
            { id: "b", name: "Beta" },
        ]);
        db.nodeModifier.findFirst.mockResolvedValueOnce({ id: "two" })
            .mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "new" });
        db.nodeModifier.create.mockResolvedValue({ id: "new" });
        const result = await run(entry(["A", " New ", "Beta", "new"]));
        expect(db.nodeModifier.findFirst.mock.calls.map(([args]) => args.where.name)).toEqual(
            ["A", "New", "new"].map(equals => ({ equals, mode: "insensitive" }))
        );
        expect(db.nodeModifier.create).toHaveBeenCalledExactlyOnceWith({
            data: { name: "New", description: "effect" }, select: { id: true },
        });
        expect(links().map(link => link.nodeModifierId)).toEqual(["two", "new", "b", "new"]);
        expect(result.results[0]).toMatchObject({ nodesLinked: 3, nodesCreated: 1 });
    });

    it("refreshes the lookup between entries and preserves result order", async () => {
        db.nodeModifier.findMany.mockResolvedValueOnce([{ id: "old", name: "A" }, { id: "b", name: "Beta" }]);
        const result = await run(entry(["A", "Beta"]), entry(["Beta", "A"], "ALPHA"));
        expect(links().map(link => link.nodeModifierId)).toEqual(["old", "b", "b", "a"]);
        expect(result.results.map(row => row.champion)).toEqual(["Alpha", "ALPHA"]);
    });

    it("keeps the original path for new encounters, patterns and ignored-only entries", async () => {
        db.champion.findFirst.mockResolvedValue(null);
        db.questEncounter.create.mockResolvedValue({ id: "created", defender: null });
        db.nodeModifier.findFirst.mockResolvedValue({ id: "match" });
        await run(entry(["A", "Beta"], "Unknown"), entry(["A", "B%"]), entry(["Health", "Warning"]));
        expect(db.$transaction).toHaveBeenCalledTimes(1);
        expect(db.$queryRaw).toHaveBeenCalledWith(expect.anything(), "quest");
        expect(db.questEncounter.create).toHaveBeenCalledWith(expect.objectContaining({
            data: { questPlanId: "quest", sequence: 4, defenderId: null, recommendedTags: [] },
        }));
        expect(db.nodeModifier.findMany).not.toHaveBeenCalled();
        expect(links().map(link => link.questEncounterId)).toEqual(["created", "created", "first", "first"]);
    });

    it("does not move a malformed node error ahead of earlier writes", async () => {
        db.nodeModifier.findFirst.mockResolvedValue({ id: "a" });
        await expect(run({ champion: "Alpha", nodes: [{ title: "A" }, null] })).rejects.toThrow();
        expect(links()).toEqual([{ questEncounterId: "first", nodeModifierId: "a" }]);
        expect(cache.revalidateTag).not.toHaveBeenCalled();
    });

    it("waits for the next lookup and leaves the previous entry intact if it fails", async () => {
        const failure = new Error("lookup timed out");
        db.nodeModifier.findMany.mockResolvedValueOnce([{ id: "a", name: "A" }, { id: "b", name: "Beta" }])
            .mockImplementationOnce(async () => {
                expect(links().map(link => link.nodeModifierId)).toEqual(["a", "b"]);
                throw failure;
            });
        await expect(run(entry(["A", "Beta"]), entry(["Beta", "A"]))).rejects.toBe(failure);
        expect(db.questEncounterNode.upsert).toHaveBeenCalledTimes(2);
        expect(cache.revalidatePath).not.toHaveBeenCalled();
    });

    it("stops at a dropped write without starting later links or revalidating", async () => {
        db.questEncounterNode.upsert.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("dropped"));
        await expect(run(entry(["A", "Beta", "A"]), entry(["Beta", "A"]))).rejects.toThrow("dropped");
        expect(links().map(link => link.nodeModifierId)).toEqual(["a", "b"]);
        expect(db.nodeModifier.findMany).toHaveBeenCalledTimes(1);
        expect(cache.revalidatePath).not.toHaveBeenCalled();
        expect(cache.revalidateTag).not.toHaveBeenCalled();
    });
});

// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as guideLinks from "@/lib/explorer-planning/guide-href";
import QuestsPage from "./page";

const mocks = vi.hoisted(() => ({
    auth: vi.fn(), player: vi.fn(), quests: vi.fn(), categories: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.player }));
vi.mock("@/app/actions/quest-catalog", () => ({ getQuestPlans: mocks.quests, getQuestCategories: mocks.categories }));
vi.mock("@/lib/explorer-quest-runs/server", () => ({
    listMyExplorerRuns: async () => [], listMyArchivedExplorerRuns: async () => [],
}));
vi.mock("@/lib/prisma", () => ({ prisma: { playerQuestPlan: { findMany: async () => [] } } }));
vi.mock("@/lib/explorer-planning/guide-advice-bindings", () => ({
    reviewedGuideAdvice: [
        { questPlanId: "classic-a", sourceKey: "quest:realm3", scopes: { base: {} }, slug: "hero", pathIndex: 13 },
        { questPlanId: "classic-b", sourceKey: "quest:realm3", scopes: { base: {} }, slug: "villain", pathIndex: 13 },
        { questPlanId: "classic-c", sourceKey: "quest:standalone", scopes: { base: {} } },
    ],
}));

const guides = { searchParams: Promise.resolve({ guides: "1" }) };
let root: Root | undefined;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(guideLinks, "guideHref");
    mocks.auth.mockResolvedValue({ user: { id: "account" } });
    mocks.player.mockResolvedValue({ id: "profile", ingameName: "Summoner" });
    mocks.categories.mockResolvedValue([{ id: "folder", name: "Challenges", order: 0, parentId: null }]);
    const quest = {
        status: "VISIBLE", categoryId: "folder", teamLimit: 5, requiredTags: [], requiredClasses: [],
        encounters: [{ id: "first" }, { id: "second" }],
    };
    mocks.quests.mockResolvedValue([
        { ...quest, id: "classic-a", title: "Abyss Hero", personalProgress: 1 },
        { ...quest, id: "classic-b", title: "Abyss Villain", personalProgress: 2 },
        { ...quest, id: "classic-c", title: "Standalone" },
        { ...quest, id: "unmapped", title: "Classic only", personalProgress: 1 },
    ]);
});

afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

describe("Classic guides in My Plans", () => {
    it("resolves visible cards on the server and keeps each fresh map draft separate from classic progress", async () => {
        const page = await QuestsPage(guides);
        expect(mocks.quests).toHaveBeenCalledWith(undefined, "VISIBLE", "profile");
        expect(vi.mocked(guideLinks.guideHref).mock.calls).toEqual([
            ["classic-a"], ["classic-b"], ["classic-c"], ["unmapped"],
        ]);
        const host = document.createElement("div");
        document.body.append(host);
        host.innerHTML = renderToString(page);
        const folder = host.querySelector<HTMLButtonElement>("#classic-guides button")!;
        expect(host.textContent).not.toContain("Plan on map");
        await act(async () => { root = hydrateRoot(host, page); });
        await act(async () => folder.click());

        const catalog = host.querySelector("#classic-guides")!;
        expect(catalog.querySelector("a a")).toBeNull();
        expect(catalog.querySelectorAll('a[href^="/quests/"]')).toHaveLength(3);
        expect(catalog.querySelectorAll('a[href^="/planning/quests/"]')).toHaveLength(4);
        for (const [id, title, progress, href] of [
            ["classic-a", "Abyss Hero", "1 / 2 picked", "/quests/realm3?plan=1&path=13&guide=hero"],
            ["classic-b", "Abyss Villain", "Completed", "/quests/realm3?plan=1&path=13&guide=villain"],
            ["classic-c", "Standalone", null, "/quests/standalone?plan=1"],
        ] as const) {
            const classic = catalog.querySelector(`a[href="/planning/quests/${id}"]`)!;
            expect(classic.getAttribute("aria-label")).toContain(`Open classic plan for ${title}`);
            if (progress) expect(classic.textContent).toContain(progress);
            else expect(classic.textContent).not.toMatch(/picked|Completed/);
            const map = classic.nextElementSibling!;
            expect(map.getAttribute("href")).toBe(href);
            expect(map.getAttribute("aria-label")).toBe(`Plan on map for ${title} (new draft)`);
            expect(map.textContent).toContain("Plan on map");
            expect(map.textContent).toContain("New draft");
            expect(map.textContent).not.toMatch(/picked|Completed/);
        }
        const fallback = catalog.querySelector('a[href="/planning/quests/unmapped"]')!;
        expect(fallback.textContent).toContain("Open Plan");
        expect(fallback.textContent).toContain("1 / 2 picked");
        expect(fallback.nextElementSibling).toBeNull();
        expect(guideLinks.guideHref).toHaveBeenCalledTimes(4);
    });

    it.each([false, true])("opens uncategorized map drafts with named folders present: %s", async mixed => {
        if (!mixed) mocks.categories.mockResolvedValue([]);
        const quest = { status: "VISIBLE", teamLimit: 5, requiredTags: [], requiredClasses: [], encounters: [{ id: "fight" }] };
        mocks.quests.mockResolvedValue([
            { ...quest, id: "classic-b", title: "Abyss Villain", categoryId: null },
            ...(mixed ? [{ ...quest, id: "classic-a", title: "Abyss Hero", categoryId: "folder" }] : []),
        ]);
        const page = await QuestsPage(guides);
        const host = document.createElement("div");
        document.body.append(host);
        host.innerHTML = renderToString(page);
        const catalog = host.querySelector("#classic-guides")!;
        const folders = () => [...catalog.querySelectorAll<HTMLButtonElement>("button")];
        const uncategorized = folders().find(button => button.textContent?.includes("Uncategorized"))!;
        expect(uncategorized.textContent).toContain("1 Quest");
        expect(folders()).toHaveLength(mixed ? 2 : 1);
        await act(async () => { root = hydrateRoot(host, page); });
        await act(async () => uncategorized.click());
        expect(folders().map(button => button.textContent)).toEqual(["All Quests"]);
        expect(catalog.querySelectorAll('a[href^="/quests/"]')).toHaveLength(1);
        const map = catalog.querySelector('a[aria-label="Plan on map for Abyss Villain (new draft)"]')!;
        expect(map.getAttribute("href")).toBe("/quests/realm3?plan=1&path=13&guide=villain");
        expect(catalog.querySelector('a[href="/planning/quests/classic-b"]')).toBeTruthy();
        expect(catalog.textContent).not.toContain("Abyss Hero");
        await act(async () => folders()[0].click());
        expect(folders()).toHaveLength(mixed ? 2 : 1);
        expect(catalog.textContent).not.toContain("Plan on map");
    });

    it("keeps the empty catalog message when no guides are published", async () => {
        mocks.categories.mockResolvedValue([]);
        mocks.quests.mockResolvedValue([]);
        const html = renderToString(await QuestsPage(guides));
        expect(html).toContain("No classic guides are published.");
        expect(html).not.toContain("Uncategorized");
    });

    it("does not load or resolve guides for guests, missing profiles, or the collapsed catalog", async () => {
        mocks.auth.mockResolvedValueOnce(null);
        expect(renderToString(await QuestsPage(guides))).not.toContain("classic-guides");
        mocks.player.mockResolvedValueOnce(null);
        expect(renderToString(await QuestsPage(guides))).not.toContain("classic-guides");
        expect(renderToString(await QuestsPage({}))).toContain("Browse classic quest guides");
        expect(mocks.quests).not.toHaveBeenCalled();
        expect(mocks.categories).not.toHaveBeenCalled();
        expect(guideLinks.guideHref).not.toHaveBeenCalled();
    });
});

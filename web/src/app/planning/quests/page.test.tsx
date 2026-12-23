// @vitest-environment jsdom
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import QuestsPage from "./page";
import SavedPlanPage from "./saved/[id]/page";
import { RUN_TITLE_MAX, type RunPreview } from "@/lib/explorer-quest-runs/types";

const mocks = vi.hoisted(() => ({
    archived: vi.fn(), previews: vi.fn(), revoke: vi.fn(), revalidate: vi.fn(),
    auth: vi.fn(), player: vi.fn(), runs: vi.fn(), snapshot: vi.fn(), earlier: vi.fn(), objectives: vi.fn(),
    quests: vi.fn(), categories: vi.fn(), towers: vi.fn(), findQuest: vi.fn(), loadQuestMap: vi.fn(), artwork: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: mocks.player }));
vi.mock("@/lib/explorer-quest-runs/server", () => ({
    getMyRunPreviews: mocks.previews,
    listMyExplorerRuns: mocks.runs, listMyArchivedExplorerRuns: mocks.archived, getMyExplorerRunSnapshot: mocks.snapshot,
}));
vi.mock("@/app/actions/explorer-quest-runs", () => ({ revokeExplorerRunShare: mocks.revoke }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/prisma", () => ({ prisma: {
    playerQuestPlan: { findMany: mocks.earlier }, questObjective: { findMany: mocks.objectives },
} }));
vi.mock("@/app/actions/quest-catalog", () => ({ getQuestPlans: mocks.quests, getQuestCategories: mocks.categories }));
vi.mock("@/components/planning/quest-list-client", () => ({ default: () => <div>Classic catalog</div> }));
vi.mock("@cerebro/core/data/game-quests", () => ({ findQuest: mocks.findQuest, loadQuestMap: mocks.loadQuestMap }));
vi.mock("@cerebro/core/data/game-quests/menu-art", () => ({ getQuestMenuArtwork: mocks.artwork }));
vi.mock("@/lib/game-towers", () => ({ getTowerCatalog: mocks.towers }));

const older = {
    playerId: "active-profile", questPlanId: "old", scopeKey: "base", id: "original",
    questPlan: { title: "Earlier quest" }, questObjective: null, questObjectiveId: null,
};
const summary = {
    id: "first", title: "Left path", scopeKey: "base", ref: { kind: "quest", questId: "variant" },
    sourceVersion: "private-version", updatedAt: "2026-10-12T08:03:00Z", revision: 1,
};
const page = async () => renderToStaticMarkup(await QuestsPage({}));

function savedGroups(html: string) {
    const host = document.createElement("div");
    host.innerHTML = html;
    return [...host.querySelectorAll('section[aria-labelledby="saved-runs"] [data-run-group]')];
}

function rowTitles(group: Element) {
    return [...group.querySelectorAll("[data-run-row] [data-run-title]")].map(title => title.textContent);
}

function formAction(node: ReactNode): (() => Promise<void>) | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const found = formAction(child);
            if (found) return found;
        }
    }
    if (!isValidElement<{ children?: ReactNode; action?: () => Promise<void> }>(node)) return;
    return node.type === "form" ? node.props.action : formAction(node.props.children);
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "account" } });
    mocks.player.mockResolvedValue({ id: "active-profile", ingameName: "Summoner", discordId: "private-account" });
    mocks.runs.mockResolvedValue([]);
    mocks.archived.mockResolvedValue([]);
    mocks.previews.mockResolvedValue(new Map());
    mocks.earlier.mockResolvedValue([]);
    mocks.objectives.mockResolvedValue([{ id: "o", title: "Authored challenge" }]);
    mocks.towers.mockResolvedValue([{ id: "tower", name: "Rising Tower", blockNumbers: [2, 4], capturedBlockNumbers: [4] }]);
    mocks.findQuest.mockImplementation((id: string) => id === "variant" ? {
        id, name: "The test map", section: "Story", actIndex: 9, chapterIndex: 2, questIndex: 4, coverage: "full-map",
        mapSourceHash: "native-map-hash",
    } : undefined);
});

describe("My Plans", () => {
    it("lets a guest find maps and sign in without querying any saved data", async () => {
        mocks.auth.mockResolvedValue(null);
        const html = await page();
        expect(html).toContain('href="/quests"');
        expect(html).toContain('action="/api/auth/discord-login"');
        expect(html).toContain('name="redirectTo" value="/planning/quests"');
        expect(html).toContain("as a guest");
        expect(mocks.player).not.toHaveBeenCalled();
        expect(mocks.runs).not.toHaveBeenCalled();
        expect(mocks.previews).not.toHaveBeenCalled();
        expect(mocks.archived).not.toHaveBeenCalled();
        expect(mocks.earlier).not.toHaveBeenCalled();
        expect(mocks.quests).not.toHaveBeenCalled();
    });

    it("does not fetch another player's saves for a signed-in account without an active profile", async () => {
        mocks.player.mockResolvedValue(null);
        expect(await page()).toContain("A player profile is required");
        expect(mocks.runs).not.toHaveBeenCalled();
        expect(mocks.previews).not.toHaveBeenCalled();
        expect(mocks.archived).not.toHaveBeenCalled();
        expect(mocks.earlier).not.toHaveBeenCalled();
    });

    it("links archived matches only to their private saved details and never requests their maps or hidden labels", async () => {
        mocks.archived.mockResolvedValue([{
            id: "archive", title: "Keep my team", revision: 3, updatedAt: summary.updatedAt, shareEnabled: true,
            scopeKey: "objective:hidden", sourceKey: "hidden-map", shareToken: "secret-link",
        }]);
        const html = await page();
        expect(html).toContain("Archived runs");
        expect(html).toContain("Keep my team");
        expect(html).toContain("Sharing enabled");
        expect(html).toContain('href="/planning/quests/saved/archive"');
        expect(html).toContain("View summary");
        expect(html).not.toMatch(/run=archive|secret-link|hidden-map|objective:hidden|No saved Explorer runs yet/);
        expect(mocks.objectives).not.toHaveBeenCalled();
        expect(mocks.findQuest).not.toHaveBeenCalled();
        expect(mocks.artwork).not.toHaveBeenCalled();
        expect(mocks.previews).not.toHaveBeenCalled();
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
        expect(mocks.snapshot).not.toHaveBeenCalled();
    });

    it("skips the preview lookup when only recovery links are available", async () => {
        mocks.runs.mockResolvedValue([
            { ...summary, id: "removed", ref: { kind: "quest", questId: "gone" } },
            { ...summary, id: "hidden", scopeKey: "objective:hidden" },
        ]);
        const html = await page();
        expect(html).toContain('href="/planning/quests/saved/removed"');
        expect(html).toContain('href="/planning/quests/saved/hidden"');
        expect(html).not.toMatch(/data-run-picks| picked|Continue/);
        expect(mocks.previews).not.toHaveBeenCalled();
    });

    it("shows active portraits and names additional champions saved on other paths separately", async () => {
        const second = { ...summary, id: "second", title: "Right path" };
        const empty = { ...summary, id: "empty", title: "Undecided" };
        mocks.runs.mockResolvedValue([summary, second, empty]);
        const names = ["Kate Bishop", "Wasp", "Hulk", "Black Cat", "Quake", "Thor", "Odin"];
        const picks = names.map((name, index) => ({ id: index + 1, name, imageUrl: `/champions/pick-${index}.png` }));
        mocks.previews.mockResolvedValue(new Map<string, RunPreview>([
            [second.id, { picks: [{ id: 8, name: "Iron Man", imageUrl: null }], otherPicks: [] }],
            [summary.id, {
                picks, progress: { picked: 8, total: 13 },
                otherPicks: [{ id: 9, name: "Tigra", imageUrl: "/champions/tigra.png" }],
            }],
            [empty.id, { picks: [], otherPicks: [] }],
        ]));
        const [group] = savedGroups(await page());
        const row = (id: string) => group.querySelector(`a[href="/quests/variant?plan=1&run=${id}"]`)!.closest("[data-run-row]")!;
        const preview = row(summary.id).querySelector('[data-run-picks][role="img"]')!;
        expect(preview.getAttribute("aria-label")).toBe(`Current path · ${names.join(", ")}. Other paths · Tigra`);
        expect(preview.textContent).toContain("1 on other paths");
        expect(preview.querySelectorAll("[data-run-pick]")).toHaveLength(5);
        const images = [...preview.querySelectorAll("img")];
        expect(images).toHaveLength(5);
        images.forEach((image, index) => {
            expect(image.getAttribute("alt")).toBe("");
            expect(decodeURIComponent(image.src)).toContain(picks[index].imageUrl);
        });
        expect(preview.textContent).toContain("+2");
        const open = row(summary.id).querySelector('a[href^="/quests/"]')!;
        expect(preview.id).toBeTruthy();
        const ids = open.getAttribute("aria-describedby")!.split(" ");
        expect(ids[0]).toBe(group.querySelector("ul")?.getAttribute("aria-labelledby"));
        expect(open.querySelector(`#${ids[1]}`)?.textContent).toBe("Counters picked for 8 of 13 fights on the current path");
        expect(ids[2]).toBe(preview.id);
        const fallback = row(second.id).querySelector("[data-run-picks]")!;
        expect(fallback.getAttribute("aria-label")).toBe("Saved picks · Iron Man");
        expect(fallback.querySelector("[data-run-pick]")?.textContent).toBe("IM");
        expect(fallback.querySelector("img")).toBeNull();
        expect(fallback.textContent).not.toContain("+");
        expect(row(empty.id).querySelector("[data-run-picks]")).toBeNull();
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
        expect(mocks.snapshot).not.toHaveBeenCalled();
    });

    it.each([
        [{ picked: 0, total: 13 }, "Continue", "0 / 13 picked"],
        [{ picked: 8, total: 13 }, "Continue", "8 / 13 picked"],
        [{ picked: 13, total: 13 }, "Open", "All 13 picked"],
        [{ picked: 0, total: 0 }, "Open", null],
        [undefined, "Open", null],
    ] as const)("shows verified progress %j with a %s action and a separate summary", async (progress, action, label) => {
        mocks.runs.mockResolvedValue([summary]);
        if (progress) mocks.previews.mockResolvedValue(new Map<string, RunPreview>([
            [summary.id, { progress, picks: [], otherPicks: [] }],
        ]));
        const [group] = savedGroups(await page());
        const open = group.querySelector('a[href="/quests/variant?plan=1&run=first"]')!;
        expect(open.getAttribute("aria-label")).toBe(`${action} run · Left path`);
        expect(open.textContent).toContain(action);
        if (label) expect(open.textContent).toContain(label);
        else expect(open.textContent).not.toContain("picked");
        expect(group.textContent).not.toMatch(/complete|finished|details/i);
        const readOnly = group.querySelector('a[href="/planning/quests/saved/first"]')!;
        expect(readOnly.textContent).toBe("Summary");
        expect(readOnly.getAttribute("aria-label")).toBe("Summary for Left path");
    });

    it("keeps off-path picks visible without implying the active path has a team", async () => {
        mocks.runs.mockResolvedValue([summary]);
        mocks.previews.mockResolvedValue(new Map<string, RunPreview>([
            [summary.id, {
                progress: { picked: 0, total: 8 }, picks: [],
                otherPicks: [{ id: 8, name: "Iron Man", imageUrl: null }, { id: 9, name: "Thor", imageUrl: null }],
            }],
        ]));
        const [group] = savedGroups(await page());
        expect(group.textContent).toContain("0 / 8 picked");
        expect(group.querySelector("[data-run-pick]")).toBeNull();
        const picks = group.querySelector("[data-run-picks]")!;
        expect(picks.textContent).toBe("2 on other paths");
        expect(picks.getAttribute("aria-label")).toBe("Other paths · Iron Man, Thor");
    });

    it("distinguishes identical round and run names across special quest chapters", async () => {
        mocks.findQuest.mockImplementation((id: string) => ({
            id, name: "Round 1", section: "Special", coverage: "full-map",
            hierarchy: [{ actName: "Road to the Labyrinth", chapterName: id === "one" ? "Chapter 1" : "Chapter 4" }],
        }));
        mocks.runs.mockResolvedValue(["one", "four"].map(id => ({
            ...summary, id, title: "Run 1", ref: { kind: "quest", questId: id },
        })));
        const groups = savedGroups(await page());
        expect(groups).toHaveLength(2);
        for (const [id, chapter] of [["one", "Chapter 1"], ["four", "Chapter 4"]]) {
            const group = groups.find(g => g.querySelector(`a[href="/quests/${id}?plan=1&run=${id}"]`))!;
            expect(group.querySelector("h3")?.textContent).toBe("Road to the Labyrinth");
            expect(group.querySelector("[data-run-variant]")?.textContent).toBe(chapter + " · Round 1");
            expect(rowTitles(group)).toEqual(["Run 1"]);
        }
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
    });

    it("keeps all named runs for the same challenge distinct, including exact tower block re-entry", async () => {
        const available = [
            summary,
            { ...summary, id: "second", title: "First challenge run", scopeKey: "objective:o" },
            { ...summary, id: "third", title: "Another challenge run", scopeKey: "objective:o" },
            { ...summary, id: "preset", title: "Carina attempt", scopeKey: "preset:carinas-challengers" },
            { ...summary, id: "fourth", title: "Tower run", ref: { kind: "tower", towerId: "tower", blockNumber: 4 } },
        ];
        mocks.runs.mockResolvedValue([
            ...available,
            { ...summary, id: "invalid", title: "Uncaptured", ref: { kind: "tower", towerId: "tower", blockNumber: 2 } },
            { ...summary, id: "hidden", title: "Invisible objective", scopeKey: "objective:hidden", ref: { kind: "quest", questId: "hidden-map" } },
            { ...summary, id: "removed", title: "Old personal run", ref: { kind: "quest", questId: "archived" } },
        ]);
        const html = await page();
        expect(html).toContain("My Plans");
        expect(html).toContain("Summoner");
        const groups = savedGroups(html);
        expect(groups[0].closest("section")?.querySelector("#saved-runs")?.textContent).toMatch(/Saved runs\s*8$/);
        const challenge = groups.find(group => group.querySelector("[data-run-objective]")?.textContent === "Authored challenge")!;
        expect(challenge.querySelector("h3")?.textContent).toBe("The test map");
        expect(challenge.querySelector("[data-run-variant]")?.textContent).toBe("9.2.4");
        expect(rowTitles(challenge).sort()).toEqual(["Another challenge run", "First challenge run"]);
        expect(html.match(/Authored challenge/g)).toHaveLength(1);
        const heading = challenge.querySelector("h3")!.parentElement!;
        expect(heading.id).toBeTruthy();
        expect(challenge.querySelector("ul")?.getAttribute("aria-labelledby")).toBe(heading.id);
        for (const link of challenge.querySelectorAll("a")) {
            expect(link.getAttribute("aria-describedby")).toBe(heading.id);
            expect(link.getAttribute("aria-label")).toContain(link.closest("li")!.querySelector("[data-run-title]")!.textContent);
        }
        const preset = groups.find(group => group.querySelector("[data-run-objective]")?.textContent === "Chosen Challengers")!;
        expect(rowTitles(preset)).toEqual(["Carina attempt"]);
        const tower = groups.find(group => group.querySelector("h3")?.textContent === "Rising Tower")!;
        expect(tower.querySelector("[data-run-variant]")?.textContent).toBe("Block 4");
        expect(rowTitles(tower)).toEqual(["Tower run"]);
        for (const id of ["first", "second", "third", "preset"]) {
            expect(html).toContain(`href="/quests/variant?plan=1&amp;run=${id}"`);
        }
        expect(html).toContain('href="/quests/towers/tower?block=4&amp;plan=1&amp;run=fourth"');
        for (const id of ["first", "second", "third", "preset", "fourth", "invalid", "hidden", "removed"]) {
            expect(html).toContain('href="/planning/quests/saved/' + id + '"');
        }
        const unavailable = groups.filter(group => group.querySelector("h3")?.textContent === "Map unavailable");
        expect(unavailable.flatMap(rowTitles).sort()).toEqual(["Invisible objective", "Old personal run", "Uncaptured"]);
        for (const group of unavailable) {
            expect(group.querySelector("[data-run-variant], [data-run-objective]")).toBeNull();
            expect(group.querySelector('a:not([href^="/planning/quests/saved/"])')).toBeNull();
        }
        expect(html).not.toMatch(/run=invalid|run=hidden|run=removed|private-account|private-version|active-profile|native-map-hash|objective:hidden|hidden-map/);
        expect(mocks.findQuest).not.toHaveBeenCalledWith("hidden-map");
        expect(mocks.runs).toHaveBeenCalledTimes(1);
        expect(mocks.previews).toHaveBeenCalledTimes(1);
        expect(mocks.previews).toHaveBeenCalledWith(expect.arrayContaining(available));
        expect(mocks.previews.mock.calls[0][0]).toHaveLength(available.length);
        expect(mocks.objectives).toHaveBeenCalledTimes(1);
        expect(mocks.objectives).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ isVisible: true, questPlan: { status: "VISIBLE" } }),
        }));
        expect(mocks.towers).toHaveBeenCalledTimes(1);
        expect(mocks.snapshot).not.toHaveBeenCalled();
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
        expect(mocks.quests).not.toHaveBeenCalled();
    });

    it("orders groups by their newest save and keeps blocks and same-named objectives separate", async () => {
        mocks.towers.mockResolvedValue([{ id: "tower", name: "Rising Tower", blockNumbers: [2, 4] }]);
        mocks.objectives.mockResolvedValue(["a", "b"].map(id => ({ id, title: "Shared title", shortTitle: "Shared" })));
        const run = (blockNumber: number, scopeKey: string, day: number) => ({
            ...summary, scopeKey, ref: { kind: "tower", towerId: "tower", blockNumber },
            id: "save-" + day, title: "Attempt " + day, updatedAt: `2026-10-${day}T08:03:00Z`,
        });
        mocks.runs.mockResolvedValue([
            run(4, "base", 10), run(2, "base", 13), run(4, "objective:a", 12),
            run(4, "base", 15), run(4, "objective:b", 14), run(4, "base", 11),
        ]);
        const groups = savedGroups(await page());
        expect(groups.map(rowTitles)).toEqual([
            ["Attempt 15", "Attempt 11", "Attempt 10"], ["Attempt 14"], ["Attempt 13"], ["Attempt 12"],
        ]);
        expect(groups.map(g => g.querySelector("[data-run-variant]")?.textContent)).toEqual(["Block 4", "Block 4", "Block 2", "Block 4"]);
        expect(groups.map(g => g.querySelector("[data-run-objective]")?.textContent)).toEqual([undefined, "Shared title", undefined, "Shared title"]);
        expect([...groups[0].querySelectorAll("time")].map(time => new Date(time.dateTime).getUTCDate())).toEqual([15, 11, 10]);
        expect(mocks.findQuest).not.toHaveBeenCalled();
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
    });

    it("shortens only exact generated names for their own source, including capped and short objective titles", async () => {
        const long = "A".repeat(RUN_TITLE_MAX), suffix = " · Run 12";
        const capped = long.slice(0, RUN_TITLE_MAX - suffix.length) + suffix;
        mocks.objectives.mockResolvedValue([{ id: "long", title: long }, { id: "short", title: "Full challenge", shortTitle: "Brief" }]);
        mocks.runs.mockResolvedValue([
            { ...summary, title: "9.2.4 · The test map · Run 2" },
            { ...summary, id: "custom", title: "My route · Run 3" },
            { ...summary, id: "edited", title: "9.2.4 · The test map · Run 4 (safe)" },
            { ...summary, id: "long", title: capped, scopeKey: "objective:long" },
            { ...summary, id: "short", title: "Brief · Run 5", scopeKey: "objective:short" },
            { ...summary, id: "preset", title: "Carina · Run 6", scopeKey: "preset:carinas-challengers" },
            { ...summary, id: "tower", title: "Rising Tower · Block 4 · Run 7", ref: { kind: "tower", towerId: "tower", blockNumber: 4 } },
        ]);
        const titles = savedGroups(await page()).flatMap(rowTitles);
        expect(titles.sort()).toEqual(["Run 2", "My route · Run 3", "9.2.4 · The test map · Run 4 (safe)", "Run 12", "Run 5", "Run 6", "Run 7"].sort());
    });

    it("keeps the original name if shortening would duplicate a custom label within the group", async () => {
        const generated = "9.2.4 · The test map · Run 1";
        mocks.runs.mockResolvedValue([{ ...summary, title: generated }, { ...summary, id: "custom", title: "Run 1" }]);
        const [group] = savedGroups(await page());
        expect(rowTitles(group).sort()).toEqual([generated, "Run 1"]);
    });

    it("keeps exact earlier saves accessible and loads the classic guide browser on request", async () => {
        const challenge = {
            ...older, questObjectiveId: "o", scopeKey: "objective:o",
            questObjective: { id: "o", questPlanId: "old", slug: "odd & exact", isVisible: true, title: "Older challenge" },
        };
        mocks.earlier.mockResolvedValue([
            older, challenge, { ...challenge, scopeKey: "base", questPlan: { title: "Wrong scope" } },
            { ...older, playerId: "other", questPlan: { title: "Wrong profile" } },
            { ...challenge, questObjective: { ...challenge.questObjective, isVisible: false, title: "Hidden" } },
        ]);
        mocks.quests.mockResolvedValue([{ id: "old", categoryId: null }]);
        mocks.categories.mockResolvedValue([]);
        const html = renderToStaticMarkup(await QuestsPage({ searchParams: Promise.resolve({ guides: "1" }) }));
        expect(html).toContain('href="/planning/quests/old"');
        expect(html).toContain('href="/planning/quests/old?objective=odd%20%26%20exact"');
        expect(html).toContain("Older challenge");
        expect(html).toContain("Classic catalog");
        expect(html).not.toMatch(/Wrong scope|Wrong profile|Hidden/);
        expect(mocks.earlier).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ playerId: "active-profile", explorerRun: null, questPlan: { status: "VISIBLE" } }),
        }));
        expect(mocks.quests).toHaveBeenCalledWith(undefined, "VISIBLE", "active-profile");
    });

    const saved = {
        ...summary, shareEnabled: false, shareToken: "secret-link", playerId: "private-profile", sourceDigest: "private-digest",
        choices: { "15,22": "16,21" }, inactiveChoices: { "23,20": "23,19" },
        champions: [
            { id: 1, name: "Kate Bishop", imageUrl: "/kate.png" },
            { id: 2, name: "America Chavez", imageUrl: "/america.png" },
            { id: 3, name: "Wasp", imageUrl: null },
        ],
        selections: {
            "encounter-A": { counter: { championId: 1, stars: 7 }, prefight: { championId: 2, stars: 6 }, revivesUsed: 12 },
            "encounter-B": { counter: { championId: 4, stars: null }, prefight: null, revivesUsed: 0 },
            "encounter-C": { counter: { championId: 2, stars: 6 }, prefight: null, revivesUsed: 0 },
        },
        synergyChampionIds: [3], synergyStars: { "3": 5 },
    };

    async function savedDetails() {
        const html = renderToStaticMarkup(await SavedPlanPage({ params: Promise.resolve({ id: summary.id }) }));
        expect(mocks.snapshot).toHaveBeenCalledWith(summary.id, true);
        expect(html).not.toMatch(/secret-link|private-profile|private-version|private-digest|<button|<form|<input|<textarea/);
        expect(mocks.loadQuestMap).not.toHaveBeenCalled();
        expect(mocks.findQuest).not.toHaveBeenCalled();
        expect(mocks.runs).not.toHaveBeenCalled();
        expect(mocks.archived).not.toHaveBeenCalled();
        expect(mocks.previews).not.toHaveBeenCalled();
        const host = document.createElement("div");
        host.innerHTML = html;
        const technical = host.querySelector<HTMLDetailsElement>("details[data-technical]")!;
        expect(technical.open).toBe(false);
        expect(technical.querySelector("summary")?.textContent).toContain("Technical details");
        technical.remove();
        expect(host.textContent).not.toMatch(/Revision|15,22|16,21|23,20|23,19|encounter-|Champion #/);
        expect(host.querySelector("h1")?.textContent).toBe("Left path");
        expect(host.textContent).toContain("Read only");
        expect(host.querySelector('a[href="/planning/quests"]')).not.toBeNull();
        return { host, technical };
    }

    it("shows portraits in verified route order and separates alternate fights from the current path", async () => {
        mocks.snapshot.mockResolvedValue({
            ...saved,
            route: {
                title: "9.2.4 · The test map", pathIndex: 2, fightCount: 9,
                fights: [
                    { id: "encounter-C", name: "Medusa", imageUrl: "/medusa.png", rarity: 7, number: 2 },
                    { id: "encounter-A", name: "Gorr", imageUrl: "/gorr.png", rarity: 6, number: 8 },
                    { id: "encounter-B", name: "Wolverine", imageUrl: null, rarity: null, number: null },
                ],
            },
        });
        const { host } = await savedDetails();
        expect(host.textContent).toContain("9.2.4 · The test map");
        expect(host.textContent).toContain("Path 3");
        expect(host.textContent).toContain("2 of 9 fights");
        expect(host.querySelector('a[href="/quests/variant?plan=1&run=first"]')?.textContent).toContain("Continue");
        const active = host.querySelectorAll('[data-fights="route"] [data-saved-fight]');
        expect(active).toHaveLength(2);
        expect(active[0].textContent).toContain("Medusa");
        expect(active[0].querySelector("[data-fight-number]")?.textContent).toContain("2");
        expect(active[0].querySelector("[data-counter]")?.textContent).toContain("America Chavez");
        expect(active[0].querySelector("[data-prefight], [data-revives]")).toBeNull();
        expect(active[1].querySelector("[data-fight-number]")?.textContent).toContain("8");
        expect(active[1].textContent).toMatch(/Gorr.*6★/);
        expect(active[1].querySelector('img[src*="gorr.png"]')).not.toBeNull();
        expect(active[1].querySelector('[data-counter] img[src*="kate.png"]')).not.toBeNull();
        expect(active[1].querySelector("[data-counter]")?.textContent).toMatch(/Kate Bishop.*7★/);
        expect(active[1].querySelector("[data-prefight]")?.textContent).toMatch(/America Chavez.*6★/);
        expect(active[1].querySelector("[data-revives]")?.textContent).toContain("12");
        const alternate = host.querySelector('[data-fights="other"] [data-saved-fight]')!;
        expect(alternate.textContent).toContain("Wolverine");
        expect(alternate.querySelector("[data-fight-number]")).toBeNull();
        expect(host.querySelector("[data-synergies]")?.textContent).toMatch(/Wasp.*5★/);
    });

    it("counts only current path counters in the summary, even with other saved assignments", async () => {
        const route = {
            title: "Test map", fightCount: 2,
            fights: [
                { id: "encounter-A", number: 1 }, { id: "encounter-B", number: null }, { id: "encounter-C", number: 2 },
            ],
        };
        mocks.snapshot.mockResolvedValueOnce({
            ...saved, route, selections: {
                ...saved.selections, "encounter-A": { ...saved.selections["encounter-A"], counter: null },
            },
        }).mockResolvedValueOnce({ ...saved, route });
        const partial = (await savedDetails()).host;
        expect(partial.textContent).toContain("1 of 2 fights picked");
        expect(partial.querySelector('a[href*="plan=1"]')?.textContent).toContain("Continue");
        const full = (await savedDetails()).host;
        expect(full.textContent).toContain("2 of 2 fights picked");
        expect(full.querySelector('a[href*="plan=1"]')?.textContent).toContain("Open run");
    });

    it("preserves exact owner recovery data without inventing route positions or reopening a stale map", async () => {
        mocks.snapshot.mockResolvedValue({
            ...saved, selections: {
                ...saved.selections,
                "encounter-D": { counter: null, prefight: null, revivesUsed: 1 },
                "encounter-E": { counter: null, prefight: null, revivesUsed: 0 },
            },
        });
        const { host, technical } = await savedDetails();
        expect(host.querySelector('a[href*="plan=1"], [data-fight-number], [data-fights="route"]')).toBeNull();
        expect(host.textContent).toContain("without a verified route");
        const assignments = host.querySelector('[data-fights="unknown"]')!;
        expect(assignments.querySelectorAll("[data-saved-fight]")).toHaveLength(4);
        expect(assignments.querySelectorAll("[data-counter]")).toHaveLength(3);
        expect(assignments.querySelectorAll("[data-revives]")).toHaveLength(2);
        for (const name of ["Defender unavailable", "Kate Bishop", "America Chavez", "Unknown champion"]) {
            expect(assignments.textContent).toContain(name);
        }
        for (const text of ["Revision 1", "15,22", "16,21", "Other saved branches", "23,20", "23,19", "Wasp · 5★"]) {
            expect(technical.textContent).toContain(text);
        }
        const values = (id: string) => {
            const row = [...technical.querySelectorAll("code")].find(code => code.textContent === id)!.closest("li")!;
            return [...row.querySelectorAll("dd")].map(detail => detail.textContent);
        };
        expect(values("encounter-A")).toEqual(["Kate Bishop · 7★", "America Chavez · 6★", "12"]);
        expect(values("encounter-B")).toEqual(["Champion #4"]);
        expect(values("encounter-C")).toEqual(["America Chavez · 6★"]);
    });

    it("reopens the exact tower block without adding a path number or empty champion sections", async () => {
        mocks.snapshot.mockResolvedValue({
            ...saved, ref: { kind: "tower", towerId: "tower", blockNumber: 4 },
            choices: {}, inactiveChoices: {}, selections: {}, synergyChampionIds: [], synergyStars: {}, champions: [],
            route: { title: "Rising Tower · Block 4", pathIndex: null, fightCount: 6, fights: [] },
        });
        const { host } = await savedDetails();
        expect(host.textContent).toContain("Rising Tower · Block 4");
        expect(host.textContent).not.toMatch(/Path \d/);
        expect(host.querySelector('a[href="/quests/towers/tower?block=4&plan=1&run=first"]')).not.toBeNull();
        expect(host.querySelector("[data-saved-fight], [data-synergies], [data-prefight], [data-revives]")).toBeNull();
    });

    it("uses the same missing-plan response for an unauthorized or deleted snapshot", async () => {
        mocks.snapshot.mockResolvedValue(null);
        await expect(SavedPlanPage({ params: Promise.resolve({ id: "another-profile" }) })).rejects.toMatchObject({
            digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404|^NEXT_NOT_FOUND/),
        });
        expect(mocks.snapshot).toHaveBeenCalledWith("another-profile", true);
        expect(mocks.revoke).not.toHaveBeenCalled();
    });

    it("lets a snapshot owner only turn sharing off, using the exact saved revision", async () => {
        mocks.snapshot.mockResolvedValue({
            ...summary, shareEnabled: true, shareToken: "secret-link", revision: 4, champions: [],
            selections: {}, choices: {}, inactiveChoices: {}, synergyChampionIds: [],
        });
        const params = Promise.resolve({ id: summary.id });
        const snapshot = await SavedPlanPage({ params });
        const html = renderToStaticMarkup(snapshot);
        expect(html).toContain("Stop sharing");
        expect(html).not.toMatch(/secret-link|Create link|Copy link/);
        const submit = formAction(snapshot);
        if (!submit) throw new Error("Missing stop sharing action");
        mocks.revoke.mockResolvedValueOnce({ ok: false, code: "conflict", error: "conflicting revision" });
        await expect(submit()).rejects.toMatchObject({ digest: expect.stringContaining("/planning/quests/saved/first?sharing=changed") });
        expect(mocks.revoke).toHaveBeenCalledWith({ id: "first", revision: 4 });
        expect(renderToStaticMarkup(await SavedPlanPage({ params, searchParams: Promise.resolve({ sharing: "changed" }) })))
            .toContain("Sharing is still on");
        mocks.revoke.mockResolvedValueOnce({ ok: true, revision: 5 });
        await expect(submit()).rejects.toMatchObject({ digest: expect.stringContaining("/planning/quests/saved/first?sharing=off") });
        expect(mocks.revalidate).toHaveBeenCalledWith("/planning/quests");
    });
});

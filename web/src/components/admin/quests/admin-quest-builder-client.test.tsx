// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminQuestBuilderClient from "./admin-quest-builder-client";
import type { QuestWithRelations } from "./admin-quest-builder/types";

const actions = vi.hoisted(() => ({
    updateQuestEncounter: vi.fn(),
    updateQuestPlan: vi.fn(),
    updateFeaturedPlayers: vi.fn(),
    reorderQuestEncounters: vi.fn(),
    updateQuestRouteSection: vi.fn(),
    updateQuestRoutePath: vi.fn(),
    saveQuestObjectiveEncounterRecommendations: vi.fn(),
    deleteQuestObjectiveEncounterRecommendationOverride: vi.fn(),
    autoFormatTipsAction: vi.fn(),
    toast: vi.fn(),
}));
vi.mock("@/app/actions/quest-encounters", () => actions);
vi.mock("@/app/actions/quest-routes", () => actions);
vi.mock("@/app/actions/quest-objectives", () => actions);
vi.mock("@/app/actions/ai-format-tips", () => actions);
vi.mock("@/app/actions/quest-plan-admin", () => actions);
vi.mock("@/app/actions/quest-plan-transfer", () => ({}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => actions }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(location.search),
}));
vi.mock("@/app/admin/components/admin-header", () => ({ AdminHeader: () => null }));
vi.mock("./admin-quest-builder/challenge-presets-panel", () => ({ ChallengePresetsPanel: () => null }));
vi.mock("@/components/comboboxes/ChampionCombobox", () => ({ ChampionCombobox: () => null }));
vi.mock("@/components/comboboxes/MultiChampionCombobox", () => ({ MultiChampionCombobox: () => null }));
vi.mock("@/components/comboboxes/MultiNodeModifierCombobox", () => ({ MultiNodeModifierCombobox: () => null }));
vi.mock("@/components/comboboxes/MultiTagCombobox", () => ({ MultiTagCombobox: () => null }));
vi.mock("@/components/comboboxes/AsyncBotUserCombobox", () => ({ AsyncBotUserCombobox: () => null }));
vi.mock("@/components/comboboxes/AsyncPlayerSearchCombobox", () => ({ AsyncPlayerSearchCombobox: () => null }));

let root: Root;
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

async function render(tab = "fights") {
    window.history.replaceState(null, "", "?tab=" + tab);
    const initialQuest = {
        id: "quest", title: "Test", status: "VISIBLE", creators: [], featuredPlayers: [],
        teamLimit: 5, requiredTags: [], requiredClasses: [],
        routeSections: [{ id: "section", title: "North", paths: [{ id: "path", title: "Bridge", encounters: [] }] }],
        objectives: [{ id: "challenge", isVisible: true, requiredTags: [], title: "Challenge" }],
        encounters: ["a", "b", "c"].map((id, index) => ({
            id, sequence: index + 1, tips: "Tips " + id, difficulty: "NORMAL",
            recommendedTags: [], requiredTags: [], nodes: [], recommendedChampions: [],
            objectiveRecommendationSets: [{ questObjectiveId: "challenge", champions: [] }],
        })),
    } as unknown as QuestWithRelations;
    await act(async () => root.render(<AdminQuestBuilderClient initialQuest={initialQuest}
        categories={[]} tags={[]} champions={[]} nodeModifiers={[]} />));
}

function button(label: string) {
    return [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === label)!;
}
const card = (id: string) => document.getElementById("admin-timeline-encounter-" + id)!;
const tips = () => document.querySelector<HTMLTextAreaElement>("#encounter-editor textarea")!;
const click = (element: HTMLElement) => act(async () => element.click());
const advance = () => act(async () => { await vi.advanceTimersByTimeAsync(1600); });

async function edit(input: HTMLTextAreaElement | HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("quest encounter editor", () => {
    it("flushes card changes and Done before debounce, preserving local saves across navigation", async () => {
        await render();
        await click(card("a"));
        await edit(tips(), "Changed A");
        await click(card("b"));
        expect(actions.updateQuestEncounter).toHaveBeenCalledWith(expect.objectContaining({ id: "a", tips: "Changed A" }));
        expect(tips().value).toBe("Tips b");
        await edit(tips(), "Changed B");
        await click(button("Done"));
        expect(actions.updateQuestEncounter).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b", tips: "Changed B" }));
        await click(card("a"));
        expect(tips().value).toBe("Changed A");
        await advance();
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(2);
    });

    it("stays on a failed arrow save and allows retry", async () => {
        actions.updateQuestEncounter.mockRejectedValueOnce(new Error("Cannot save"));
        await render();
        await click(card("a"));
        await edit(tips(), "Keep me");
        const next = document.querySelector<HTMLButtonElement>('[aria-label="Next encounter"]')!;
        await click(next);
        expect(tips().value).toBe("Keep me");
        expect(document.body.textContent).toContain("Unsaved");
        expect(actions.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Cannot save" }));
        await click(next);
        expect(tips().value).toBe("Tips b");
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(2);
    });

    it("serializes edits during autosave and honors the latest navigation only after persistence", async () => {
        let finish!: () => void;
        actions.updateQuestEncounter.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
        await render();
        await click(card("a"));
        await edit(tips(), "First draft");
        await advance();
        await click(card("b"));
        await edit(tips(), "Second draft");
        await click(card("c"));
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(1);
        expect(tips().value).toBe("Second draft");
        await act(async () => finish());
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(2);
        expect(actions.updateQuestEncounter).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", tips: "Second draft" }));
        expect(tips().value).toBe("Tips c");
        await advance();
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(2);
    });

    it("discards a late format result even after returning to the original encounter", async () => {
        let finish!: (result: unknown) => void;
        actions.autoFormatTipsAction.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        await render();
        await click(card("a"));
        await click(button("Auto-Format (AI)"));
        await click(card("b"));
        await click(card("a"));
        await act(async () => finish({ success: true, formattedTips: "Stale result" }));
        await advance();
        expect(tips().value).toBe("Tips a");
        expect(actions.updateQuestEncounter).not.toHaveBeenCalled();
    });

    it("saves difficulty once with the new sequence after moving the open fight", async () => {
        await render();
        await click(card("a"));
        await click(card("a").querySelector<HTMLButtonElement>('[title="Move down"]')!);
        await click(button("Hard"));
        await advance();
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(1);
        expect(actions.updateQuestEncounter).toHaveBeenCalledWith(expect.objectContaining({
            id: "a", sequence: 2, difficulty: "HARD",
        }));
    });

    it("reports partial settings failures when saving from the Settings tab with a fight open", async () => {
        await render();
        await click(card("a"));
        await render("settings");
        actions.updateFeaturedPlayers.mockResolvedValueOnce({ success: false, error: "No player" });
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, key: "s" })); });
            expect(actions.updateQuestPlan).toHaveBeenCalledTimes(1);
            expect(actions.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Partial Success" }));
        } finally {
            error.mockRestore();
        }
    });

    it("does not rebuild a deleted objective override on the next autosave", async () => {
        await render();
        await click(card("a"));
        const scope = [...document.querySelectorAll("select")].find(s => s.textContent?.includes("Base Quest"))!;
        await act(async () => {
            scope.value = "challenge";
            scope.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await click(button("Use Base"));
        await edit(tips(), "Shared tip");
        await advance();
        expect(actions.deleteQuestObjectiveEncounterRecommendationOverride).toHaveBeenCalledTimes(1);
        expect(actions.updateQuestEncounter).toHaveBeenCalledTimes(1);
        expect(actions.saveQuestObjectiveEncounterRecommendations).not.toHaveBeenCalled();
    });

    it("does not rename untouched sections or paths on blur, but saves edited titles", async () => {
        await render("routes");
        const inputs = [...document.querySelectorAll("input")];
        const section = inputs.find(input => input.value === "North")!;
        const path = inputs.find(input => input.value === "Bridge")!;
        await act(async () => { section.focus(); path.focus(); path.blur(); });
        expect(actions.updateQuestRouteSection).not.toHaveBeenCalled();
        expect(actions.updateQuestRoutePath).not.toHaveBeenCalled();
        await edit(section, "South");
        await edit(path, "River");
        await act(async () => { section.focus(); path.focus(); path.blur(); });
        expect(actions.updateQuestRouteSection).toHaveBeenCalledWith("quest", "section", { title: "South" });
        expect(actions.updateQuestRoutePath).toHaveBeenCalledWith("quest", "path", { title: "River" });
    });
});

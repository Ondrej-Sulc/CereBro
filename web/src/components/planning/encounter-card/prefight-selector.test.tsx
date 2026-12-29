// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EncounterWithRelations, QuestWithRelations, RosterWithChampion } from "../types";
import { PrefightSelector } from "./prefight-selector";

vi.mock("next/image", () => ({ default: () => null }));

function entry(id: string, championId: number, stars: number) {
    return {
        id, championId, stars, rank: 1,
        champion: { id: championId, name: "Champion " + championId, class: "SCIENCE", images: {} },
    } as RosterWithChampion;
}

const roster = [entry("seven", 1, 7), entry("six", 1, 6), entry("other", 2, 7)];
const handleSelectPrefight = vi.fn();
let root: Root;
const scrollIntoView = HTMLElement.prototype.scrollIntoView;
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

async function open(teamLimit: number | null, counter: string | null, prefight: string | null = null) {
    await act(async () => root.render(<PrefightSelector
        quest={{ teamLimit } as QuestWithRelations}
        encounter={{ id: "fight" } as EncounterWithRelations}
        selections={{ fight: counter }}
        prefightSelections={{ fight: prefight }}
        rosterState={{ roster, filteredGlobalRoster: teamLimit === null ? [roster[2]] : roster, handleSelectPrefight }}
    />));
    await act(async () => document.querySelector<HTMLButtonElement>('button[role="combobox"]')!.click());
    return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

describe("prefight selection", () => {
    it("allows the exact Unlimited Swaps counter even if a global filter hides it", async () => {
        const choices = await open(null, "six");
        expect(choices).toHaveLength(1);
        await act(async () => choices[0].click());
        expect(handleSelectPrefight).toHaveBeenCalledWith("fight", "six");
    });

    it("requires a counter to add an Unlimited Swaps prefight but permits clearing one", async () => {
        const choices = await open(null, null, "seven");
        expect(choices.map(c => c.textContent)).toEqual(["Clear prefight"]);
        await act(async () => choices[0].click());
        expect(handleSelectPrefight).toHaveBeenCalledWith("fight", "seven");
    });

    it("disables all rarities of the counter on a limited team", async () => {
        const choices = await open(5, "seven");
        expect(choices.filter(c => c.getAttribute("aria-disabled") === "true")).toHaveLength(2);
        await act(async () => choices.find(c => c.textContent?.includes("Champion 2"))!.click());
        expect(handleSelectPrefight).toHaveBeenCalledWith("fight", "other");
    });
});

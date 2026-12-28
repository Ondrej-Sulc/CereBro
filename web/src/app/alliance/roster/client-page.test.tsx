// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import Image from "next/image";
import { expect, it, vi } from "vitest";
import type { AllianceRosterEntry } from "@/app/actions/alliance-roster";
import { AllianceRosterMatrix } from "./client-page";

vi.mock("next/image", () => ({ default: vi.fn(() => null) }));
vi.mock("@/hooks/use-ascension-eligibility-filter", () => ({ useAscensionEligibilityFilter: () => [false] }));
vi.mock("@/app/profile/roster/components/roster-filters", () => ({ RosterFilters: () => null }));
vi.mock("@/app/profile/roster/components/quick-champion-dialog", () => ({
  QuickChampionDialog: ({ item, onOpenChange }: { item: AllianceRosterEntry; onOpenChange: (open: boolean) => void }) =>
    <button onClick={() => onOpenChange(false)} aria-label="Close preview">{item.id} R{item.rank}</button>,
}));

it("skips unchanged champions on preview toggles and opens the latest entry for the selected player", () => {
  const first: AllianceRosterEntry = {
    id: "one", playerId: "a", ingameName: "Alice", battlegroup: 1, avatar: null,
    championId: 1, stars: 7, rank: 4, sigLevel: 0, isAwakened: false, isAscended: false, ascensionLevel: 0,
    tactics: { attack: false, defense: false },
    champion: {
      id: 1, name: "Champion", slug: "champion", class: "SCIENCE", tags: [], abilities: [],
      images: { hero: "", full_primary: "", full_secondary: "", p_32: "", s_32: "", p_64: "", s_64: "", p_128: "", s_128: "" },
    },
  };
  const second = { ...first, id: "two", playerId: "b", ingameName: "Bob" };
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = (entry: AllianceRosterEntry) =>
    act(() => root.render(<AllianceRosterMatrix data={[first, entry]} bgColors={{}} />));
  const selected = () => container.querySelector<HTMLButtonElement>('[data-roster-entry-id="two"]')!;
  const dialog = () => container.querySelector<HTMLButtonElement>('[aria-label="Close preview"]');

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    render(second);
    expect(Image).toHaveBeenCalledTimes(2);
    act(() => selected().click());
    expect(dialog()?.textContent).toBe("two R4");
    act(() => dialog()!.click());
    expect(dialog()).toBeNull();
    expect(Image).toHaveBeenCalledTimes(2);

    render({ ...second, rank: 5 });
    expect(Image).toHaveBeenCalledTimes(3);
    expect(selected().textContent).toContain("R5");
    act(() => selected().click());
    expect(dialog()?.textContent).toBe("two R5");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

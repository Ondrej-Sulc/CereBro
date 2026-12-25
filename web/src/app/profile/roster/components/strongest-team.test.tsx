// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import StrongestTeam from "./strongest-team";
import type { ProfileRosterEntry } from "../types";

it("keeps lineup locks when adjusting, disabling and resetting collective ranks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = ["sentinel", "kingpin", "nova", "magik", "colossus"].map((gameId, i) => ({
    id: gameId,
    championId: i + 1,
    stars: 7,
    rank: 4,
    ascensionLevel: 0,
    sigLevel: 200,
    powerRating: 50000 - i,
    champion: {
      gameId,
      name: gameId,
      class: ["TECH", "SKILL", "COSMIC", "MYSTIC", "MUTANT"][i],
      images: { full_primary: "/portrait.png" },
    },
  })) as ProfileRosterEntry[];
  const click = async (button: HTMLElement) => {
    await act(async () => button.click());
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
  };
  const button = (text: string) =>
    Array.from(document.querySelectorAll("button")).find((el) => el.textContent?.startsWith(text))!;
  try {
    await act(async () => root.render(<StrongestTeam roster={roster.slice(0, 4)} prestige={{}} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("4 of 5 champions available");
    expect(host.textContent).toContain("Add more 6★ or 7★ champions");
    expect(host.textContent).not.toContain("Best lineup");
    await act(async () => root.render(<StrongestTeam roster={roster} prestige={{}} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("Best lineup");
    expect(host.querySelector('[aria-label="Team size"]')).toBeNull();
    expect(host.querySelectorAll('[aria-label^="Lock "]')).toHaveLength(5);
    await click(host.querySelector<HTMLButtonElement>('[aria-label^="Lock sentinel"]')!);
    expect(host.querySelector('[aria-label^="Unlock sentinel"]')).toBeTruthy();
    expect(host.textContent).not.toContain("Choose champions");
    await click(button("Class Collectives"));
    expect(document.querySelectorAll("select")).toHaveLength(6);
    const rank = document.querySelector<HTMLSelectElement>('[aria-label="Tech active rank"]')!;
    expect(rank.value).toBe("");
    await act(async () => {
      rank.value = "17";
      rank.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rank.value).toBe("17");
    const bonuses = document.querySelector<HTMLButtonElement>('[role="switch"]')!;
    await click(bonuses);
    expect(rank.disabled).toBe(true);
    expect(rank.value).toBe("0");
    await click(bonuses);
    expect(rank.disabled).toBe(false);
    expect(rank.value).toBe("17");
    await click(button("Reset"));
    expect(rank.value).toBe("");
    await click(button("Done"));
    expect(host.querySelector('[aria-label^="Unlock sentinel"]')).toBeTruthy();
    await click(button("Clear locks"));
    expect(host.querySelectorAll('[aria-label^="Lock "]')).toHaveLength(5);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

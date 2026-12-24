// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import StrongestTeam from "./strongest-team";
import type { ProfileRosterEntry } from "../types";

it("updates a personal team, handles an empty pool and releases a manual rank", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = ["sentinel", "kingpin", "nova"].map((gameId, i) => ({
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
      class: ["TECH", "SKILL", "COSMIC"][i],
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
    await act(async () => root.render(<StrongestTeam roster={roster} prestige={{}} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("Best lineup");
    await click(host.querySelector<HTMLButtonElement>('[aria-label^="Lock sentinel"]')!);
    expect(host.querySelector('[aria-label^="Unlock sentinel"]')).toBeTruthy();
    await click(button("Collectives"));
    const rank = document.querySelector<HTMLSelectElement>('[aria-label="Tech active rank"]')!;
    expect(rank.value).toBe("");
    await act(async () => {
      rank.value = "17";
      rank.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rank.value).toBe("17");
    await click(button("Reset ranks"));
    expect(rank.value).toBe("");
    await click(button("Done"));
    await click(button("Champions"));
    await click(document.querySelector<HTMLButtonElement>('[aria-label="Exclude nova 7★"]')!);
    await click(button("Done"));
    expect(host.textContent).toContain("Choose a smaller team");
    await click(button("2"));
    expect(host.textContent).toContain("Best lineup");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

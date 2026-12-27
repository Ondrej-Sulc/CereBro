// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import StrongestTeam from "./strongest-team";
import type { ProfileRosterEntry } from "../types";

it("shows owned and missing recruits even without a team or active class bonuses", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = [{
    championId: 1,
    stars: 2,
    rank: 1,
    champion: { gameId: "doombot_tech", class: "TECH", tags: [{ id: 641, name: "Recruit" }] },
  }] as ProfileRosterEntry[];
  try {
    await act(async () => root.render(
      <StrongestTeam roster={roster} prestige={{}} playerId="owner" initialCollectives={{ enabled: false, overrides: {} }} />,
    ));
    await act(async () => host.querySelector("button")!.click());
    const table = document.querySelector<HTMLTableElement>('table[aria-label="Recruit ownership by class"]')!;
    const summary = table.closest("details")!.querySelector("summary")!;
    expect(summary.textContent).toContain("1/30 owned");
    await act(async () => summary.click());
    expect(table.querySelectorAll('td[aria-label="Missing"]')).toHaveLength(29);
    const cell = table.querySelector<HTMLTableCellElement>('td[aria-label="Owned"]')!;
    expect(cell.parentElement?.querySelector("th")?.textContent).toBe("Doombot");
    expect(table.rows[0].cells[cell.cellIndex].querySelector("img")?.alt).toBe("Tech");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps lineup locks when adjusting, disabling and resetting collective ranks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const saved = (enabled: boolean, tech?: number) =>
    Response.json({ enabled, overrides: tech == null ? {} : { TECH: tech } });
  const patch = vi.fn()
    .mockResolvedValueOnce(saved(true, 17))
    .mockResolvedValueOnce(saved(false, 17))
    .mockResolvedValueOnce(saved(true, 17))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(saved(true));
  vi.stubGlobal("fetch", patch);
  const profile = { playerId: "owner", initialCollectives: { enabled: true, overrides: { TECH: 15 } } };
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
    await act(async () => root.render(<StrongestTeam {...profile} roster={roster.slice(0, 4)} prestige={{}} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("4 of 5 champions available");
    expect(host.textContent).toContain("Add more 6★ or 7★ champions");
    expect(host.textContent).not.toContain("Best lineup");
    await act(async () => root.render(<StrongestTeam {...profile} roster={roster} prestige={{}} />));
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
    expect(rank.value).toBe("15");
    expect(patch).not.toHaveBeenCalled();
    await act(async () => {
      rank.value = "17";
      rank.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rank.value).toBe("17");
    expect(JSON.parse(patch.mock.calls[0][1].body)).toEqual({
      playerId: "owner", change: { className: "TECH", rank: 17 },
    });
    const bonuses = document.querySelector<HTMLButtonElement>('[role="switch"]')!;
    await click(bonuses);
    expect(JSON.parse(patch.mock.calls[1][1].body).change).toEqual({ enabled: false });
    expect(rank.disabled).toBe(true);
    expect(rank.value).toBe("0");
    await click(bonuses);
    expect(rank.disabled).toBe(false);
    expect(rank.value).toBe("17");
    await click(button("Reset"));
    expect(rank.value).toBe("17");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Couldn’t save");
    await click(button("Reset"));
    expect(JSON.parse(patch.mock.calls[4][1].body).change).toEqual({ reset: true });
    expect(document.querySelector('[role="alert"]')).toBeNull();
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

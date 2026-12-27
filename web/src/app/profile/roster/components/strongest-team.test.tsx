// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import StrongestTeam from "./strongest-team";
import type { ProfileRosterEntry } from "../types";
import { RosterCollectives, useRosterCollectives } from "./roster-collectives";
import type { CollectiveSettings } from "@/lib/strongest-team/settings";

function RosterTools({ roster, initialCollectives, playerId, showTeam = true }: {
  roster: ProfileRosterEntry[];
  initialCollectives: CollectiveSettings;
  playerId: string;
  showTeam?: boolean;
}) {
  const collectives = useRosterCollectives(roster, initialCollectives);
  return (
    <>
      <RosterCollectives playerId={playerId} {...collectives} />
      {showTeam && <StrongestTeam roster={roster} prestige={Object.fromEntries(roster.map(c => [c.id, 30000]))} ranks={collectives.ranks} />}
    </>
  );
}

it("shows all six class ranks before opening Strongest Team and counts recruits like any other champion", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const roster = [{
    championId: 1, stars: 2, rank: 1,
    champion: { gameId: "doombot_tech", class: "TECH", tags: [{ id: 641, name: "Recruit" }] },
  }] as ProfileRosterEntry[];
  try {
    await act(async () => root.render(
      <RosterTools roster={roster} playerId="owner" initialCollectives={{ enabled: true, overrides: { TECH: 12 } }} showTeam={false} />,
    ));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Class Collectives"]')!;
    expect(trigger.querySelectorAll("img")).toHaveLength(6);
    expect(trigger.textContent).toContain("Tech12");
    expect(host.querySelector('[aria-label="Strongest team"]')).toBeNull();
    await act(async () => trigger.click());
    expect(document.querySelectorAll("select")).toHaveLength(6);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("10 pts");
    expect(document.body.textContent).not.toContain("Recruit Collective");
    expect(document.body.textContent).not.toContain("Too few champions");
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
    await act(async () => root.render(<RosterTools {...profile} roster={roster.slice(0, 4)} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("4 of 5 champions available");
    expect(host.textContent).toContain("Add more 6★ or 7★ champions");
    expect(host.textContent).not.toContain("Best lineup");
    await act(async () => root.render(<RosterTools {...profile} roster={roster} />));
    await act(async () => {
      vi.runOnlyPendingTimers();
    });
    expect(host.textContent).toContain("Best lineup");
    expect(host.querySelector('[aria-label="Team size"]')).toBeNull();
    expect(host.querySelectorAll('[aria-label^="Lock "]')).toHaveLength(5);
    await click(host.querySelector<HTMLButtonElement>('[aria-label^="Lock sentinel"]')!);
    expect(host.querySelector('[aria-label^="Unlock sentinel"]')).toBeTruthy();
    expect(host.textContent).toContain("Leaderboard estimate");
    expect(host.textContent).toContain("Class bonuses included");
    expect(host.textContent).not.toContain("150,000 prestige");
    await click(button("Compare without Collectives"));
    expect(host.textContent).toContain("150,000 prestige");
    expect(host.querySelector('[aria-label^="Unlock sentinel"]')).toBeTruthy();
    await click(button("Back to leaderboard"));
    expect(host.textContent).toContain("Class bonuses included");
    expect(host.textContent).not.toContain("Choose champions");
    expect(host.querySelector('[aria-label="Strongest team"] [aria-label="Class Collectives"]')).toBeNull();
    await click(host.querySelector<HTMLButtonElement>('[aria-label="Class Collectives"]')!);
    expect(document.querySelectorAll("select")).toHaveLength(6);
    const rank = document.querySelector<HTMLSelectElement>('[aria-label="Tech active rank"]')!;
    expect(rank.value).toBe("15");
    expect(patch).not.toHaveBeenCalled();
    await act(async () => {
      rank.value = "17";
      rank.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(rank.value).toBe("17");
    expect(host.querySelector('[aria-label="Class Collectives"]')?.textContent).toContain("Tech17");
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
    const ids = ["wolverine_weaponx", "sabretooth"];
    const partial = roster.map((entry, i) => i >= ids.length ? entry : {
      ...entry, id: ids[i], champion: { ...entry.champion, gameId: ids[i], name: ids[i] },
    });
    await act(async () => root.render(<RosterTools roster={partial} {...profile} />));
    await act(async () => { vi.runOnlyPendingTimers(); });
    expect(host.textContent).toContain("Bonus PI for");
    expect(host.querySelector('[aria-label*="wolverine_weaponx"][aria-label*="bonus unknown"]')).toBeTruthy();
    expect(host.textContent).toContain("known synergy PI");
    expect(host.querySelectorAll('[aria-label^="Lock "]')).toHaveLength(5);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

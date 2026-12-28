// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Player } from "@prisma/client";
import type { getPlayerRoster } from "@/app/planning/actions";
import PlanningToolsPanel from "./planning-tools-panel";
import { PlayerColorProvider } from "./player-color-context";

const mocks = vi.hoisted(() => ({ getPlayerRoster: vi.fn(), toast: vi.fn() }));
vi.mock("@/app/planning/actions", () => ({
  getPlayerRoster: mocks.getPlayerRoster,
  getOwnersOfChampion: vi.fn(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

const player = { id: "player", ingameName: "Planner", battlegroup: 1 } as Player;
const rosterEntry = (stars: number): Awaited<ReturnType<typeof getPlayerRoster>>[number] => ({
  id: `champion-${stars}`,
  championId: 1,
  champion: { id: 1, name: "Ghost", class: "TECH", portrait: "/ghost.png", tags: [{ name: "Tactic" }] },
  stars,
  rank: 3,
  isAscended: true,
  ascensionLevel: 2,
  isAwakened: true,
  sigLevel: 90,
  reservedForAttack: false,
  preferAvoidOnAttack: false,
});
const wasp = { id: 2, name: "Wasp", class: "SCIENCE", portrait: "/wasp.png", tags: [] };
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.toast.mockClear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function renderPanel(props: Partial<React.ComponentProps<typeof PlanningToolsPanel>> = {}) {
  await act(async () => root.render(
    <PlayerColorProvider players={[player]}>
      <PlanningToolsPanel players={[player]} champions={[]} allianceId="alliance"
        assignedChampions={[]} initialPlayerId={player.id} {...props} />
    </PlayerColorProvider>,
  ));
}

it("renders the resolved portrait, rank and tactic and filters by class", async () => {
  mocks.getPlayerRoster.mockResolvedValue([rosterEntry(7), {
    ...rosterEntry(6), championId: wasp.id, champion: wasp,
  }]);
  await renderPanel({ activeTag: { id: 5, name: "Tactic", category: "War" } });

  const image = document.querySelector<HTMLImageElement>('img[alt="Ghost"]')!;
  expect(image.getAttribute("src")).toBe("/ghost.png");
  const button = image.closest("button")!;
  expect(button.textContent).toContain("7R3A2S90");
  expect(button.querySelector('[aria-label="War tactic"]')).toBeTruthy();
  expect(document.querySelectorAll('[aria-label="War tactic"]')).toHaveLength(1);
  expect(document.body.textContent).toContain("Wasp");
  await act(async () => document.querySelector<HTMLButtonElement>('button[title="TECH"]')!.click());
  expect(document.body.textContent).toContain("Ghost");
  expect(document.body.textContent).not.toContain("Wasp");
});

it("marks the copy placed on defense before the planner selects an attacker", async () => {
  mocks.getPlayerRoster.mockResolvedValue([rosterEntry(7), rosterEntry(6), {
    ...rosterEntry(7),
    id: "other-champion",
    championId: 2,
    champion: wasp,
  }]);

  await renderPanel({ activeDefensePlan: { placements: [
    { defenderId: 1, playerId: player.id, starLevel: 7 },
    { defenderId: 2, playerId: "teammate", starLevel: 7 },
  ] } });

  const badges = document.querySelectorAll('[title="Placed on Defense"]');
  expect(badges).toHaveLength(1);
  expect(badges[0].closest(".rounded-md")?.textContent).toContain("Ghost7");
});

it("adds a reserved champion to the attack team without warning the planner", async () => {
  mocks.getPlayerRoster.mockResolvedValue([{ ...rosterEntry(7), reservedForAttack: true }]);
  const addChampion = vi.fn();
  await renderPanel({ onAddExtra: addChampion });

  await act(async () => document.querySelector<HTMLElement>('img[alt="Ghost"]')!.click());

  expect(addChampion).toHaveBeenCalledWith(player.id, 1, 7);
  expect(mocks.toast).not.toHaveBeenCalled();
});

it("still warns when placing an attack-reserved champion on defense", async () => {
  mocks.getPlayerRoster.mockResolvedValue([{ ...rosterEntry(7), reservedForAttack: true, preferAvoidOnAttack: true }]);
  const addChampion = vi.fn();
  await renderPanel({ planningSide: "defense", onAddExtra: addChampion });

  expect(document.querySelector('[aria-label="Prefer to avoid on attack"]')).toBeNull();
  expect(document.querySelector('[aria-label="Reserved for attack"]')).toBeTruthy();
  await act(async () => document.querySelector<HTMLElement>('img[alt="Ghost"]')!.click());

  expect(addChampion).toHaveBeenCalledWith(player.id, 1, 7);
  expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Reserved for attack" }));
});

it("shows a player's attack preference before assignment and still lets the planner add them", async () => {
  mocks.getPlayerRoster.mockResolvedValue([
    { ...rosterEntry(7), preferAvoidOnAttack: true },
    { ...rosterEntry(6), preferAvoidOnAttack: true },
  ]);
  const addChampion = vi.fn();
  await renderPanel({ onAddExtra: addChampion });

  const badges = document.querySelectorAll('[aria-label="Prefer to avoid on attack"]');
  expect(badges).toHaveLength(2);
  await act(async () => badges[1].closest<HTMLElement>(".rounded-md")!.click());
  expect(addChampion).toHaveBeenCalledWith(player.id, 1, 6);
});


it("ignores an earlier roster arriving after a different player is selected", async () => {
  let finish!: (rows: unknown[]) => void;
  mocks.getPlayerRoster.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await renderPanel();
  expect(document.body.textContent).toContain("Loading");
  mocks.getPlayerRoster.mockResolvedValueOnce([{
    ...rosterEntry(7), championId: wasp.id, champion: wasp,
  }]);
  await renderPanel({ initialPlayerId: "second" });
  await act(async () => finish([rosterEntry(7)]));
  expect(document.body.textContent).toContain("Wasp");
  expect(document.body.textContent).not.toContain("Ghost");
});

it("allows retry after a failed roster lookup without enabling read-only edits", async () => {
  mocks.getPlayerRoster.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([rosterEntry(7)]);
  const onAddExtra = vi.fn();
  await renderPanel({ isReadOnly: true, onAddExtra });
  const button = document.querySelector<HTMLButtonElement>('[role="status"] button')!;
  expect(button.textContent).toBe("Try again");
  await act(async () => button.click());
  expect(document.querySelector('img[alt="Ghost"]')?.closest("button")?.disabled).toBe(true);
  expect(onAddExtra).not.toHaveBeenCalled();
});

it("does not offer an already assigned attacker as an extra", async () => {
  mocks.getPlayerRoster.mockResolvedValueOnce([rosterEntry(7)]);
  await renderPanel({ onAddExtra: vi.fn(), assignedChampions: [{ playerId: player.id, championId: 1 }] });
  expect(document.querySelector('img[alt="Ghost"]')?.closest("button")?.disabled).toBe(true);
});

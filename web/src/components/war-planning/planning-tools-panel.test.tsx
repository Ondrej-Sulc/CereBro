// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Player } from "@prisma/client";
import type { getPlayerRoster } from "@/app/planning/actions";
import { RosterRank } from "@/components/comboboxes/picker-panel";
import type { WarPlannerChampion } from "@/types/champion";
import PlanningToolsPanel from "./planning-tools-panel";
import { PlayerColorProvider } from "./player-color-context";

const mocks = vi.hoisted(() => ({ getPlayerRoster: vi.fn(), getOwnersOfChampion: vi.fn(), toast: vi.fn() }));
vi.mock("@/app/planning/actions", () => ({
  getPlayerRoster: mocks.getPlayerRoster,
  getOwnersOfChampion: mocks.getOwnersOfChampion,
}));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
vi.mock(import("@/components/comboboxes/picker-panel"), async importOriginal => {
  const panel = await importOriginal();
  return { ...panel, RosterRank: vi.fn(panel.RosterRank) };
});
vi.mock("@/components/comboboxes/ChampionCombobox", () => ({
  ChampionCombobox: ({ onSelect }: { onSelect: (id: string) => void }) =>
    <button onClick={() => onSelect("1")}>Choose Ghost</button>,
}));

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
  vi.clearAllMocks();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function renderPanel(props: Partial<React.ComponentProps<typeof PlanningToolsPanel>> = {}) {
  await act(async () => root.render(
    <PlayerColorProvider players={props.players ?? [player]}>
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
  await renderPanel({ initialPlayerId: "second", players: [player, { ...player, id: "second" }] });
  await act(async () => finish([rosterEntry(7)]));
  expect(document.body.textContent).toContain("Wasp");
  expect(document.body.textContent).not.toContain("Ghost");
});

it("keeps a replacement roster current when the previous player's assignment rolls back", async () => {
  const second = { ...player, id: "second", ingameName: "Second" };
  const props = { players: [player, second], onAddExtra: vi.fn() };
  let finish!: (rows: ReturnType<typeof rosterEntry>[]) => void;
  mocks.getPlayerRoster.mockResolvedValueOnce([rosterEntry(7)])
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await renderPanel(props);
  await act(async () => document.querySelector<HTMLButtonElement>('button[title="Add Ghost"]')!.click());
  const assignedChampions = [{ playerId: player.id, championId: 1 }];
  await renderPanel({ ...props, assignedChampions });
  await renderPanel({ ...props, assignedChampions, initialPlayerId: second.id });
  expect(document.querySelector("[data-assigned]")).toBeNull();
  await act(async () => finish([{ ...rosterEntry(7), rank: 4, reservedForAttack: true }]));
  await renderPanel({ ...props, initialPlayerId: second.id, assignedChampions: [] });
  const button = document.querySelector<HTMLButtonElement>('button[title="Add Ghost"]')!;
  expect(button.textContent).toContain("7R4");
  expect(button.querySelector('[aria-label="Reserved for attack"]')).toBeTruthy();
  await act(async () => button.click());
  expect(props.onAddExtra.mock.calls).toEqual([[player.id, 1, 7], [second.id, 1, 7]]);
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

it("updates every rarity on assignment and rollback, skipping unrelated rows and ID confirmation", async () => {
  mocks.getPlayerRoster.mockResolvedValueOnce([
    rosterEntry(7), rosterEntry(6), rosterEntry(5),
    { ...rosterEntry(7), id: "wasp", championId: wasp.id, champion: wasp },
  ]);
  const onAddExtra = vi.fn();
  const extra = { id: "temp", playerId: player.id, championId: 1 };
  await renderPanel({ onAddExtra });
  vi.mocked(RosterRank).mockClear();
  await renderPanel({ onAddExtra, assignedChampions: [extra] });
  expect(RosterRank).toHaveBeenCalledTimes(3);
  expect(document.querySelectorAll('button[data-assigned=true]:disabled')).toHaveLength(3);
  expect(document.querySelector('button[title="Add Wasp"]')).toBeTruthy();

  vi.mocked(RosterRank).mockClear();
  const confirmed = { ...extra, id: "saved" };
  await renderPanel({ onAddExtra, assignedChampions: [confirmed] });
  expect(RosterRank).not.toHaveBeenCalled();
  await renderPanel({ onAddExtra, assignedChampions: [] });
  expect(RosterRank).toHaveBeenCalledTimes(3);
  expect(document.querySelectorAll('[aria-label="Assigned"]')).toHaveLength(0);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('button[title="Add Ghost"]')[1].click());
  expect(onAddExtra).toHaveBeenCalledWith(player.id, 1, 6);
});

it("uses the current callback, permissions, side and markers on an existing row", async () => {
  mocks.getPlayerRoster.mockResolvedValueOnce([{ ...rosterEntry(7), reservedForAttack: true, preferAvoidOnAttack: true }]);
  const original = vi.fn();
  const onAddExtra = vi.fn();
  await renderPanel({ onAddExtra: original });
  const button = document.querySelector<HTMLButtonElement>('button[title="Add Ghost"]')!;
  await renderPanel({ onAddExtra });
  await act(async () => button.click());
  expect(original).not.toHaveBeenCalled();
  expect(onAddExtra).toHaveBeenCalledTimes(1);
  await renderPanel({ onAddExtra, isReadOnly: true });
  expect(button.disabled).toBe(true);
  await renderPanel({});
  expect(button.disabled).toBe(true);

  await renderPanel({
    onAddExtra, planningSide: "defense", assignedChampions: [{ playerId: player.id, championId: 1 }],
    activeTag: { id: 5, name: "Tactic", category: "War" },
    activeDefensePlan: { placements: [{ defenderId: 1, playerId: player.id, starLevel: null }] },
  });
  expect(button.disabled).toBe(false);
  expect(button.querySelector('[aria-label="War tactic"]')).toBeTruthy();
  expect(button.querySelector('[aria-label="Placed on Defense"]')).toBeTruthy();
  expect(button.querySelector('[aria-label="Prefer to avoid on attack"]')).toBeNull();
  await act(async () => button.click());
  expect(onAddExtra).toHaveBeenCalledTimes(2);
  expect(mocks.toast).toHaveBeenCalledTimes(1);
});

it("updates owner colors and uses the owner for assignment and clicks", async () => {
  const owner = { ...player, id: "owner", ingameName: "Teammate", avatar: "/owner.png" };
  const { champion: rosterChampion, ...entry } = rosterEntry(6);
  const champion: WarPlannerChampion = {
    ...rosterChampion, hasPrefight: false, tags: [],
    images: {
      hero: "", full_primary: "", full_secondary: "", p_32: "", s_32: "",
      p_64: rosterChampion.portrait, s_64: "", p_128: "", s_128: "",
    },
  };
  mocks.getPlayerRoster.mockResolvedValueOnce([]);
  mocks.getOwnersOfChampion.mockResolvedValueOnce([{ ...entry, player: owner }]);
  const props = {
    players: [owner], champions: [champion], onAddExtra: vi.fn(),
    assignedChampions: [{ playerId: player.id, championId: champion.id }],
  };
  await renderPanel(props);
  const tab = document.querySelectorAll('[role="tab"]')[1];
  await act(async () => { tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
  await act(async () => document.querySelector<HTMLButtonElement>('[role="tabpanel"] button')!.click());
  const image = document.querySelector<HTMLImageElement>('img[alt="Teammate"]')!;
  const color = image.style.borderColor;
  const players = [player, owner];
  await renderPanel({ ...props, players });
  expect(image.style.borderColor).not.toBe(color);
  await act(async () => image.click());
  expect(props.onAddExtra).toHaveBeenCalledWith(owner.id, champion.id, 6);
  await renderPanel({ ...props, players, assignedChampions: [{ playerId: owner.id, championId: champion.id }] });
  expect(image.closest("button")?.disabled).toBe(true);
});

it("ignores an initial defense player from the previous battlegroup", async () => {
  const bg2 = { ...player, id: "bg2", battlegroup: 2 };
  await renderPanel({ planningSide: "defense", currentBattlegroup: 2, players: [player, bg2] });
  expect(mocks.getPlayerRoster).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Choose a player");
});

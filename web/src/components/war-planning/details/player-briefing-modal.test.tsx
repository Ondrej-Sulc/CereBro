// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PlayerBriefingModal } from "./player-briefing-modal";

const clips = vi.hoisted(() => vi.fn());
vi.mock("@/app/planning/actions", () => ({ getBriefingVideos: clips }));
vi.mock("../player-color-context", () => ({ usePlayerColor: () => ({ getPlayerColor: () => "#abcdef" }) }));
vi.mock("@/components/comboboxes/ChampionCombobox", () => ({ ChampionCombobox: () => <select /> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const silk = { id: 1, name: "Silk", class: "SCIENCE", images: {} };
const nova = { id: 2, name: "Nova", class: "COSMIC", images: {} };
const player = { id: "p", ingameName: "Tester", battlegroup: 2, roster: [] };
const attack = {
  player, id: "a", node: { nodeNumber: 7, allocations: [] }, nodeId: 107, battlegroup: 2,
  attacker: silk, attackerId: 1, defender: nova, defenderId: 2, notes: "Keep Silk for 16",
};
const props = {
  isOpen: true, player, war: { warTier: 3, mapType: "STANDARD", status: "PLANNING" },
  champions: [silk, nova], onOpenChange: vi.fn(), onRemoveExtra: vi.fn(), onAddExtra: vi.fn(),
  currentFights: [
    attack, { ...attack, id: "b", nodeId: 116, node: { nodeNumber: 16, allocations: [] } },
    { ...attack, id: "c", node: { nodeNumber: 34 }, player: null, prefightChampions: [{ ...nova, player }] },
  ],
  extraChampions: [{ id: "extra", championId: 2, battlegroup: 2, playerId: "p", champion: nova }],
} as unknown as ComponentProps<typeof PlayerBriefingModal>;

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  clips.mockReset().mockResolvedValue(new Map([["a", [{ id: "clip", season: 64, warNumber: 5, player: "Ace" }]]]));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("batches all complete attacks once across planner refreshes and preserves extra and prefight roles", async () => {
  await act(async () => root.render(<PlayerBriefingModal {...props} />));
  await act(async () => root.render(<PlayerBriefingModal {...props} currentFights={[...props.currentFights]} />));
  expect(clips).toHaveBeenCalledTimes(1);
  expect(clips).toHaveBeenCalledWith(3, [
    { id: "a", nodeId: 107, attackerId: 1, defenderId: 2 },
    { id: "b", nodeId: 116, attackerId: 1, defenderId: 2 },
  ]);
  const cards = document.querySelectorAll("article");
  expect(cards).toHaveLength(2);
  expect(cards[0].querySelector('a[href="/war-videos/clip"]')?.textContent).toContain("Ace");
  expect(cards[1].textContent).not.toContain("No videos");
  expect(cards[1].querySelector("a")).toBeNull();
  expect(document.querySelectorAll("h3")).toHaveLength(1);
  expect(document.querySelector("aside li")?.textContent).toContain("Attack · 7, 16");
  expect(document.querySelector("aside")?.textContent).toContain("Node 34");
  expect(document.querySelectorAll("aside li")).toHaveLength(2);
  const remove = document.querySelector<HTMLButtonElement>('[aria-label="Remove Nova as extra"]');
  expect(remove).not.toBeNull();
  remove!.click();
  expect(props.onRemoveExtra).toHaveBeenCalledWith("extra");
});

it("doesn't expose extra controls in read-only mode or stale videos after a change", async () => {
  await act(async () => root.render(<PlayerBriefingModal {...props} isReadOnly />));
  expect(document.querySelector("aside button, aside select")).toBeNull();
  expect(document.querySelector("article a")).not.toBeNull();
  clips.mockRejectedValueOnce(new Error("Unavailable"));
  const changed = { ...props.currentFights[0], attackerId: 2 };
  await act(async () => root.render(<PlayerBriefingModal {...props} isReadOnly currentFights={[changed]} />));
  expect(document.querySelector("article a")).toBeNull();
  expect(document.querySelector('[role="status"]')?.textContent).toContain("Videos unavailable");
  expect(document.querySelector("article")?.textContent).toContain(attack.notes);
});

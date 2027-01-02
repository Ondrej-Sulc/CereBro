// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto";
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { War } from "@prisma/client";
import type { FightWithNode, PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import type { WarFightSaveResult } from "@/app/planning/actions";
import { toChampionImages } from "@/components/planning/types";
import { useWarPlanning } from "../hooks/use-war-planning";
import NodeEditor from "./index";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/observability/client", () => ({ reportClientError: vi.fn() }));
vi.mock("@/app/planning/attempt-actions", () => ({ saveWarAttempts: vi.fn() }));
vi.mock("@/app/planning/actions", () => ({
  getWarProgress: async () => null,
  getExtraChampions: async () => [extra],
}));
vi.mock("./node-history", () => ({ NodeHistory: () => null }));
vi.mock("./active-modifiers", () => ({ ActiveModifiers: () => null }));
vi.mock("next/image", () => ({ default: () => null }));
// Replace only the menus. The real selector constructs each full prefight replacement.
vi.mock("@/components/comboboxes/ChampionCombobox", () => ({
  ChampionCombobox: ({ panel, onSelect }: { panel: { title: string }; onSelect: (id: string) => void }) =>
    <>{[1, 2, 3, 4].map(id => <button key={id} aria-label={panel.title + id} onClick={() => onSelect(String(id))}/>)}</>,
}));
vi.mock("@/components/comboboxes/PlayerCombobox", () => ({
  PlayerCombobox: ({ label, value, onSelect }: { label: string; value?: string; onSelect: (id: string) => void }) =>
    <button aria-label={label} onClick={() => onSelect("provider")}>{value}</button>,
}));

const node = { id: 104, nodeNumber: 4, allocations: [] } as unknown as FightWithNode["node"];
const war = { id: "war", warNumber: null, mapType: "STANDARD", status: "PLANNING" } as War;
const champions = ["Defender", "Attacker", "A", "B"].map((name, i) => ({
  id: i + 1, name, class: "COSMIC" as const, images: toChampionImages({}), tags: [], hasPrefight: i >= 2,
}));
const players = [{ id: "provider", ingameName: "Provider", roster: [], battlegroup: 1 }] as unknown as PlayerWithRoster[];
const extra = { id: "extra", warId: war.id, battlegroup: 1, championId: 3, playerId: "provider" };
const saved: WarFightSaveResult = { success: true, fightId: "b", convertedExtras: [] };
type Save = Parameters<typeof useWarPlanning>[0]["updateWarFight"];
const save = vi.fn<Save>();
let root: Root;
let planner: ReturnType<typeof useWarPlanning>;
let rows: FightWithNode[];

function row(id: string, notes: string) {
  return { id, warId: war.id, battlegroup: 1, nodeId: node.id, node, defenderId: 1, death: 0, notes } as FightWithNode;
}

function Planner() {
  const state = useWarPlanning({
    war, warId: war.id, champions, players, initialNodeNumber: 4, seasonBans: [], warBans: [],
    latestHistorySeason: null, updateWarFight: save, updateWarStatus: vi.fn(),
  });
  useLayoutEffect(() => { planner = state; });
  return <NodeEditor warId={war.id} battlegroup={state.currentBattlegroup} nodeId={state.selectedNodeId}
    currentFight={state.selectedFight} currentFights={state.currentFights} onSave={state.handleSaveFight}
    onClose={state.handleEditorClose} champions={champions} players={players} extraChampions={state.extraChampions}
    seasonBans={[]} warBans={[]} historyFilters={state.historyFilters} historyCache={state.historyCache}
    onHistoryFiltersChange={state.setHistoryFilters} error={state.fightsError} />;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rows = [];
  save.mockReset().mockResolvedValue(saved);
  vi.stubGlobal("fetch", async (url: string) => Response.json(url.includes("/nodes?") ? [node] : url.includes("battlegroup=1") ? rows : []));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Planner />));
  expect(planner.fightsReady).toBe(true);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function holdSave() {
  let resolve!: (value: WarFightSaveResult) => void;
  save.mockReturnValueOnce(new Promise<WarFightSaveResult>(done => { resolve = done; }));
  return async (result: WarFightSaveResult = saved) => {
    await act(async () => resolve(result));
  };
}

async function click(label: string) {
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!.click());
}

function typeNote(value: string) {
  const field = document.getElementById("notes")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function poll() {
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
}

function createdId() {
  const { warId, battlegroup, nodeId, createKey } = save.mock.calls[0][0];
  // Match the server action's ID contract independently of the browser implementation.
  return "wf_" + createHash("sha256").update(JSON.stringify([warId, battlegroup, nodeId, createKey])).digest("hex");
}

it("keeps an existing provider edit and subsequent picks on B when a poll inserts A first", async () => {
  const b = { ...row("b", "B"), prefightChampions: [{ ...champions[2], player: null }] };
  rows = [b];
  await poll();
  const provider = holdSave();
  await click("Prefight provider for A");
  rows = [row("a", "Protect A"), b];
  await poll();
  await click("Add prefight4");
  await provider();
  expect(save.mock.calls[1][0]).toMatchObject({
    id: "b", prefightUpdates: [{ championId: 3, playerId: "provider" }, { championId: 4, playerId: null }],
  });
  expect(planner.selectedFight?.id).toBe("b");
  expect(planner.currentFights[0]).toMatchObject({ id: "a", notes: "Protect A" });
});

it("recovers a lost create by its exact ID before a note flushes, including all editor fields", async () => {
  let disconnect!: (error: Error) => void;
  save.mockReturnValueOnce(new Promise((_, reject) => { disconnect = reject; }));
  await click("Choose defender1");
  const id = createdId();
  typeNote("Only B");
  rows = [row("a", "Protect A"), row(id, "")];
  await act(async () => disconnect(new Error("lost response")));
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(planner.selectedFight?.id).toBe(id);
  }, { interval: 5, timeout: 500 });
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(save.mock.calls[1][0]).toMatchObject({ id, notes: "Only B" });
  await click("Choose defender4");
  await click("Player");
  await click("Choose attacker2");
  await click("Add prefight3");
  await click("add death");
  await act(async () => planner.setActiveTab("bg2"));
  expect(save.mock.calls.slice(1).map(([patch]) => patch.id)).toEqual(Array(6).fill(id));
  expect(save.mock.calls.at(-1)![0]).toMatchObject({ id, death: 1, battlegroup: 1 });
});

it("keeps the original create key when only an independent sibling is visible during recovery", async () => {
  save.mockImplementationOnce(async () => {
    rows = [row("a", "Protect A")];
    throw new Error("lost response");
  });
  await click("Choose defender1");
  const key = save.mock.calls[0][0].createKey;
  expect(key).toBeTruthy();
  await poll();
  expect(planner.selectedFight).toBeNull();
  await click("Choose defender1");
  expect(save.mock.calls[1][0].id).toBeUndefined();
  expect(save.mock.calls[1][0].createKey).toBe(key);
});

it("preserves a note when the sibling arrives first and only the keyed retry confirms B", async () => {
  let disconnect!: (error: Error) => void;
  save.mockReturnValueOnce(new Promise((_, reject) => { disconnect = reject; }));
  await click("Choose defender1");
  typeNote("Only B");
  const id = createdId();
  rows = [row("a", "Protect A")];
  await act(async () => disconnect(new Error("lost response")));
  save.mockImplementationOnce(async () => {
    rows.push(row(id, "Previous"));
    return { success: true, fightId: id, convertedExtras: [], replayed: true };
  });
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
  expect(save.mock.calls[2][0]).toMatchObject({ id, notes: "Only B" });
  expect(planner.selectedFight?.id).toBe(id);
});

it("keeps edits already queued when the original create loses its response", async () => {
  let disconnect!: (error: Error) => void;
  save.mockReturnValueOnce(new Promise((_, reject) => { disconnect = reject; }));
  await click("Choose defender1");
  const id = createdId();
  await click("Choose attacker2");
  typeNote("Apply both edits to B");
  await act(async () => planner.setActiveTab("bg2"));
  expect(save).toHaveBeenCalledTimes(1);
  save.mockResolvedValueOnce({ success: true, fightId: id, convertedExtras: [], replayed: true });
  await act(async () => disconnect(new Error("lost response")));
  expect(save.mock.calls[1]?.[0]).toEqual(save.mock.calls[0][0]);
  expect(save.mock.calls.slice(2).map(([patch]) => patch)).toEqual([
    expect.objectContaining({ id, battlegroup: 1, attackerId: 2 }),
    expect.objectContaining({ id, battlegroup: 1, notes: "Apply both edits to B" }),
  ]);
  expect(planner.currentFights).toEqual([]);
});

it("stops after one automatic retry if the connection stays down", async () => {
  let disconnect!: (error: Error) => void;
  save.mockReturnValueOnce(new Promise((_, reject) => { disconnect = reject; }))
    .mockRejectedValueOnce(new Error("still offline"));
  await click("Choose defender1");
  await click("Choose attacker2");
  await act(async () => disconnect(new Error("lost response")));
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
  expect(planner.fightsError).toContain("couldn't confirm");
  expect(planner.selectedFight).toBeNull();
});

it("saves later edits against the committed replay even after leaving its BG", async () => {
  save.mockRejectedValueOnce(new Error("lost connection"));
  await click("Choose defender1");
  const retry = holdSave();
  await click("Choose defender1");
  await click("Choose attacker2");
  typeNote("Use SP2");
  await act(async () => planner.setActiveTab("bg2"));
  expect(save).toHaveBeenCalledTimes(2);
  rows = [{ ...row("b", "Old"), defenderId: 4 }];
  save.mockImplementation(async patch => {
    rows = rows.map(f => f.id === patch.id ? {
      ...f, notes: patch.notes ?? f.notes, attackerId: patch.attackerId ?? f.attackerId,
    } : f);
    return saved;
  });
  await retry({ success: true, fightId: "b", convertedExtras: [], replayed: true });
  expect(save.mock.calls.slice(2).map(([patch]) => patch)).toEqual([
    expect.objectContaining({ id: "b", battlegroup: 1, attackerId: 2 }),
    expect.objectContaining({ id: "b", battlegroup: 1, notes: "Use SP2" }),
  ]);
  expect(planner.currentFights).toEqual([]);
  await act(async () => planner.setActiveTab("bg1"));
  expect(planner.selectedFight).toMatchObject({ id: "b", notes: "Use SP2", attackerId: 2, defenderId: 4 });
});

it("preserves the committed values while a replay's later edits save in order", async () => {
  save.mockRejectedValueOnce(new Error("lost connection"));
  await click("Choose defender1");
  const retry = holdSave();
  await click("Choose defender1");
  const attacker = holdSave();
  await click("Choose attacker2");
  typeNote("Use SP2");
  await act(async () => { vi.advanceTimersByTime(1000); });
  rows = [{ ...row("b", "Old"), defenderId: 4 }];
  const committed = {
    id: "b", defenderId: 4, notes: "Old", death: 0, playerId: null, attackerId: null, prefightChampions: [], masteryRequirements: [],
    createdAt: new Date(), attemptCount: 1, attemptRevision: 0, contribution: null,
  };
  await retry({ success: true, fightId: "b", convertedExtras: [], replayed: true, committed });
  expect(save).toHaveBeenCalledTimes(3);
  expect(planner.selectedFight).toMatchObject({ id: "b", defenderId: 4, attackerId: 2, notes: "Old" });
  await attacker();
  expect(planner.selectedFight).toMatchObject({ id: "b", defenderId: 4, attackerId: 2, notes: "Use SP2" });
  expect(save.mock.calls[3][0]).toMatchObject({ id: "b", notes: "Use SP2" });
});

it("retains a pending provider when a second prefight is added during creation", async () => {
  const create = holdSave();
  const firstPrefight = holdSave();
  await click("Choose defender1");
  await click("Add prefight3");
  await click("Prefight provider for A");
  expect(planner.extraChampions).toHaveLength(1);
  rows = [row("b", "")];
  await create();
  await click("Add prefight4");
  const provider = { championId: 3, playerId: "provider" };
  save.mockResolvedValueOnce({ success: true, fightId: "b", convertedExtras: [provider] });
  await firstPrefight();
  expect(save.mock.calls.at(-1)![0].prefightUpdates).toEqual([provider, { championId: 4, playerId: null }]);
  expect(planner.extraChampions).toEqual([]);
  expect(planner.selectedFight?.prefightChampions?.[0].player?.id).toBe("provider");
});

it.each(["before", "after"])("keeps a pending note on its own fight when a sibling polls %s create resolves", async when => {
  const create = holdSave();
  await click("Choose defender1");
  if (when === "before") typeNote("Only B");
  rows = [row("a", "Protect A"), row("b", "")];
  if (when === "after") {
    rows = [row("b", "")];
    await create();
    typeNote("Only B");
    rows.unshift(row("a", "Protect A"));
  }
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(planner.currentFights.map(f => f.id)).toEqual(["a", "b"]);
  expect(save).toHaveBeenCalledOnce();
  await act(async () => planner.setActiveTab("bg2"));
  if (when === "before") await create();
  expect(save.mock.calls.slice(1).map(([patch]) => [patch.id, patch.notes, patch.battlegroup])).toEqual([["b", "Only B", 1]]);
});

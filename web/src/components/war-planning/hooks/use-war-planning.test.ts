import { act, createElement, useLayoutEffect } from "react";
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";
import { WarMapType, WarResult, WarStatus, type War } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import { getExtraChampions, getWarProgress, type ExtraChampion, type WarProgress } from "@/app/planning/actions";
import { reportClientError } from "@/lib/observability/client";
import { useWarPlanning } from "./use-war-planning";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/planning/actions", () => ({
  getActiveTactic: vi.fn().mockResolvedValue(null),
  getExtraChampions: vi.fn(),
  getWarProgress: vi.fn(),
}));
vi.mock("@/lib/observability/client", () => ({ reportClientError: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const node = { id: 104, nodeNumber: 4, allocations: [] } as unknown as FightWithNode["node"];
function fight(id: string, battlegroup: number): FightWithNode {
  return { id, warId: "war-1", battlegroup, nodeId: node.id, node, death: 3, player: null, attacker: null, defender: null } as FightWithNode;
}
function extras(battlegroup: number): ExtraChampion[] {
  return [{ id: `extra-${battlegroup}`, warId: "war-1", battlegroup }] as ExtraChampion[];
}
function progress(marker: number): WarProgress {
  return { marker } as unknown as WarProgress;
}
const response = (fights: FightWithNode[]) => new Response(JSON.stringify(fights));
type PendingRequest = {
  battlegroup: number;
  warId: string;
  validator: string | null;
  result: ReturnType<typeof deferred<Response>>;
};

let requests: PendingRequest[];
let current: ReturnType<typeof useWarPlanning>;
let root: ReturnType<typeof KonvaRenderer.createContainer>;
let props: Parameters<typeof useWarPlanning>[0];

// The app's installed renderer runs real React hooks/effects without a DOM or
// additional test dependencies. This probe creates no canvas/host elements.
function Probe() {
  const state = useWarPlanning(props);
  useLayoutEffect(() => { current = state; });
  return null;
}
async function render() {
  await act(async () => { KonvaRenderer.updateContainer(createElement(Probe), root, null); });
}
async function switchBg(battlegroup: number) {
  await act(async () => { current.setActiveTab(`bg${battlegroup}`); });
}
async function settle(request: PendingRequest, fights: FightWithNode[] = []) {
  await act(async () => { request.result.resolve(response(fights)); });
}
async function snapshot(request: PendingRequest, tag: string, fights?: FightWithNode[]) {
  const headers = { ETag: tag };
  await act(async () => {
    request.result.resolve(fights ? new Response(JSON.stringify(fights), { headers }) : new Response(null, { status: 304, headers }));
  });
}
async function fail(request: PendingRequest, message = "Load failed") {
  await act(async () => { request.result.reject(new Error(message)); });
}
async function poll() {
  await act(async () => { vi.advanceTimersByTime(5000); });
  return requests.at(-1)!;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  requests = [];
  vi.mocked(getExtraChampions).mockImplementation(async (_warId, bg) => extras(bg));
  vi.mocked(getWarProgress).mockResolvedValue(progress(1));
  vi.stubGlobal("fetch", vi.fn((url: string, options?: RequestInit) => {
    if (url.startsWith("/api/war-planning/nodes?")) return Promise.resolve(new Response(JSON.stringify([node])));
    const query = new URL(url, "http://localhost").searchParams;
    const validator = new Headers(options?.headers).get("If-None-Match");
    const request = { battlegroup: Number(query.get("battlegroup")), warId: query.get("warId")!, validator, result: deferred<Response>() };
    requests.push(request);
    return request.result.promise;
  }));
  props = {
    war: { id: "war-1", mapType: WarMapType.STANDARD, status: WarStatus.PLANNING, result: WarResult.WIN, enemyDeaths: 5 } as War,
    warId: "war-1", champions: [], players: [], seasonBans: [], warBans: [], latestHistorySeason: 60,
    updateWarFight: vi.fn().mockResolvedValue({ success: true }),
    updateWarStatus: vi.fn().mockResolvedValue({ success: true }),
  };
  const onError = (error: unknown) => { throw error; };
  root = KonvaRenderer.createContainer({}, 1, null, false, null, "", onError, onError, onError, () => {}, null);
});

afterEach(async () => {
  await act(async () => { KonvaRenderer.updateContainer(null, root, null); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("war planning fight availability", () => {
  it("preserves a note saved after an unchanged poll started, then accepts the next fresh snapshot", async () => {
    await render();
    const original = fight("bg1", 1);
    await snapshot(requests[0], '"first"', [original]);
    const stale = await poll();
    await act(async () => current.handleSaveFight({ id: original.id, notes: "Use SP2" }));
    await snapshot(stale, '"first"');
    expect(current.currentFights[0].notes).toBe("Use SP2");
    await snapshot(await poll(), '"updated"', [{ ...original, notes: "Changed by teammate" }]);
    expect(current.currentFights[0].notes).toBe("Changed by teammate");
  });

  it("pauses all three recurring requests while hidden and refreshes immediately on return", async () => {
    await render();
    await snapshot(requests[0], '"first"', []);
    await act(async () => {
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(60_000);
    });
    expect(requests).toHaveLength(1);
    expect(getExtraChampions).toHaveBeenCalledOnce();
    expect(getWarProgress).toHaveBeenCalledOnce();
    await act(async () => {
      Object.assign(document, { hidden: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(requests).toHaveLength(2);
    expect(requests[1].validator).toBe('"first"');
    await snapshot(requests[1], '"second"', [fight("new", 1)]);
    expect(current.currentFights[0].id).toBe("new");
    await poll();
    expect(requests).toHaveLength(3);
    expect(requests[2].validator).toBe('"second"');
  });

  it("keeps a 304 tied to the requested snapshot and still updates extras and progress", async () => {
    await render();
    expect(requests[0].validator).toBeNull();
    await snapshot(requests[0], '"first"', [fight("original", 1)]);
    const older = await poll();
    vi.mocked(getExtraChampions).mockResolvedValueOnce([]);
    vi.mocked(getWarProgress).mockResolvedValueOnce(progress(7));
    const newer = await poll();
    expect(newer.validator).toBe('"first"');
    await snapshot(older, '"second"', [fight("temporary", 1)]);
    await snapshot(newer, '"first"');
    expect(current.currentFights[0].id).toBe("original");
    expect(current.warProgress).toEqual(progress(7));
    expect(current.extraChampions).toEqual([]);
    expect((await poll()).validator).toBe('"first"');
    await switchBg(2);
    expect(requests.at(-1)!.validator).toBeNull();
    await snapshot(requests.at(-1)!, '"bg2"', []);
    await act(async () => current.refreshFights());
    expect(requests.at(-1)!.validator).toBeNull();
  });

  it("reconciles an unchanged server snapshot after the optimistic save finishes", async () => {
    await render();
    await snapshot(requests[0], '"first"', [fight("bg1", 1)]);
    const save = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    await act(async () => { saving = current.handleSaveFight({ id: "bg1", death: 8 }); });
    await snapshot(await poll(), '"first"');
    expect(current.currentFights[0].death).toBe(8);
    await act(async () => { save.resolve({ success: true }); await saving; });
    // The server can normalize or undo an edit, so unchanged doesn't imply the local UI is current.
    await snapshot(await poll(), '"first"');
    expect(current.currentFights[0].death).toBe(3);
    expect(reportClientError).not.toHaveBeenCalled();
  });

  it("refreshes the selected battlegroup after importing defenders and ignores an older poll", async () => {
    await render();
    await settle(requests[0]);
    await switchBg(2);
    await settle(requests.at(-1)!);
    const obsolete = await poll();

    await act(async () => current.refreshFights());
    const refresh = requests.at(-1)!;
    expect(refresh).not.toBe(obsolete);
    expect(refresh.battlegroup).toBe(2);
    await settle(refresh, [{ ...fight("imported", 2), defenderId: 54 }]);
    await settle(obsolete, [fight("older", 2)]);
    expect(current.currentFights.map(row => [row.id, row.defenderId])).toEqual([["imported", 54]]);
  });

  it("distinguishes an initial empty BG from an uncompleted load", async () => {
    await render();
    expect(current.loadingFights).toBe(true);
    expect(current.deathSummaryLoading).toBe(true);
    expect(current.deathSummaryError).toBeNull();
    expect(current.loadedFightsContext).toBeNull();
    await settle(requests[0]);
    expect(current.loadingFights).toBe(false);
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 1 });
    expect(current.currentFights).toEqual([]);
    expect(current.fightsError).toBeNull();
  });

  it.each(["initial", "poll"])("ignores a late %s success after switching to an empty BG", async source => {
    if (source === "initial") vi.mocked(getWarProgress).mockResolvedValueOnce(progress(99));
    await render();
    let obsolete = requests[0];
    if (source === "poll") {
      await settle(obsolete, [fight("bg1", 1)]);
      vi.mocked(getWarProgress).mockResolvedValueOnce(progress(99));
      obsolete = await poll();
    }
    await switchBg(2);
    expect(current.deathSummaryLoading).toBe(true);
    await settle(requests.at(-1)!);
    const acceptedProgress = current.warProgress;
    await settle(obsolete, [fight("obsolete-bg1", 1)]);
    expect(current.currentFights).toEqual([]);
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 2 });
    expect(current.extraChampions).toEqual(extras(2));
    expect(current.warProgress).toEqual(acceptedProgress);
    expect(current.loadingFights).toBe(false);
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
    expect(current.fightsError).toBeNull();
  });

  it("ignores an obsolete initial error and finally while the new BG is loading", async () => {
    await render();
    const obsolete = requests[0];
    await switchBg(2);
    await fail(obsolete, "Obsolete BG1 error");
    expect(current.loadingFights).toBe(true);
    expect(current.deathSummaryLoading).toBe(true);
    expect(current.deathSummaryError).toBeNull();
    expect(current.fightsError).toBeNull();
    expect(reportClientError).not.toHaveBeenCalled();
    await settle(requests.at(-1)!);
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 2 });
  });

  it("ignores an obsolete initial error after the new BG succeeds", async () => {
    await render();
    const obsolete = requests[0];
    await switchBg(2);
    await settle(requests.at(-1)!, [fight("bg2", 2)]);
    await fail(obsolete);
    expect(current.fightsError).toBeNull();
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.currentFights.map(f => f.id)).toEqual(["bg2"]);
    expect(current.loadingFights).toBe(false);
  });

  it("recovers a failed initial load when an accepted poll succeeds with an empty BG", async () => {
    await render();
    await fail(requests[0]);
    expect(current.fightsError).toBe("Load failed");
    expect(current.deathSummaryError).toBe("Load failed");
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.loadedFightsContext).toBeNull();
    await settle(await poll());
    expect(current.fightsError).toBeNull();
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.loadingFights).toBe(false);
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 1 });
    expect(current.currentFights).toEqual([]);
  });

  it.each(["initial", "poll"])("invalidates the old BG1 %s even after BG1 -> BG2 -> BG1", async source => {
    await render();
    let obsolete = requests[0];
    if (source === "poll") {
      await settle(obsolete, [fight("first-bg1", 1)]);
      obsolete = await poll();
    }
    await switchBg(2);
    await settle(requests.at(-1)!);
    await switchBg(1);
    expect(current.loadingFights).toBe(true);
    expect(current.deathSummaryLoading).toBe(true);
    await settle(requests.at(-1)!, [fight("new-bg1", 1)]);
    await settle(obsolete, [fight("obsolete-bg1", 1)]);
    expect(current.currentFights.map(f => f.id)).toEqual(["new-bg1"]);
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 1 });
  });

  it.each(["save", "status"])("preserves a %s mutation error across a successful poll", async mutation => {
    await render();
    await settle(requests[0], [fight("bg1", 1)]);
    await act(async () => {
      if (mutation === "save") {
        vi.mocked(props.updateWarFight).mockResolvedValueOnce({ success: false, error: "Mutation failed" });
        await current.handleSaveFight({ id: "bg1", death: 4 });
      } else {
        vi.mocked(props.updateWarStatus).mockResolvedValueOnce({ success: false, error: "Mutation failed" });
        await current.handleToggleStatus();
      }
    });
    expect(current.fightsError).toBe("Mutation failed");
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(false);
    await settle(await poll(), [fight("bg1-refreshed", 1)]);
    expect(current.fightsError).toBe("Mutation failed");
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.currentFights.map(f => f.id)).toEqual(["bg1-refreshed"]);
  });

  it.each(["before writing", "after writing"])("keeps a fight save unconfirmed when the call throws %s", async when => {
    await render();
    const original = { ...fight("bg1", 1), notes: "Original" };
    await settle(requests[0], [original]);
    const error = new Error("Load failed");
    vi.mocked(props.updateWarFight).mockRejectedValueOnce(error);
    await act(async () => current.handleSaveFight({ id: original.id, notes: "Changed" }));

    const message = "We couldn't confirm the save. Check the latest fight details before trying again.";
    expect(current.fightsError).toBe(message);
    expect(current.currentFights[0].notes).toBe("Original");
    expect(reportClientError).toHaveBeenCalledWith("war_planning_save_fight", error, expect.any(Object));

    const notes = when === "after writing" ? "Changed" : "Original";
    await settle(await poll(), [{ ...original, notes }]);
    expect(current.currentFights[0].notes).toBe(notes);
    expect(current.fightsError).toBe(message);
    expect(props.updateWarFight).toHaveBeenCalledTimes(1);
  });

  it.each(["initial", "poll"])("invalidates a %s response while its JSON body is still pending", async source => {
    await render();
    let obsolete = requests[0];
    if (source === "poll") {
      await settle(obsolete, [fight("bg1", 1)]);
      obsolete = await poll();
    }
    const body = deferred<FightWithNode[]>();
    const json = vi.fn(() => body.promise);
    await act(async () => { obsolete.result.resolve({ ok: true, json } as unknown as Response); });
    expect(json).toHaveBeenCalledOnce();
    await switchBg(2);
    await settle(requests.at(-1)!);
    await act(async () => { body.resolve([fight("obsolete-bg1", 1)]); });
    expect(current.currentFights).toEqual([]);
    expect(current.extraChampions).toEqual(extras(2));
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 2 });
  });

  it("ignores an obsolete poll rejection without reporting an active BG failure", async () => {
    await render();
    await settle(requests[0]);
    const obsolete = await poll();
    await switchBg(2);
    await settle(requests.at(-1)!);
    await fail(obsolete);
    expect(reportClientError).not.toHaveBeenCalled();
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
    expect(current.loadedFightsContext).toEqual({ warId: "war-1", battlegroup: 2 });
  });

  it.each(["success", "error"])("keeps an accepted poll when the initial request finishes later with %s", async outcome => {
    await render();
    const initial = requests[0];
    await settle(await poll(), [fight("accepted-poll", 1)]);
    expect(current.loadingFights).toBe(false);
    expect(current.deathSummaryLoading).toBe(false);
    if (outcome === "success") await settle(initial, [fight("old-initial", 1)]);
    else await fail(initial);
    expect(current.currentFights.map(f => f.id)).toEqual(["accepted-poll"]);
    expect(current.fightsError).toBeNull();
    expect(current.deathSummaryError).toBeNull();
    expect(reportClientError).not.toHaveBeenCalled();
  });

  it("keeps the newer accepted poll when polls resolve out of order", async () => {
    await render();
    await settle(requests[0]);
    const older = await poll();
    const newer = await poll();
    await settle(newer, [fight("newer", 1)]);
    await settle(older, [fight("older", 1)]);
    expect(current.currentFights.map(f => f.id)).toEqual(["newer"]);
    expect(current.deathSummaryLoading).toBe(false);
  });

  it("keeps a load failure through failed polling, then clears it for the next BG", async () => {
    await render();
    await fail(requests[0]);
    const failedPoll = await poll();
    await act(async () => { failedPoll.result.resolve(new Response(null, { status: 503 })); });
    expect(current.deathSummaryError).toBe("Load failed");
    expect(current.deathSummaryLoading).toBe(false);
    await switchBg(2);
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(true);
    await settle(requests.at(-1)!);
    expect(current.deathSummaryLoading).toBe(false);
    expect(current.deathSummaryError).toBeNull();
  });

  it("recovers the load error without clearing a subsequent mutation failure", async () => {
    await render();
    await fail(requests[0]);
    await act(async () => {
      vi.mocked(props.updateWarStatus).mockResolvedValueOnce({ success: false, error: "Status failed" });
      await current.handleToggleStatus();
    });
    expect(current.fightsError).toBe("Status failed");
    expect(current.deathSummaryError).toBe("Load failed");
    await settle(await poll());
    expect(current.fightsError).toBe("Status failed");
    expect(current.deathSummaryError).toBeNull();
    expect(current.deathSummaryLoading).toBe(false);
  });

  it("ignores a stale poll that finishes after the note was saved, then accepts new edits", async () => {
    await render();
    const original = fight("bg1", 1);
    await settle(requests[0], [original]);
    const stale = await poll();
    await act(async () => current.handleSaveFight({ id: original.id, notes: "Bring a bleed counter" }));
    await settle(stale, [original, { ...fight("other", 1), nodeId: 5, node: { ...node, id: 5, nodeNumber: 5 } }]);
    expect(current.currentFights).toHaveLength(2);
    expect(current.currentFights[0].notes).toBe("Bring a bleed counter");
    await settle(await poll(), [{ ...original, notes: "Updated by teammate" }]);
    expect(current.currentFights[0].notes).toBe("Updated by teammate");
  });

  it("protects the latest note until all overlapping saves for the fight finish", async () => {
    await render();
    const original = fight("bg1", 1);
    await settle(requests[0], [original]);
    const first = deferred<{ success: boolean }>();
    const second = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await act(async () => { void current.handleSaveFight({ id: original.id, death: 4 }); });
    await act(async () => { void current.handleSaveFight({ id: original.id, notes: "Use SP2" }); });
    await act(async () => first.resolve({ success: true }));
    await settle(await poll(), [{ ...original, death: 4 }]);
    expect(current.currentFights[0].notes).toBe("Use SP2");
    await act(async () => second.resolve({ success: true }));
  });

  it("does not roll back a newer note when an earlier edit fails", async () => {
    await render();
    const original = fight("bg1", 1);
    await settle(requests[0], [original]);
    const save = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(save.promise);
    await act(async () => { void current.handleSaveFight({ id: original.id, death: 4 }); });
    await act(async () => current.handleSaveFight({ id: original.id, notes: "Use SP2" }));
    await act(async () => save.resolve({ success: false }));
    expect(current.currentFights[0]).toMatchObject({ death: original.death, notes: "Use SP2" });
  });

  it("shows new mastery rules immediately and restores them on a failed clear", async () => {
    await render();
    const original = fight("bg1", 1);
    await settle(requests[0], [original]);
    const masteryRequirements = [{ id: "recoil", rank: 0, mode: "disabled" }];
    await act(async () => current.handleSaveFight({ id: original.id, masteryRequirements }));
    expect(current.currentFights[0].masteryRequirements).toEqual(masteryRequirements);
    vi.mocked(props.updateWarFight).mockResolvedValueOnce({ success: false });
    await act(async () => current.handleSaveFight({ id: original.id, masteryRequirements: [] }));
    expect(current.currentFights[0].masteryRequirements).toEqual(masteryRequirements);
  });

  it("only creates on a confirmed empty node and uses the database node ID", async () => {
    await render();
    const edit = { warId: "war-1", battlegroup: 1, nodeId: 4, notes: "Use SP2" };
    await act(async () => current.handleSaveFight(edit));
    expect(props.updateWarFight).not.toHaveBeenCalled();
    await settle(requests[0]);
    await act(async () => current.handleSaveFight(edit));
    expect(props.updateWarFight).toHaveBeenCalledExactlyOnceWith({ ...edit, nodeId: 104 });
  });

  it("requests a fresh fight ID immediately when adding the first rule on an empty node", async () => {
    await render();
    await settle(requests[0]);
    const masteryRequirements = [{ id: "recoil", mode: "disabled" as const, rank: 0 }];
    await act(async () => current.handleSaveFight({ warId: "war-1", battlegroup: 1, nodeId: 4, masteryRequirements }));
    expect(requests).toHaveLength(2);
    await settle(requests[1], [{ ...fight("created", 1), masteryRequirements }]);
    expect(current.currentFights[0]).toMatchObject({ id: "created", masteryRequirements });
  });

  it("resolves an ID-less edit to the loaded fight instead of creating a duplicate", async () => {
    await render();
    await settle(requests[0], [fight("existing", 1)]);
    const edit = { warId: "war-1", battlegroup: 1, nodeId: 4, notes: "Use SP2" };
    await act(async () => current.handleSaveFight(edit));
    expect(props.updateWarFight).toHaveBeenCalledExactlyOnceWith({ ...edit, id: "existing", nodeId: 104 });
    expect(current.currentFights[0].notes).toBe("Use SP2");
  });

  it("does not select the previous battlegroup's fight while loading the same node", async () => {
    props.initialNodeNumber = 4;
    await render();
    await settle(requests[0], [fight("first", 1)]);
    expect(current.selectedFight?.id).toBe("first");
    await switchBg(2);
    expect(current.selectedFight).toBeNull();
    expect(current.selectedNodeId).toBe(4);
    expect(current.currentFights).toEqual([]);
    expect(current.extraChampions).toEqual([]);
    await settle(requests.at(-1)!, [fight("second", 2)]);
    expect(current.selectedFight?.id).toBe("second");
    expect(current.extraChampions).toEqual(extras(2));
  });

  it.each([
    { firstOk: false, secondOk: false, reverse: false, expected: "Original" },
    { firstOk: false, secondOk: false, reverse: true, expected: "Original" },
    { firstOk: true, secondOk: false, reverse: false, expected: "A" },
    { firstOk: false, secondOk: true, reverse: true, expected: "B" },
  ])("replays overlapping note saves in edit order %o", async ({ firstOk, secondOk, reverse, expected }) => {
    await render();
    const original = { ...fight("bg1", 1), notes: "Original" };
    await settle(requests[0], [original]);
    const first = deferred<{ success: boolean }>();
    const second = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await act(async () => { void current.handleSaveFight({ id: original.id, notes: "A" }); });
    await act(async () => { void current.handleSaveFight({ id: original.id, notes: "B" }); });
    const finishA = () => first.resolve({ success: firstOk });
    const finishB = () => second.resolve({ success: secondOk });
    await act(async () => (reverse ? finishB() : finishA()));
    expect(current.currentFights[0].notes).toBe(reverse && !secondOk ? "A" : "B");
    await act(async () => (reverse ? finishA() : finishB()));
    expect(current.currentFights[0].notes).toBe(expected);
  });

  it("keeps optimistic fight changes while a save is pending during a poll", async () => {
    await render();
    await settle(requests[0], [fight("bg1", 1)]);
    const save = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    await act(async () => { saving = current.handleSaveFight({ id: "bg1", death: 8 }); });
    await settle(await poll(), [fight("bg1", 1)]);
    expect(current.currentFights[0].death).toBe(8);
    await act(async () => { save.resolve({ success: true }); await saving; });
    await settle(await poll(), [{ ...fight("bg1", 1), death: 8 }]);
    expect(current.currentFights[0].death).toBe(8);
    expect(current.fightsError).toBeNull();
  });

  it("applies imported defenders without replacing a pending edit during refresh", async () => {
    await render();
    await settle(requests[0], [fight("bg1", 1)]);
    await act(async () => current.refreshFights());
    const refresh = requests.at(-1)!;

    const save = deferred<{ success: boolean }>();
    vi.mocked(props.updateWarFight).mockReturnValueOnce(save.promise);
    let saving!: Promise<void>;
    await act(async () => { saving = current.handleSaveFight({ id: "bg1", death: 8 }); });

    await settle(refresh, [
      fight("bg1", 1),
      { ...fight("imported", 1), nodeId: 5, node: { ...node, id: 5, nodeNumber: 5 }, defenderId: 54 },
    ]);
    expect(current.currentFights.map(row => [row.id, row.death, row.defenderId])).toEqual([
      ["bg1", 8, undefined],
      ["imported", 3, 54],
    ]);
    await act(async () => { save.resolve({ success: true }); await saving; });
  });
});

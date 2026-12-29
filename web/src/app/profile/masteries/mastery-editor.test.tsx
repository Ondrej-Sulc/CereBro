// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CATALOG_VERSION } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { MasteryEditor } from "./mastery-editor";
import { captureClientEvent } from "@/lib/observability/client";

vi.mock("@/lib/observability/client", () => ({ captureClientEvent: vi.fn() }));

let root: Root;
let container: HTMLDivElement;
const preset: MasteryPreset = {
  id: "p1", slot: 1, isDefense: false, name: "Questing", ranks: { strength: 1, courage: 0, pierce: 2 },
  revision: 3, updatedAt: "2026-01-03T00:00:00Z", catalogVersion: CATALOG_VERSION,
};

beforeEach(() => {
  vi.mocked(captureClientEvent).mockReset();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(async () => {
  await act(async () => root.unmount());
  localStorage.clear();
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(initialPresets: MasteryPreset[] = [preset], playerId = "active") {
  await act(async () => root.render(<MasteryEditor playerId={playerId} playerName="Test profile"
    initialPresets={initialPresets}
    renderImport={({ apply, slot }) => <>
      <button onClick={() => apply({ strength: 0, vitality: 3 }, slot)}>Import reviewed</button>
      <button onClick={() => apply({ strength: 3 }, 2, false)}>Import into 2</button>
      <button onClick={() => apply({ strength: 4 }, 3, true)}>Import into 3</button>
    </>} />));
}
function button(name: string) {
  const match = [...(document.querySelector('[role="dialog"]') ?? container).querySelectorAll("button")].find(el =>
    el.getAttribute("aria-label") === name || el.textContent?.trim().startsWith(name));
  if (!match) throw new Error("Missing button " + name);
  return match;
}
async function click(name: string) {
  await act(async () => button(name).click());
}
async function menuAction(name: string) {
  await act(async () => {
    button("Setup actions").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el => el.textContent?.trim() === name);
  if (!item) throw new Error("Missing action " + name);
  await act(async () => item.click());
}
function field(name: string) {
  const el = (document.querySelector('[role="dialog"]') ?? container).querySelector<HTMLInputElement | HTMLSelectElement>('[aria-label="' + name + '"]');
  if (!el) throw new Error("Missing field " + name);
  return el;
}
async function edit(name: string, value: string) {
  const el = field(name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLInputElement ? "input" : "change", { bubbles: true }));
  });
}
function request(index = 0) {
  const [url, init] = vi.mocked(fetch).mock.calls[index];
  expect(url).toBe("/api/profile/masteries");
  return { method: init?.method, body: JSON.parse(String(init?.body)) };
}

async function respondToRefund(text: string) {
  const action = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
    .find(el => el.textContent === text);
  if (!action) throw new Error("Missing refund action " + text);
  await act(async () => action.click());
}

it("previews the complete refund, cancels cleanly and can undo the entire cascade", async () => {
  await render([{ ...preset, ranks: {
    strength: 1, "greater-strength": 1, courage: 3, pierce: 2, "lesser-precision": 1, precision: 5, "lesser-cruelty": 2,
  } }]);
  await click("Pierce · 2/3");
  await click("Decrease Pierce");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(field("Pierce rank").value).toBe("1");
  await click("Decrease Pierce");
  const prompt = document.querySelector('[role="alertdialog"]')!;
  expect(prompt.textContent).toContain("3 dependent masteries");
  expect(prompt.querySelectorAll("li")).toHaveLength(4);
  expect(prompt.textContent).toContain("Precision");
  expect(prompt.textContent).not.toContain("Courage");
  expect(prompt.textContent).toContain("Refund 9 points");
  expect(field("Pierce rank").value).toBe("1");
  await respondToRefund("Cancel");
  expect(button("Offense").textContent).toContain("14 pts");
  await edit("Pierce rank", "0");
  await respondToRefund("Refund 9 points");
  expect(button("Offense").textContent).toContain("5 pts");
  expect(button("Precision · 0/5")).toBeDefined();
  expect(button("Courage · 3/3")).toBeDefined();
  expect(container.textContent).toContain("9 points refunded");
  await click("Undo path removal");
  expect(field("Pierce rank").value).toBe("1");
  expect(button("Precision · 5/5")).toBeDefined();
  expect(button("Offense").textContent).toContain("14 pts");
  expect(fetch).not.toHaveBeenCalled();
});

it("confirms keyboard refunds and saves only the cleared branch, leaving unknown nodes absent", async () => {
  await render();
  await act(async () => {
    button("Strength · 1/9").dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
  });
  await respondToRefund("Refund 3 points");
  expect(button("Greater Strength · Unknown")).toBeDefined();
  expect(fetch).not.toHaveBeenCalled();
  const saved = { ...preset, ranks: { strength: 0, pierce: 0, courage: 0 } };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: saved, presets: [saved] }));
  await click("Save setup");
  expect(request().body.ranks).toEqual(saved.ranks);
  expect(container.querySelector('[aria-label="Undo path removal"]')).toBeNull();
});

it("creates a sparse preset, distinguishes zero from unknown and caps rank steps", async () => {
  await render([]);
  expect(field("Strength rank").value).toBe("");
  await click("Increase Strength");
  await click("Decrease Strength");
  expect(field("Strength rank").value).toBe("0");
  expect(button("Decrease Strength").disabled).toBe(true);
  await click("Pierce · Unknown");
  await edit("Pierce rank", "3");
  expect(button("Increase Pierce").disabled).toBe(true);
  expect(button("Offense").textContent).toContain("5 pts");
  expect(container.textContent).toContain("2 prerequisites added");
  await click("Undo path allocation");
  expect(field("Pierce rank").value).toBe("");
  expect(button("Strength · 0/9")).toBeDefined();
  expect(button("Greater Strength · Unknown")).toBeDefined();
  await menuAction("Rename setup");
  await edit("Setup name", " ");
  await click("Save setup");
  expect(document.activeElement).toBe(field("Setup name"));
  expect(fetch).not.toHaveBeenCalled();
  await edit("Setup name", " Test ");
  const created = { ...preset, name: "Test", ranks: { strength: 0 } };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: created, presets: [created] }));
  await click("Save setup");
  expect(request()).toEqual({ method: "POST", body: { playerId: "active", slot: 1, isDefense: false, name: "Test", ranks: { strength: 0 } } });
  expect(button("Save setup").disabled).toBe(true);
});

it("searches across trees and applies changes without dropping hidden ranks", async () => {
  await render();
  await edit("Search all masteries", "willpower");
  await click("Willpower");
  await click("Increase Willpower");
  await click("Proficiencies");
  expect(field("Search all masteries").value).toBe("");
  await click("Defense");
  await menuAction("Set unknown Defense ranks to 0");
  expect(field("Vitality rank").value).toBe("0");
  await click("Willpower · 1/3");
  expect(field("Willpower rank").value).toBe("1");
  await menuAction("Rename setup");
  await edit("Setup name", "War");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Stale revision" }, { status: 409 }));
  await click("Save setup");
  expect(request()).toMatchObject({
    method: "PUT",
    body: { playerId: "active", id: preset.id, name: "War", revision: 3, ranks: { ...preset.ranks, willpower: 1, vitality: 0 } },
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Stale revision");
  expect(field("Setup name").value).toBe("War");
  expect(button("Save setup").disabled).toBe(false);
});

it("duplicates a preset independently and compares changes both ways", async () => {
  await render();
  await menuAction("Duplicate");
  await edit("Setup name", "Defense build");
  await click("Increase Strength");
  await click("Courage · 0/3");
  await edit("Courage rank", "");
  await menuAction("Compare setups");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(field("From setup").value).toBe(preset.id);
  expect(field("To setup").value).toBe("draft-2");
  expect(button("Changes").textContent).toBe("Changes 1");
  expect(button("All known").textContent).toBe("All known 2");
  expect(button("Missing").textContent).toBe("Missing 1");
  expect(dialog.textContent).toContain("+1");
  expect(dialog.textContent).not.toContain("Pierce");
  await click("Reverse comparison");
  expect(dialog.textContent).toContain("-1");
  await click("All known");
  expect(dialog.textContent).toContain("Pierce");
  await click("Missing");
  expect(dialog.textContent).toContain("Courage");
  expect([...dialog.querySelectorAll("td")].map(cell => cell.textContent)).toEqual(["—", "0", ""]);
  await click("Close comparison");
  const ranks = { strength: 2, pierce: 2 };
  const copy = { ...preset, slot: 2, id: "p2", name: "Defense build", ranks };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: copy, presets: [preset, copy] }));
  await click("Save setup");
  expect(request()).toEqual({ method: "POST", body: { playerId: "active", slot: 2, isDefense: false, name: "Defense build", ranks } });
  await click("Setup 1 · Questing");
  expect(field("Strength rank").value).toBe("1");
  await click("Courage · 0/3");
  expect(field("Courage rank").value).toBe("0");
});

it("keeps local drafts across setup switches and reloads without leaking to another profile", async () => {
  await render();
  await click("Increase Strength");
  await click("Setup 2 · Empty");
  await click("Increase Strength");
  await click("Decrease Strength");
  await click("Use for defense");
  await menuAction("Rename setup");
  await edit("Setup name", "Local war");
  expect(window.confirm).not.toHaveBeenCalled();
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  await render([], "second");
  expect(field("Strength rank").value).toBe("");
  expect(button("Setup 1 · Empty").getAttribute("aria-pressed")).toBe("true");
  await render();
  expect(button("Setup 2 · Local war · Defense").getAttribute("aria-pressed")).toBe("true");
  expect(field("Strength rank").value).toBe("0");
  expect(container.textContent).toContain("Draft restored");
  await click("Discard");
  await click("Setup 1 · Questing");
  expect(field("Strength rank").value).toBe("2");
  await menuAction("Discard draft");
  expect(field("Strength rank").value).toBe("1");
  await render([], "second");
  await render();
  expect(container.textContent).not.toContain("Draft restored");
  expect(fetch).not.toHaveBeenCalled();
});

it("guards against replacing a newer version and ignores replacement setups", async () => {
  await render();
  await click("Increase Strength");
  await render([], "other");
  await render([{ ...preset, revision: 4 }]);
  expect(container.textContent).toContain("saved setup changed");
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click("Save setup");
  expect(fetch).not.toHaveBeenCalled();
  await render([], "other");
  await render([{ ...preset, id: "replacement" }]);
  expect(field("Strength rank").value).toBe("1");
  expect(button("Save setup").disabled).toBe(true);
});

it("retains edits after a failed save and clears the local copy only on success", async () => {
  await render();
  await click("Increase Strength");
  vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  await click("Save setup");
  expect(captureClientEvent).not.toHaveBeenCalled();
  await render([], "other");
  await render();
  expect(field("Strength rank").value).toBe("2");
  const updated = { ...preset, ranks: { ...preset.ranks, strength: 2 }, revision: 4 };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: updated, presets: [updated] }));
  vi.mocked(captureClientEvent).mockImplementationOnce(() => { throw new Error("tracking blocked"); });
  await click("Save setup");
  expect(captureClientEvent).toHaveBeenCalledExactlyOnceWith("mastery_setup_saved", { operation: "update" });
  expect(container.textContent).not.toContain("Check your connection");
  await render([], "other");
  await render();
  expect(field("Strength rank").value).toBe("1");
  expect(button("Save setup").disabled).toBe(true);
});

it("still protects drafts on exit if browser storage is unavailable", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  await render();
  await click("Increase Strength");
  expect(container.textContent).toContain("storage unavailable");
  await click("Setup 2 · Empty");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  await click("Setup 1 · Questing");
  expect(field("Strength rank").value).toBe("2");
});

it("confirms a whole tree reset and supports undo without changing unknowns or other trees", async () => {
  await render([{ ...preset, ranks: { ...preset.ranks, vitality: 5 } }]);
  await menuAction("Reset Offense tree");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Reset Offense?");
  await respondToRefund("Cancel");
  expect(button("Save setup").disabled).toBe(true);
  await menuAction("Reset Offense tree");
  await respondToRefund("Refund 3 points");
  expect(button("Offense").textContent).toContain("0 pts");
  expect(button("Defense").textContent).toContain("5 pts");
  expect(button("Greater Strength · Unknown")).toBeDefined();
  await click("Undo tree reset");
  expect(button("Offense").textContent).toContain("3 pts");
  expect(button("Save setup").disabled).toBe(true);
});

it("keeps Undo when resetting a tree returns it to its saved zero ranks", async () => {
  await render([{ ...preset, ranks: { strength: 0 } }]);
  await click("Increase Strength");
  await menuAction("Reset Offense tree");
  await respondToRefund("Refund 1 point");
  expect(button("Save setup").disabled).toBe(true);
  await click("Undo tree reset");
  expect(field("Strength rank").value).toBe("1");
  expect(button("Save setup").disabled).toBe(false);
});

it("only credits the other setup's permanent unlocks when requested", async () => {
  await render([preset, { ...preset, slot: 2, id: "p2", ranks: { despair: 2, "deep-wounds": 1 } }]);
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Assassin ·"]')!.click());
  const plan = container.querySelector("details:has([aria-label='Target unlock rank'])")!;
  await act(async () => plan.querySelector("summary")!.click());
  expect(plan.textContent).toContain("4 Carbonadium Cores + 4 Stony Cores");
  await act(async () => plan.querySelector<HTMLInputElement>("input")!.click());
  expect(plan.textContent).toContain("Still needed");
  expect(plan.querySelector('[aria-live="polite"]')?.textContent).toBe("1 Carbonadium Core + 2 Stony Cores");
  expect(plan.querySelectorAll('[data-muted="true"]')).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("deletes only the selected preset after confirmation", async () => {
  await render([preset, { ...preset, slot: 3, id: "p2", name: "Other" }]);
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await menuAction("Delete setup");
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ok: true }));
  await menuAction("Delete setup");
  expect(request()).toEqual({ method: "DELETE", body: { id: preset.id, playerId: "active", revision: 3 } });
  expect(button("Setup 3 · Other").getAttribute("aria-pressed")).toBe("true");
  expect(button("Setup 1 · Empty")).toBeDefined();
});

it("merges only reviewed import entries and waits for an explicit save", async () => {
  await render();
  await click("Import reviewed");
  expect(fetch).not.toHaveBeenCalled();
  expect(field("Strength rank").value).toBe("0");
  await click("Pierce · 2/3");
  expect(field("Pierce rank").value).toBe("2");
  await click("Defense");
  expect(field("Vitality rank").value).toBe("3");
  expect(button("Save setup").disabled).toBe(false);
});

it("shows the game tree, live point totals and effects without spending points on selection", async () => {
  await render();
  expect(container.querySelectorAll("line[data-active]")).toHaveLength(14);
  expect(button("Offense").textContent).toContain("3 pts");
  await click("Greater Strength · Unknown");
  expect(button("Save setup").disabled).toBe(true);
  expect(container.textContent).toContain("Rank 1 preview");
  await edit("Greater Strength rank", "9");
  expect(button("Greater Strength · 9/9").getAttribute("data-state")).toBe("max");
  expect(container.querySelectorAll('line[data-active="true"]')).toHaveLength(2);
  expect(button("Offense").textContent).toContain("12 pts");
  expect(container.textContent).toContain("8% of base Attack");
  await click("Defense");
  expect(container.querySelectorAll("line[data-active]")).toHaveLength(12);
  await edit("Vitality rank", "1");
  await click("Proficiencies");
  expect(container.querySelectorAll("line[data-active]")).toHaveLength(7);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("13 / 61");
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the active mastery when zooming and supports keyboard navigation and rank entry", async () => {
  await render();
  await click("Zoom in");
  await click("Fit tree");
  async function key(name: string, value: string) {
    await act(async () => { button(name).dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true })); });
  }
  await key("Strength · 1/9", "ArrowRight");
  expect(button("Greater Strength · Unknown").getAttribute("aria-pressed")).toBe("true");
  await key("Greater Strength · Unknown", "5");
  expect(field("Greater Strength rank").value).toBe("5");
  await key("Greater Strength · 5/9", "-");
  expect(field("Greater Strength rank").value).toBe("4");
  await key("Pierce · 2/3", "3");
  expect(field("Pierce rank").value).toBe("3");
});

it("moves defense only on save and uses the previous defense setup’s refreshed revision", async () => {
  const war = { ...preset, slot: 2, id: "p2", name: "War", isDefense: true };
  await render([preset, war]);
  expect(button("Setup 2 · War · Defense")).toBeDefined();
  await click("Setup 3 · Empty");
  await click("Use for defense");
  await click("Increase Strength");
  expect(container.textContent).toContain("Saving will replace Setup 2");
  expect(fetch).not.toHaveBeenCalled();
  const defense = { ...preset, slot: 3, id: "p3", name: "Setup 3", isDefense: true, ranks: { strength: 1 } };
  const demoted = { ...war, revision: 4, isDefense: false };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: defense, presets: [preset, demoted, defense] }));
  await click("Save setup");
  expect(request()).toEqual({ method: "POST", body: { playerId: "active", slot: 3, name: "Setup 3", isDefense: true, ranks: { strength: 1 } } });
  expect(button("Setup 3 · 1 point · Defense").getAttribute("aria-pressed")).toBe("true");
  await click("Setup 2 · War");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("false");
  await menuAction("Rename setup");
  expect(document.querySelector('[role="menuitem"]')).toBeNull();
  await edit("Setup name", "Arena");
  const renamed = { ...demoted, name: "Arena", revision: 5 };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: renamed, presets: [preset, renamed, defense] }));
  await click("Save setup");
  expect(request(1)).toMatchObject({ method: "PUT", body: { id: "p2", revision: 4, isDefense: false } });
  expect(request(1).body).not.toHaveProperty("slot");
  await click("Setup 3 · 1 point · Defense");
  await click("Use for defense");
  const cleared = { ...defense, isDefense: false };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: cleared, presets: [preset, renamed, cleared] }));
  await click("Save setup");
  expect(request(2)).toMatchObject({ method: "PUT", body: { id: "p3", isDefense: false } });
  expect(button("Setup 3 · 1 point")).toBeDefined();
});

it("preserves a local draft when moving the saved AW defense marker to another slot", async () => {
  const first = { ...preset, isDefense: true };
  await render([first]);
  await click("Increase Strength");
  await click("Setup 2 · Empty");
  await click("Use for defense");
  const second = { ...preset, id: "p2", slot: 2, isDefense: true, ranks: {} };
  const demoted = { ...first, revision: first.revision + 1, isDefense: false };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: second, presets: [demoted, second] }));
  await click("Save setup");
  await render([], "other");
  await render([demoted, second]);
  expect(field("Strength rank").value).toBe("2");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("false");
  expect(container.textContent).not.toContain("saved setup changed");
  expect(button("Setup 2 · Questing · Defense")).toBeDefined();
});

it("keeps defense on the original when copying and hides Duplicate when full", async () => {
  const first = { ...preset, isDefense: true };
  const third = { ...preset, id: "p3", slot: 3 };
  await render([first, third]);
  await menuAction("Duplicate");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("false");
  expect(button("Setup 2 · Questing (copy)").getAttribute("aria-pressed")).toBe("true");
  const copy = { ...preset, id: "p2", slot: 2, name: "Questing (copy)" };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: copy, presets: [first, copy, third] }));
  await click("Save setup");
  await act(async () => {
    button("Setup actions").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(document.querySelector('[role="menu"]')?.textContent).toContain("Rename setup");
  expect(document.querySelector('[role="menu"]')?.textContent).not.toContain("Duplicate");
});

it("merges imported ranks into the detected slot, preserves skipped ranks and waits for save", async () => {
  const war = { ...preset, slot: 2, id: "p2", name: "War", isDefense: true, ranks: { vitality: 2 } };
  await render([preset, war]);
  await click("Increase Strength");
  await click("Setup 2 · War · Defense");
  await click("Defense");
  await click("Increase Vitality");
  await click("Setup 1 · Questing");
  expect(field("Strength rank").value).toBe("2");
  expect(button("Setup 2 · War · Defense")).toBeDefined();
  await click("Import into 2");
  expect(button("Setup 2 · War").getAttribute("aria-pressed")).toBe("true");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("false");
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Conflict" }, { status: 409 }));
  await click("Save setup");
  expect(request()).toEqual({ method: "PUT", body: { playerId: "active", id: "p2", revision: 3,
    name: "War", isDefense: false, ranks: { strength: 3, vitality: 3 } } });
  await click("Setup 1 · Questing");
  expect(field("Strength rank").value).toBe("2");
});

it("imports into an empty slot without carrying over the original setup", async () => {
  await render();
  await click("Import into 3");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("true");
  expect(button("Setup 3 · 4 points · Defense").getAttribute("aria-pressed")).toBe("true");
  expect(fetch).not.toHaveBeenCalled();
  await click("Import reviewed");
  expect(button("Use for defense").getAttribute("aria-checked")).toBe("true");
});

it("previews a tree threshold and checks the whole allocation without blocking a draft save", async () => {
  await render([]);
  await click("Assassin · Unknown");
  expect(container.textContent).toContain("Spend 15 more points in earlier Offense");
  expect(button("Point budget, 0 of 61 points, 61 left")).toBeDefined();
  await click("Increase Assassin");
  await click("Point budget, 3 of 61 points, 58 left, 1 warning");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Despair needs 15 points");
  expect(dialog.textContent).toContain("3 of 55 ranks recorded");
  await act(async () => dialog.querySelector<HTMLButtonElement>("button[data-tree=Offense]")!.click());
  expect(field("Despair rank").value).toBe("1");
  expect(button("Save setup").disabled).toBe(false);
  await click("Undo path allocation");
  expect(button("Point budget, 0 of 61 points, 61 left")).toBeDefined();
});

it("opens a missing prerequisite from a partial import and clears its warning after correction", async () => {
  await render([{ ...preset, ranks: { strength: 1, "greater-strength": 1 } }]);
  await click("Import reviewed");
  await click("Point budget, 4 of 61 points, 57 left, 1 warning");
  const jump = document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-tree=Offense]')!;
  expect(jump.textContent).toContain("Add a point to Strength before Greater Strength");
  await act(async () => jump.click());
  await click("Increase Strength");
  expect(button("Point budget, 5 of 61 points, 56 left")).toBeDefined();
});

it("remembers a budget across setups only for the current profile and shows a signed overage", async () => {
  await render([{ ...preset, ranks: { strength: 4 } }]);
  await click("Point budget, 4 of 61 points, 57 left");
  const limit = document.querySelector<HTMLSelectElement>('[aria-label="Available points"]')!;
  await act(async () => {
    limit.value = "3";
    limit.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(document.body.textContent).toContain("Refund 1 point to fit your budget.");
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close point budget"]')!.click());
  expect(button("Point budget, 4 of 3 points, 1 over, 1 warning")).toBeDefined();
  expect(button("Save setup").disabled).toBe(true);
  await click("Decrease Strength");
  expect(button("Point budget, 3 of 3 points, 0 left")).toBeDefined();
  await click("Setup 2");
  expect(button("Point budget, 0 of 3 points, 3 left")).toBeDefined();
  await render([], "other");
  expect(button("Point budget, 0 of 61 points, 61 left")).toBeDefined();
  await render([]);
  expect(button("Point budget, 0 of 3 points, 3 left")).toBeDefined();
  expect(fetch).not.toHaveBeenCalled();
});

it("allocates a full path from the stepper, supports undo and saves all added points", async () => {
  await render([]);
  await click("Precision · Unknown");
  await click("Increase Precision");
  await click("Increase Precision");
  expect(button("Offense").textContent).toContain("6 pts");
  expect(container.textContent).toContain("4 prerequisites added");
  expect(container.querySelectorAll('line[data-active="true"]')).toHaveLength(4);
  await click("Undo path allocation");
  expect(button("Save setup").disabled).toBe(true);
  await act(async () => {
    button("Precision · Unknown").dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true }));
  });
  const ranks = { strength: 1, "greater-strength": 1, pierce: 1, "lesser-precision": 1, precision: 3 };
  const saved = { ...preset, ranks };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: saved, presets: [saved] }));
  await click("Save setup");
  expect(request().body.ranks).toEqual(ranks);
  expect(container.querySelector('[aria-label="Undo path allocation"]')).toBeNull();
});

it("lets either side change independently without editing the selected setup", async () => {
  const second = { ...preset, slot: 2, id: "p2", name: "Normal", ranks: { strength: 4 } };
  const third = { ...preset, slot: 3, id: "p3", name: "Defense", ranks: { strength: 4 } };
  await render([preset, second, third]);
  await menuAction("Compare setups");
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("-3");
  await edit("To setup", third.id);
  expect(dialog.textContent).toContain("match");
  expect(dialog.textContent).not.toContain("Missing");
  await edit("From setup", preset.id);
  expect(dialog.textContent).toContain("+3");
  await edit("From setup", third.id);
  expect(field("To setup").value).toBe(preset.id);
  expect(dialog.textContent).toContain("-3");
  await click("Close comparison");
  expect(field("Strength rank").value).toBe("1");
  expect(button("Save setup").disabled).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});

it("compares the open draft against its own saved ranks first", async () => {
  const second = { ...preset, slot: 2, id: "p2", name: "Defense" };
  await render([preset, second]);
  await click("Setup 2");
  await click("Increase Strength");
  await menuAction("Compare setups");
  expect(field("From setup").value).toBe(second.id);
  expect(field("To setup").value).toBe("draft-2");
  await click("Close comparison");
  expect(field("Strength rank").value).toBe("2");
  expect(button("Save setup").disabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

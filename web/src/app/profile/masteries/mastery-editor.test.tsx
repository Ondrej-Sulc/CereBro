// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CATALOG_VERSION } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { MasteryEditor } from "./mastery-editor";

let root: Root;
let container: HTMLDivElement;
const preset: MasteryPreset = {
  id: "p1", name: "Questing", ranks: { strength: 1, courage: 0, pierce: 2 },
  revision: 3, updatedAt: "2026-01-03T00:00:00Z", catalogVersion: CATALOG_VERSION,
};

beforeEach(() => {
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
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(initialPresets: MasteryPreset[] = [preset], playerId = "active") {
  await act(async () => root.render(<MasteryEditor playerId={playerId} playerName="Test profile"
    initialPresets={initialPresets}
    renderImport={apply => <button onClick={() => apply({ strength: 0, vitality: 3 })}>Import reviewed</button>} />));
}
function button(name: string) {
  const match = [...container.querySelectorAll("button")].find(el =>
    el.getAttribute("aria-label") === name || el.textContent?.trim().startsWith(name));
  if (!match) throw new Error("Missing button " + name);
  return match;
}
async function click(name: string) {
  await act(async () => button(name).click());
}
async function menuAction(name: string) {
  await act(async () => {
    button("Preset actions").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el => el.textContent?.trim() === name);
  if (!item) throw new Error("Missing action " + name);
  await act(async () => item.click());
}
function field(name: string) {
  const el = container.querySelector<HTMLInputElement | HTMLSelectElement>('[aria-label="' + name + '"]');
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
  await edit("Pierce rank", "");
  await click("Save preset");
  expect(document.activeElement).toBe(field("Preset name"));
  expect(fetch).not.toHaveBeenCalled();
  await edit("Preset name", " Test ");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: { ...preset, name: "Test", ranks: { strength: 0 } } }));
  await click("Save preset");
  expect(request()).toEqual({ method: "POST", body: { playerId: "active", name: "Test", ranks: { strength: 0 } } });
  expect(button("Save preset").disabled).toBe(true);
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
  await menuAction("Rename preset");
  await edit("Preset name", "War");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Stale revision" }, { status: 409 }));
  await click("Save preset");
  expect(request()).toMatchObject({
    method: "PUT",
    body: { playerId: "active", id: preset.id, name: "War", revision: 3, ranks: { ...preset.ranks, willpower: 1, vitality: 0 } },
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Stale revision");
  expect(field("Preset name").value).toBe("War");
  expect(button("Save preset").disabled).toBe(false);
});

it("duplicates a preset independently and compares changes both ways", async () => {
  await render();
  await menuAction("Duplicate");
  await edit("Preset name", "Defense build");
  await click("Increase Strength");
  await click("Courage · 0/3");
  await edit("Courage rank", "");
  await menuAction("Compare presets");
  await edit("Compare with", preset.id);
  expect(container.textContent).toContain("1 changed · 2 comparable");
  expect(container.textContent).toContain("+1");
  expect(container.textContent).toContain("Missing ranks · 1");
  expect(container.textContent).not.toContain("Pierce");
  await click("Reverse comparison");
  expect(container.textContent).toContain("-1");
  await click("Close");
  const ranks = { strength: 2, pierce: 2 };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ preset: { ...preset, id: "p2", name: "Defense build", ranks } }));
  await click("Save preset");
  expect(request()).toEqual({ method: "POST", body: { playerId: "active", name: "Defense build", ranks } });
  await edit("Saved presets", preset.id);
  expect(field("Strength rank").value).toBe("1");
  await click("Courage · 0/3");
  expect(field("Courage rank").value).toBe("0");
});

it("protects unsaved changes and isolates a different profile", async () => {
  await render();
  await click("Increase Strength");
  vi.mocked(window.confirm).mockReturnValue(false);
  await menuAction("New preset");
  expect(field("Strength rank").value).toBe("2");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  await render([], "second");
  expect(field("Strength rank").value).toBe("");
  expect(field("Preset name").value).toBe("");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
});

it("deletes only the selected preset after confirmation", async () => {
  await render([preset, { ...preset, id: "p2", name: "Other" }]);
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await menuAction("Delete preset");
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ok: true }));
  await menuAction("Delete preset");
  expect(request()).toEqual({ method: "DELETE", body: { id: preset.id, playerId: "active", revision: 3 } });
  expect(field("Saved presets").value).toBe("p2");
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
  expect(button("Save preset").disabled).toBe(false);
});

it("shows the game tree, live point totals and effects without spending points on selection", async () => {
  await render();
  expect(container.querySelectorAll("line[data-active]")).toHaveLength(14);
  expect(button("Offense").textContent).toContain("3 pts");
  await click("Greater Strength · Unknown");
  expect(button("Save preset").disabled).toBe(true);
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
  expect(container.querySelector('[role="status"]')?.textContent).toContain("13 points");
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

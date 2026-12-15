// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseArchiveFilters } from "@/lib/war-archive-filters";
import { SearchFilters } from "./SearchFilters";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

let root: Root;
let el: HTMLDivElement;
const preview = vi.fn();
const show = (query = "") => {
  act(() => root.render(<SearchFilters filters={parseArchiveFilters(new URLSearchParams(query))}
    resultCount={4} availableSeasons={[69, 68, 67]} playerName="Tester" allianceName="A & B"
    champions={[{ id: 1, name: "Silk", class: "SCIENCE", portraitUrl: "/silk.png" }]} />));
};
const dialog = () => document.querySelector('[role="dialog"]');
const button = (label: string) => {
  const match = [...document.querySelectorAll("button")].find(b =>
    (b.getAttribute("aria-label") || b.textContent) === label);
  if (!match) throw new Error(`Missing button ${label} in ${document.body.textContent}`);
  return match;
};
const click = (label: string) => act(() => button(label).click());
function type(value: string) {
  const input = document.querySelector("input")!;
  expect(input).toBe(document.activeElement);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function pushed() {
  const href = push.mock.lastCall![0];
  return new URL(href, "https://example.test").searchParams;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  push.mockReset();
  preview.mockReset().mockResolvedValue({ ok: true, json: async () => ({ count: 1 }) });
  vi.stubGlobal("fetch", preview);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens shared links on the fights, tracks navigation and clears only the requested chip", () => {
  show("map=BIG_THING&battlegroup=2&season=69&season=68&war=0&defender=Nova&q=test");
  expect(dialog()).toBeNull();
  expect(push).not.toHaveBeenCalled();
  expect(preview).not.toHaveBeenCalled();
  expect(button("Remove Offseason")).toBeTruthy();
  click("+4 more");
  expect(button("Show fewer").getAttribute("aria-expanded")).toBe("true");
  click("Remove Season 69");
  expect(pushed().getAll("season")).toEqual(["68"]);
  expect(pushed().get("q")).toBe("test");
  expect(pushed().get("defender")).toBe("Nova");
  expect(pushed().get("map")).toBe("BIG_THING");
  show("player=Other&battlegroup=0");
  expect(button("Remove No BG")).toBeTruthy();
  expect(el.textContent).not.toContain("Offseason");
  click("Clear all");
  expect(push).toHaveBeenLastCalledWith("/war-videos", { scroll: false });
});

it("combines roles, numeric node search and Videos only without losing other filters", () => {
  show("defender=Nova&season=69&battlegroup=2");
  click("Champion or node");
  type("silk");
  click("Silk as attacker");
  expect(dialog()).toBeNull();
  expect(pushed().get("attacker")).toBe("Silk");
  expect(pushed().get("defender")).toBe("Nova");
  show(pushed().toString());
  click("Champion or node");
  type("Node #7");
  click("Node 7");
  show(pushed().toString());
  click("Videos only");
  expect(Object.fromEntries(pushed())).toEqual({
    attacker: "Silk", defender: "Nova", node: "7", battlegroup: "2", season: "69", hasVideo: "true",
  });
  show(pushed().toString());
  click("Champion or node");
  type("Silk");
  click("Silk as defender");
  expect(pushed().get("defender")).toBe("Silk");
});

it("discards drafts on close and applies several changes in one navigation with a debounced count", async () => {
  vi.useFakeTimers();
  show("node=7&battlegroup=2");
  click("Filters");
  expect(button("2").getAttribute("aria-pressed")).toBe("true");
  click("3");
  click("Close");
  expect(push).not.toHaveBeenCalled();
  click("Filters");
  expect(button("2").getAttribute("aria-pressed")).toBe("true");
  click("None");
  click("Season, war & tier");
  click("Season 69");
  click("Season 68");
  click("Player & alliance");
  click("Me");
  click("My alliance");
  expect(push).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(350); });
  expect(preview).toHaveBeenCalledTimes(1);
  click("Show 1 fight");
  expect(dialog()).toBeNull();
  expect(push).toHaveBeenCalledTimes(1);
  expect(preview.mock.calls[0][0]).toBe(`/api/war-videos/count?${pushed()}`);
  expect(pushed().getAll("season")).toEqual(["69", "68"]);
  expect(pushed().get("battlegroup")).toBe("0");
  expect(pushed().get("player")).toBe("Tester");
  expect(pushed().get("alliance")).toBe("A & B");
  expect(pushed().get("node")).toBe("7");
});

it("keeps the matchup and video toggle on drawer reset, even if the count fails", async () => {
  vi.useFakeTimers();
  preview.mockRejectedValue(new Error("offline"));
  show("attacker=Silk&hasVideo=true&battlegroup=2&war=0&season=69&map=BIG_THING");
  click("Filters");
  click("Reset");
  await act(async () => { await vi.advanceTimersByTimeAsync(350); });
  click("Show fights");
  expect(Object.fromEntries(pushed())).toEqual({ attacker: "Silk", hasVideo: "true" });
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ArtworkBrowser } from "./artwork-browser";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
let root: Root;
let container: HTMLDivElement;
let resolveSearch: (response: Response) => void;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState(null, "", "/assets?q=Hulkbuster&source=installed&category=unclassified");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { resolveSearch = resolve; })));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("retains cold saved-URL source/category selections when their options arrive and Search is submitted", async () => {
  await act(async () => root.render(<ArtworkBrowser />));
  await act(async () => resolveSearch(Response.json({ items: [], total: 0, libraryTotal: 10049, page: 1, pageSize: 48,
    sources: ["image-cache", "installed"], categories: ["portrait", "unclassified"] })));
  expect(container.querySelector<HTMLSelectElement>('[name="source"]')?.value).toBe("installed");
  expect(container.querySelector<HTMLSelectElement>('[name="category"]')?.value).toBe("unclassified");
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const query = new URLSearchParams(window.location.search);
  expect(query.get("source")).toBe("installed"); expect(query.get("category")).toBe("unclassified");
});

it("opens the inspector with a linked accessible description and no missing-description warning", async () => {
  const asset = { id: "a".repeat(64), name: "Star", kind: "sprite", width: 40, height: 40, format: "PNG", transparent: true, aliasCount: 1 };
  window.history.replaceState(null, "", `/assets?asset=${asset.id}`);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url === "/api/game-artwork" || url.startsWith("/api/game-artwork?")
    ? { items: [asset], total: 1, libraryTotal: 10049, page: 1, pageSize: 48, sources: [], categories: [] }
    : { ...asset, bytes: 2650, pixelSha256: "b".repeat(64), blobSha256: "c".repeat(64), aliases: [] })));
  await act(async () => root.render(<ArtworkBrowser />));
  const dialog = document.querySelector('[role="dialog"]')!;
  const description = document.getElementById(dialog.getAttribute("aria-describedby")!);
  expect(description?.textContent).toContain("40");
  expect(warning.mock.calls.filter(call => String(call[0]).includes("Description"))).toEqual([]);
});

it("debounces live search, retains filters and replaces intermediate queries", async () => {
  vi.useFakeTimers();
  try {
    window.history.replaceState(null, "", "/assets?family=portraits&page=2&pageSize=8");
    await act(async () => root.render(<ArtworkBrowser />));
    const input = container.querySelector<HTMLInputElement>('[name="q"]')!;
    const type = (text: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const historySize = window.history.length;
    await act(async () => { type("d"); type("do"); vi.advanceTimersByTime(250); });
    expect(window.location.search).toContain("page=2");
    await act(async () => { type("doom"); vi.advanceTimersByTime(350); });
    expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ family: "portraits", pageSize: "8", q: "doom" });
    await act(async () => root.render(<ArtworkBrowser />));
    expect(container.querySelector('[name="q"]')).toBe(input);
    await act(async () => { type("doom portrait"); vi.advanceTimersByTime(350); });
    expect(window.history.length).toBe(historySize + 1);
    expect(new URLSearchParams(location.search).get("q")).toBe("doom portrait");
  } finally { vi.useRealTimers(); }
});

it("steps through artwork without pushing another inspector history entry", async () => {
  const items = ["a", "b"].map(name => ({ id: name.repeat(64), name, kind: "sprite", width: 40, height: 40,
    format: "PNG", transparent: true, aliasCount: 1 }));
  window.history.replaceState(null, "", `/assets?q=star&asset=${items[0].id}`);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.startsWith("/api/game-artwork?")
    ? { items, total: 2, libraryTotal: 10049, page: 1, pageSize: 48, sources: [], categories: [] }
    : { ...items.find(item => url.endsWith(item.id)), bytes: 42, aliases: [] })));
  await act(async () => root.render(<ArtworkBrowser />));
  const historySize = window.history.length;
  const next = () => document.querySelector<HTMLButtonElement>('[aria-label="Next artwork"]')!;
  await act(async () => next().click());
  await act(async () => root.render(<ArtworkBrowser />));
  expect(next().disabled).toBe(true);
  expect(location.search).toBe(`?q=star&asset=${items[1].id}`);
  await act(async () => {
    document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(location.search).toBe(`?q=star&asset=${items[0].id}`);
  expect(window.history.length).toBe(historySize);
});

it("switches categories from the phone menu and clears just the active background filter", async () => {
  window.history.replaceState(null, "", "/assets?q=doom&background=transparent&page=2");
  await act(async () => root.render(<ArtworkBrowser />));
  await act(async () => resolveSearch(Response.json({
    items: [], total: 0, page: 2, libraryTotal: 10049, pageSize: 48, sources: [], categories: [],
    families: [{ id: "portraits", label: "Champions & portraits", count: 4 }],
  })));
  const menu = container.querySelector<HTMLSelectElement>('[aria-label="All artwork categories"]')!;
  await act(async () => {
    menu.value = "portraits";
    menu.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ q: "doom", family: "portraits", background: "transparent" });
  await act(async () => root.render(<ArtworkBrowser />));
  const clear = [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Remove Background"));
  await act(async () => clear!.click());
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ q: "doom", family: "portraits" });
});

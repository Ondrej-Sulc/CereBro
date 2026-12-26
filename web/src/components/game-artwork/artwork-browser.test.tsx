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
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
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
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
  const dialog = document.querySelector('[role="dialog"]')!;
  const description = document.getElementById(dialog.getAttribute("aria-describedby")!);
  expect(description?.textContent).toContain("40");
  expect(warning.mock.calls.filter(call => String(call[0]).includes("Description"))).toEqual([]);
});

it("debounces live search, retains filters and replaces intermediate queries", async () => {
  vi.useFakeTimers();
  try {
    window.history.replaceState(null, "", "/assets?family=portraits&page=2&pageSize=8");
    await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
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
    await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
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
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
  const historySize = window.history.length;
  const next = () => document.querySelector<HTMLButtonElement>('[aria-label="Next artwork"]')!;
  await act(async () => next().click());
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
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
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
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
  await act(async () => root.render(<ArtworkBrowser items={curated} admin />));
  const clear = [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Remove Background"));
  await act(async () => clear!.click());
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ q: "doom", family: "portraits" });
});

const curated = [
  { id: "c".repeat(64), name: "Doctor Doom", family: "renders", width: 256, height: 256, bytes: 42 },
  { id: "b".repeat(64), name: "Doctor Doom", family: "portraits", width: 256, height: 256, bytes: 55 },
];

it("browses curated collections and persists favorites without requesting the admin API", async () => {
  localStorage.clear();
  window.history.replaceState(null, "", "/assets");
  await act(async () => root.render(<ArtworkBrowser items={curated} />));
  expect(container.querySelector('[aria-label="Featured collections"]')).toBeTruthy();
  expect(container.querySelector('[name="source"]')).toBeNull();
  const favorite = container.querySelector<HTMLButtonElement>('[aria-label="Favorite Doctor Doom · Portraits"]')!;
  await act(async () => favorite.click());
  expect(favorite.getAttribute("aria-pressed")).toBe("true");
  window.history.replaceState(null, "", "/assets?family=saved");
  await act(async () => root.render(<ArtworkBrowser key="reopen" items={curated} />));
  expect(container.querySelectorAll('button[aria-label^="Inspect"]')).toHaveLength(1);
  expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/asset-catalog/" + curated[1].id + "/preview");
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Favorite "]')!.click());
  expect(container.textContent).toContain("No favorites yet");
  expect(fetch).not.toHaveBeenCalled();
  localStorage.clear();
});

it("sizes each catalog tile by its own artwork, including mixed orientations and small icons", async () => {
  window.history.replaceState(null, "", "/assets");
  const items = [
    { id: "1".repeat(64), family: "story", name: "Act 5 Chapter 1 · Panel 2", width: 256, height: 512, format: "JPEG", bytes: 138412 },
    { id: "2".repeat(64), family: "story", name: "Act 5 Chapter 1 · Panel 9", width: 2048, height: 1024, format: "JPEG", bytes: 1572864 },
    { id: "3".repeat(64), family: "classes", name: "Mutant", width: 45, height: 84, bytes: 2304 },
    { id: "4".repeat(64), family: "guides", name: "Tutorial", width: 256, height: 256, format: "JPEG", bytes: 31416 },
    { id: "5".repeat(64), family: "guides", name: "Tutorial 2", width: 256, height: 256, format: "JPEG", bytes: 31416 },
    { id: "6".repeat(64), family: "videos", name: "Video", width: 320, height: 180, format: "JPEG", bytes: 12345 },
  ];
  await act(async () => root.render(<ArtworkBrowser items={items} />));
  const tiles = [...container.querySelectorAll<HTMLElement>("[data-shape]")];
  expect(tiles.map(tile => tile.dataset.shape)).toEqual(["portrait", "landscape", "icon", "square", "square", "landscape"]);
  expect(tiles[1].hasAttribute("data-mobile-wide")).toBe(false);
  expect(tiles[5].hasAttribute("data-mobile-wide")).toBe(true);
  const image = tiles[0].querySelector("img")!;
  expect(image.getAttribute("loading")).toBe("lazy");
  expect(image.getAttribute("src")).toBe("/api/asset-catalog/" + items[0].id + "/original");
  expect(tiles[0].querySelector("strong")?.textContent).toBe("Panel 2");
  expect(tiles[0].querySelector("button")?.getAttribute("aria-label")).toContain("Act 5 Chapter 1 · Panel 2");
  expect(tiles[1].querySelector("img")?.getAttribute("src")).toBe("/api/asset-catalog/" + items[1].id + "/preview");
  expect(tiles[2].querySelector("img")?.getAttribute("src")).toBe("/api/asset-catalog/" + items[2].id + "/preview");
  expect(fetch).not.toHaveBeenCalled();
});

it("offers original and smaller PNGs, copy fallback and no internal evidence", async () => {
  window.history.replaceState(null, "", "/assets?asset=" + curated[0].id);
  await act(async () => root.render(<ArtworkBrowser items={curated} />));
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).not.toContain("hashes");
  expect(dialog.querySelector("a")?.getAttribute("href")).toBe("/api/asset-catalog/" + curated[0].id + "/original?download=1");
  const sizes = dialog.querySelector<HTMLSelectElement>('[aria-label="Image size"]')!;
  expect([...sizes.options].map(option => option.value)).toEqual(["0", "128", "64"]);
  const copy = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("Copy image"))!;
  vi.stubGlobal("ClipboardItem", undefined);
  await act(async () => copy.click());
  expect(dialog.textContent).toContain("Download the image instead");
  expect(fetch).not.toHaveBeenCalled();
});

it("never falls back to private detail for an unlisted deep link", async () => {
  window.history.replaceState(null, "", "/assets?asset=" + "a".repeat(64));
  await act(async () => root.render(<ArtworkBrowser items={curated} />));
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Asset unavailable");
  expect(fetch).not.toHaveBeenCalled();
});

it("uses curated popular names when available and sends no search text with the image", async () => {
  window.history.replaceState(null, "", "/assets");
  await act(async () => root.render(<ArtworkBrowser items={curated} popular={["Doctor Doom"]} />));
  expect(container.textContent).toContain("Popular from search");
  const shortcut = [...container.querySelectorAll("button")].find(button => button.textContent === "Doctor Doom")!;
  await act(async () => shortcut.click());
  expect(new URLSearchParams(location.search).get("q")).toBe("Doctor Doom");
  window.history.replaceState(null, "", "/assets?q=doom&asset=" + curated[0].id);
  await act(async () => root.render(<ArtworkBrowser items={curated} />));
  expect(document.querySelector('[role="dialog"] img')?.getAttribute("src")).toBe(
    "/api/asset-catalog/" + curated[0].id + "/original?fromSearch=1",
  );
});

it("copies the original image as a PNG clipboard item", async () => {
  window.history.replaceState(null, "", "/assets?asset=" + curated[0].id);
  const write = vi.fn().mockResolvedValue(undefined);
  const png = new Blob(["png"], { type: "image/png" });
  vi.stubGlobal("navigator", Object.create(window.navigator, { clipboard: { value: { write } } }));
  vi.stubGlobal("ClipboardItem", class { constructor(public data: Record<string, Promise<Blob>>) {} });
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true, headers: new Headers({ "content-type": "image/png" }), blob: async () => png,
  })));
  await act(async () => root.render(<ArtworkBrowser items={curated} />));
  const dialog = document.querySelector('[role="dialog"]')!;
  const copy = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("Copy image"))!;
  await act(async () => copy.click());
  expect(await write.mock.calls[0][0][0].data["image/png"]).toBe(png);
  expect(dialog.textContent).toContain("Image copied");
});

it("resizes to the selected long edge, keeps the aspect ratio and downloads a PNG", async () => {
  const item = { ...curated[0], width: 256, height: 128 };
  window.history.replaceState(null, "", "/assets?asset=" + item.id);
  vi.stubGlobal("Image", class { decode() { return Promise.resolve(); } });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["png"])));
  let filename = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:png"; } });
  await act(async () => root.render(<ArtworkBrowser items={[item]} />));
  const dialog = document.querySelector('[role="dialog"]')!;
  const sizes = dialog.querySelector<HTMLSelectElement>('[aria-label="Image size"]')!;
  await act(async () => { sizes.value = "128"; sizes.dispatchEvent(new Event("change", { bubbles: true })); });
  const save = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("Download PNG"))!;
  await act(async () => save.click());
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 128, 64);
  expect(filename).toBe("Doctor-Doom-renders-128x64.png");
});

it("offers the original JPEG and converts it to PNG for the clipboard", async () => {
  const item = { ...curated[0], format: "JPEG", width: 2400, height: 1200 };
  window.history.replaceState(null, "", "/assets?format=JPEG&background=opaque&asset=" + item.id);
  const write = vi.fn().mockResolvedValue(undefined);
  const png = new Blob(["png"], { type: "image/png" });
  vi.stubGlobal("navigator", Object.create(window.navigator, { clipboard: { value: { write } } }));
  vi.stubGlobal("ClipboardItem", class { constructor(public data: Record<string, Promise<Blob>>) {} });
  vi.stubGlobal("Image", class { decode() { return Promise.resolve(); } });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(png));
  await act(async () => root.render(<ArtworkBrowser items={[item, curated[1]]} />));
  expect(container.querySelectorAll('button[aria-label^="Inspect"]')).toHaveLength(1);
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector("a")?.textContent).toContain("Download JPEG");
  const copy = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("Copy image"))!;
  await act(async () => copy.click());
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2400, 1200);
  expect(await write.mock.calls[0][0][0].data["image/png"]).toBe(png);
});

it("keeps Creator assets separate and preserves search and filters across type changes", async () => {
  const effects = { ...curated[0], id: "d".repeat(64), family: "creator", part: "effects", name: "Doom glow" };
  const items = [...curated, effects];
  const render = () => act(async () => root.render(<ArtworkBrowser items={items} />));
  const click = async (label: string) => {
    const button = [...container.querySelectorAll("nav button")].find(node => node.textContent?.startsWith(label));
    await act(async () => (button as HTMLButtonElement).click());
    await render();
  };
  window.history.replaceState(null, "", "/assets?q=doom&format=PNG");
  await render();
  expect(container.textContent).not.toContain("Doom glow");
  await click("Creator assets");
  expect(container.textContent).toContain("Doom glow");
  await click("Frames");
  expect(container.textContent).not.toContain("Doom glow");
  await click("Effects");
  expect(container.textContent).toContain("Doom glow");
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ family: "creator", part: "effects", q: "doom", format: "PNG" });
  await click("All");
  expect(new URLSearchParams(location.search).has("part")).toBe(false);
  await click("Frames");
  await click("Main catalog");
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({ q: "doom", format: "PNG" });
  expect(container.querySelector('[aria-label="Creator asset types"]')).toBeNull();
});

it("swipes through fitted art without hijacking scroll, zoom, or history", async () => {
  const items = [1, 2].map(n => ({
    id: String(n).repeat(64), name: "Act 5 Chapter 1 · Panel " + n,
    family: "story", format: "JPEG", width: 256, height: 512, bytes: 42000,
  }));
  const url = (n: number) => "?family=story&asset=" + items[n].id;
  window.history.replaceState(null, "", "/assets" + url(0));
  const historySize = window.history.length;
  const render = () => act(async () => root.render(<ArtworkBrowser items={items} />));
  await render();
  expect(document.querySelector('[role="dialog"] [title="Dark"]')?.getAttribute("aria-pressed")).toBe("true");
  async function swipe(dx: number, dy: number, fingers = 1) {
    const image = document.querySelector('[role="dialog"] img')!;
    const start = { clientX: 140, clientY: 100 } as Touch;
    const end = { clientX: 140 + dx, clientY: 100 + dy } as Touch;
    await act(async () => {
      image.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: Array(fingers).fill(start), changedTouches: [start] }));
      image.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [end] }));
    });
  }
  await swipe(-50, 90);
  await swipe(-100, 0, 2);
  await swipe(-15, 0);
  expect(location.search).toBe(url(0));
  await swipe(-85, 10);
  expect(location.search).toBe(url(1));
  await render();
  await swipe(85, 0);
  expect(location.search).toBe(url(0));
  await render();
  const zoom = document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;
  await act(async () => {
    zoom.value = "200";
    zoom.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await swipe(-100, 0);
  expect(location.search).toBe(url(0));
  expect(window.history.length).toBe(historySize);
});

it("shares the gallery, favorites and export controls across reviewed and admin-only images", async () => {
  localStorage.clear();
  const extra = { id: "e".repeat(64), name: "unlisted", displayName: "Doom aura", kind: "texture",
    width: 128, height: 128, format: "PNG", transparent: true, aliasCount: 1 };
  const page = { items: [curated[0], extra], total: 2, libraryTotal: 10049, page: 1, pageSize: 48, sources: [], categories: [] };
  const request = vi.fn(async (url: string) => {
    if (url === "/api/game-artwork/" + extra.id) return Response.json({ ...extra, bytes: 42, aliases: [] });
    if (url === "/api/game-artwork?ids=" + extra.id) return Response.json({ ...page, items: [extra], total: 1 });
    return Response.json(page);
  });
  vi.stubGlobal("fetch", request);
  const browse = async (query: string, admin = true) => {
    window.history.replaceState(null, "", "/assets" + query);
    await act(async () => root.render(<ArtworkBrowser items={curated} admin={admin} />));
  };
  await browse("");
  expect(container.querySelector('a[href="/assets/library"]')).toBeNull();
  expect(container.querySelector('[aria-label="Featured collections"]')).toBeTruthy();
  expect(container.querySelectorAll('[data-shape="icon"]')).toHaveLength(2);
  expect(container.querySelector('img[src="/api/game-artwork/' + extra.id + '/preview"]')).toBeTruthy();
  expect(container.querySelector('img[src="/api/asset-catalog/' + curated[0].id + '/preview"]')).toBeTruthy();
  for (const button of container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Favorite "]')) {
    await act(async () => button.click());
  }
  await browse("?family=saved");
  expect(request.mock.calls.some(([url]) => url === "/api/game-artwork?ids=" + extra.id)).toBe(true);
  expect(container.querySelectorAll('[aria-label^="Inspect "]')).toHaveLength(2);
  await browse("?family=saved&asset=" + extra.id);
  expect(document.querySelector('[role="dialog"] a[download]')?.getAttribute("href")).toBe("/api/game-artwork/" + extra.id + "/original?download=1");
  request.mockClear();
  await browse("?family=saved&asset=" + extra.id, false);
  expect(document.querySelector('[role="dialog"] a[download]')).toBeNull();
  expect(request).not.toHaveBeenCalled();
  await browse("?family=portraits&format=PNG&usage=combat");
  expect(request.mock.calls.at(-1)?.[0]).toBe("/api/game-artwork?format=PNG&collection=portraits&family=combat");
  request.mockClear();
  await browse("?family=saved", false);
  expect(container.querySelectorAll('[aria-label^="Inspect "]')).toHaveLength(1);
  expect(container.textContent).not.toContain("Doom aura");
  expect(request).not.toHaveBeenCalled();
  localStorage.clear();
});

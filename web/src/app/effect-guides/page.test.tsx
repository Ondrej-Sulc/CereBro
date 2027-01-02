// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { abilityGuides, guides } from "@/lib/data/effect-guides";
import GuidesPage from "./page";
import GuidePage, { generateMetadata } from "../glossary/guides/[slug]/page";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.innerHTML = '<main></main>';
  root = createRoot(document.querySelector("main")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function visit(params: Record<string, string> = {}) {
  window.history.replaceState(null, "", "/effect-guides?" + new URLSearchParams(params));
  const page = await GuidesPage({ searchParams: Promise.resolve(params) });
  await act(async () => root.render(page));
}

const links = () => [...document.querySelectorAll<HTMLAnchorElement>('main a[href^="/glossary/guides/"]')];
const guide = (slug: string) => links().find(a => a.pathname === "/glossary/guides/" + slug);

it("opens a visual library with distinct counter and ability posters, including single-champion guides", async () => {
  await visit();
  expect(document.querySelector("h1")?.textContent).toBe("Effect guides");
  expect(document.querySelector('a[href="/glossary"]')?.textContent).toBe("Effect glossary");
  expect(new Set(links().map(a => a.pathname)).size).toBe(guides.length + abilityGuides.length);
  const shock = guide("abilities-shock")!;
  expect(shock.textContent).toMatch(/Inflicts.*Shock.*50 champions/);
  expect(shock.querySelector('[data-variant="badge"]')).not.toBeNull();
  expect(shock.querySelectorAll("img[title]").length).toBeGreaterThan(1);
  expect(guide("shock")?.textContent).toMatch(/Counters.*Shock.*41 champions/);
  expect(guide("abilities-regeneration")?.textContent).toMatch(/Gains.*Regeneration.*129 champions/);
  const adam = guide("ability-power-rate-reduction")!;
  expect(adam.textContent).toMatch(/1 champion$/);
  expect(adam.querySelector('img[title="Adam Warlock"]')).not.toBeNull();
});

it("gives the opening row distinct champions and keeps the preview art consistent with each poster", async () => {
  await visit();
  const faces = (link: HTMLAnchorElement) => [...link.querySelectorAll<HTMLImageElement>("img[title]")].map(image => image.title);
  expect(new Set(links().slice(0, 4).flatMap(faces)).size).toBe(8);
  expect(faces(guide("bleed")!)).toContain("Colossus");
  expect(faces(guide("abilities-regeneration")!)).toContain("Wolverine");
  expect(faces(guide("abilities-death-immunity")!)).toEqual(["The Serpent", "Moondragon"]);
  expect(guide("death-immunity")).toBeUndefined();
  expect(faces(guide("abilities-undying")!)).toEqual(["Franken-Castle", "Morbius"]);
  expect(faces(guide("abilities-shock")!)).toContain("Storm");
  expect(faces(guide("abilities-true-focus")!)).toEqual(["Cyclops (Blue Team)", "The Serpent"]);
  expect(faces(guide("abilities-true-sense")!)).toContain("Hercules");
  expect(faces(guide("abilities-immortality")!)).toEqual(["Hercules", "Hulk (Immortal)"]);
});

const searchbox = () => document.querySelector<HTMLInputElement>('input[type="search"]')!;
async function search(value: string) {
  const input = searchbox();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("lists matching effects before champions and brings each matching champion to the front", async () => {
  await visit();
  expect(searchbox()?.getAttribute("aria-label")).toBe("Search by effect or champion");
  await search("  sHoCk  ");
  expect(links().slice(0, 4).map(link => link.pathname)).toEqual([
    "/glossary/guides/abilities-shock", "/glossary/guides/shock",
    "/glossary/guides/abilities-neuroshock", "/glossary/guides/neuroshock",
  ]);
  expect(links().slice(4).every(link => link.textContent?.includes("Shocker"))).toBe(true);
  expect(guide("concussion")?.textContent).toContain("Shocker");
  await search("Shuri");
  expect(links()).toHaveLength(10);
  expect(links().every(link => link.querySelector("img[title]")?.getAttribute("title") === "Shuri")).toBe(true);
  expect(guide("abilities-shock")?.textContent).toContain("Shuri");
  await search("mbaku");
  expect(guide("coldsnap")?.textContent).toContain("M’Baku");
});

async function choose(label: string) {
  const control = [...document.querySelectorAll("button")].find(button => button.textContent?.startsWith(label));
  expect(control, label).toBeDefined();
  await act(async () => control!.click());
}

it("can switch to Gains before hydration while keeping the search and sort", async () => {
  const page = await GuidesPage({ searchParams: Promise.resolve({ q: "Shuri", type: "inflicts", sort: "name" }) });
  const html = document.createElement("div");
  html.innerHTML = renderToStaticMarkup(page);
  const gains = html.querySelector<HTMLButtonElement>('button[data-type="gains"]')!;
  expect(gains.type).toBe("submit");
  expect(gains.form?.method).toBe("get");
  expect(gains.form?.getAttribute("action")).toBe("/effect-guides");
  expect(Object.fromEntries(new FormData(gains.form!, gains))).toEqual({ q: "Shuri", type: "gains", sort: "name" });
});

it("finds both sides of Unblockable and keeps the counter visible when searching for Kushala", async () => {
  await visit({ q: "unblockable" });
  expect(links()).toEqual([guide("abilities-unblockable"), guide("unblockable")]);
  expect(guide("abilities-unblockable")?.textContent).toMatch(/Gains.*124 champions/);
  expect(guide("unblockable")?.textContent).toMatch(/Counters.*38 champions/);
  await choose("Counters");
  expect(links()).toEqual([guide("unblockable")]);
  await search("Kushala");
  expect(guide("unblockable")?.querySelector("img[title]")?.getAttribute("title")).toBe("Kushala");
  const metadata = await generateMetadata({ params: Promise.resolve({ slug: "unblockable" }), searchParams: Promise.resolve({}) });
  expect(metadata.description).toMatch(/block Unblockable attacks/);
  expect(metadata.description).not.toMatch(/immunit|resistance/i);
});

it("filters by guide type without losing the search", async () => {
  await visit({ type: "counters" });
  expect(links()).toHaveLength(75);
  expect(guide("shock")).toBeDefined();
  expect(guide("abilities-shock")).toBeUndefined();
  await choose("Inflicts");
  expect(links()).toHaveLength(58);
  await search("shuri");
  expect(links()).toEqual([guide("abilities-shock")]);
  expect(document.querySelector('[role="status"]')?.textContent).toBe("1 guide");
  await choose("Gains");
  expect(links()).toEqual([guide("abilities-armor-up"), guide("abilities-indestructible"), guide("abilities-untouchable")]);
  expect(document.querySelector('[aria-pressed="true"]')?.textContent).toContain("Gains");
  await choose("Counters");
  expect(searchbox().value).toBe("shuri");
  expect(links().every(link => link.dataset.type === "counters")).toBe(true);
});

it("clears the active type and restores focus after a search returns no results", async () => {
  await visit({ type: "gains", q: "shuri" });
  await search("nothing matches here");
  expect(links()).toHaveLength(0);
  expect(document.querySelector('[role="status"]')?.textContent).toBe("No matching guides");
  await choose("Clear filters");
  expect(document.activeElement).toBe(searchbox());
  expect(searchbox().value).toBe("");
  expect(links()).toHaveLength(guides.length + abilityGuides.length);
});

it("includes the new Gains guides even when only a few champions gain the effect", async () => {
  await visit({ type: "gains" });
  const slugs = links().map(link => link.pathname.split("/").at(-1));
  expect(slugs).toEqual(expect.arrayContaining([
    "pursuit", "heavy-proficiency", "pierce", "steadfast", "untouchable", "amplify", "fervor",
    "grit", "undermine", "confidence", "rejuvenate", "uncanny", "impact", "intensify", "reverb",
    "true-sense", "true-focus", "flourish", "glancing", "instinct", "resonance", "stimulate",
    "vitality", "cunning", "reinforce", "death-immunity", "undying",
  ].map(effect => "abilities-" + effect)));
  expect(guide("abilities-true-sense")?.textContent).toContain("4 champions");
  expect(guide("abilities-true-focus")?.textContent).toContain("3 champions");
  expect(guide("abilities-death-immunity")?.textContent).toContain("3 champions");
  expect(guide("abilities-undying")?.textContent).toContain("2 champions");
});

it("can browse by champion count or alphabetically within a guide type", async () => {
  await visit();
  await choose("Counters");
  expect(links()[0]).toBe(guide("evade"));
  expect(links()[0].textContent).toContain("131 champions");
  const sort = document.querySelector<HTMLSelectElement>('select[aria-label="Sort guides"]')!;
  expect(sort).not.toBeNull();
  await act(async () => {
    sort.value = "name";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(links()[0]).toBe(guide("ability-accuracy-modification"));
  expect(links()).toHaveLength(guides.length);
});

it("opens a shared search and keeps the address in sync without adding a history entry per change", async () => {
  await visit({ q: "Shuri", type: "inflicts", sort: "name" });
  const historyLength = window.history.length;
  expect(searchbox().value).toBe("Shuri");
  expect(links()).toEqual([guide("abilities-shock")]);
  expect(document.querySelector("select")?.value).toBe("name");
  await choose("Gains");
  await search("Armor Up");
  const url = new URL(location.href);
  expect(url.pathname).toBe("/effect-guides");
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: "Armor Up", type: "gains", sort: "name" });
  expect(history.length).toBe(historyLength);
  await choose("Clear filters");
  expect(location.search).toBe("?sort=name");
});

it("returns from the reader to the selected card in the same filtered library", async () => {
  await visit({ q: "Armor Up", type: "gains", sort: "name" });
  const link = guide("abilities-armor-up")!;
  const initial = new URL(location.href);
  const target = new URL(link.href);
  const reader = await GuidePage({
    params: Promise.resolve({ slug: "abilities-armor-up" }),
    searchParams: Promise.resolve(Object.fromEntries(target.searchParams)),
  });
  await act(async () => root.render(reader));
  const back = document.querySelector<HTMLAnchorElement>('a[aria-label="Back to effect guides"]')!;
  expect(back.pathname).toBe(initial.pathname);
  expect(back.search).toBe(initial.search);
  expect(back.hash).toBe("#guide-abilities-armor-up");
  expect(link.id).toBe(back.hash.slice(1));

  const next = document.querySelector<HTMLAnchorElement>('a[aria-label^="Next effect"]')!;
  const nextUrl = new URL(next.href);
  expect(nextUrl.searchParams.get("from")).toBe("abilities-armor-up");
  const picker = document.querySelector("details")!;
  await act(async () => {
    picker.open = true;
    picker.dispatchEvent(new Event("toggle"));
  });
  const input = picker.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "frankencastle");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const undying = picker.querySelector<HTMLAnchorElement>('a[href*="abilities-undying"]')!;
  expect(undying.search).toBe(nextUrl.search);
  const sibling = await GuidePage({
    params: Promise.resolve({ slug: nextUrl.pathname.split("/").at(-1)! }),
    searchParams: Promise.resolve(Object.fromEntries(nextUrl.searchParams)),
  });
  await act(async () => root.render(sibling));
  expect(document.querySelector<HTMLAnchorElement>('a[aria-label="Back to effect guides"]')?.href).toBe(back.href);
  for (const mode of document.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Guide type"] a')) {
    expect(mode.search).toBe(nextUrl.search);
  }
});

it("only accepts known guide slugs as the library return target", async () => {
  const reader = await GuidePage({
    params: Promise.resolve({ slug: "abilities-glancing" }),
    searchParams: Promise.resolve({ q: "Sersi", from: "invalid#target" }),
  });
  await act(async () => root.render(reader));
  const back = document.querySelector<HTMLAnchorElement>('a[aria-label="Back to effect guides"]')!;
  expect(back.getAttribute("href")).toBe("/effect-guides?q=Sersi#guide-abilities-glancing");
});

it("offers the broader glossary when no guide matches a term", async () => {
  await visit({ q: "Power & Speed" });
  expect(links()).toHaveLength(0);
  const search = document.querySelector<HTMLAnchorElement>('a[href^="/glossary?"]')!;
  expect(search?.textContent).toContain("Search the glossary");
  expect(new URL(search.href).searchParams.get("q")).toBe("Power & Speed");
  expect(search.hash).toBe("#effects-results");
});

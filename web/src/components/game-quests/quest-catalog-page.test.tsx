// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import type { AnchorHTMLAttributes, ImgHTMLAttributes } from "react";
import { expect, it, vi } from "vitest";
import { questCatalog } from "@cerebro/core/data/game-quests";
import { catalogGuideLinks } from "@/lib/explorer-planning/catalog-guides";
import QuestExplorerPage from "@/app/quests/page";

vi.mock("@/lib/explorer-planning/catalog-guides", () => ({ catalogGuideLinks: vi.fn(async () => new Map()) }));
vi.mock("./quest-parent-rewards", () => ({ QuestParentRewards: () => null }));
vi.mock("@/lib/game-quests/champions", () => ({ loadBossPortraits: vi.fn(async () => ({})) }));
vi.mock("next/link", () => ({ default: ({ prefetch, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => {
  void prefetch;
  return <a {...props} />;
} }));
vi.mock("next/image", () => ({ default: ({ priority, fill, ...props }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean; fill?: boolean }) => {
  void priority;
  void fill;
  // eslint-disable-next-line @next/next/no-img-element -- Framework boundary for server-rendered catalog checks.
  return <img alt="" {...props} />;
} }));

it("keeps quest search usable through old coverage links after every quest has a map", async () => {
  expect(questCatalog.every(quest => quest.coverage === "full-map")).toBe(true);
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await QuestExplorerPage({ searchParams: Promise.resolve({ q: "Nomad", coverage: "summary-only" }) }));
  expect(host.querySelector('a[href="/quests/epilogue_ch02_q01"]')).not.toBeNull();
  expect(host.querySelector('[name="coverage"]')).toBeNull();
  expect(host.textContent).not.toContain("Map coverage");
  expect(host.querySelector<HTMLInputElement>('[name="q"]')?.value).toBe("Nomad");
  expect([...host.querySelectorAll("a")].every(link => !link.href.includes("coverage="))).toBe(true);
});

it("opens the Story overview through an old captured-layout link", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await QuestExplorerPage({ searchParams: Promise.resolve({ category: "Story", coverage: "full-map" }) }));
  expect(host.textContent).toContain("Choose an act");
  expect(host.querySelector('nav[aria-label="Quest result pages"]')).toBeNull();
  expect(host.querySelector('[name="coverage"]')).toBeNull();
});

async function renderGroups(params: Record<string, string>) {
  const stream = await renderToReadableStream(await QuestExplorerPage({ searchParams: Promise.resolve(params) }));
  await stream.allReady;
  return new Response(stream).text();
}

it("marks guided collections and chapters, leaving unrelated cards unmarked", async () => {
  const links = new Map([
    ["me_crucible_ch02_q02", "/quests/me_crucible_ch02_q02?plan=1"],
    ["me_wheelfate2025_1", "/quests/me_wheelfate2025_1?plan=1"],
    ["me_wheelfate2025_2", "/quests/me_wheelfate2025_2?plan=1"],
  ]);
  const host = document.createElement("div");
  vi.mocked(catalogGuideLinks).mockResolvedValueOnce(links).mockResolvedValueOnce(links);
  host.innerHTML = await renderGroups({ category: "Special" });
  const summary = (id: string) => host.querySelector(`a[href*="collection=${id}"]`)?.closest("details")?.querySelector("summary");
  expect(summary("pve_crucible")?.textContent).toContain("1 with a guide");
  expect(summary("wheel_of_fate_2025")?.textContent).toContain("2 with a guide");
  expect(summary("realm3_abyss")?.textContent).not.toContain("guide");
  expect(host.textContent).not.toMatch(/layouts?/i);
  expect(host.querySelector("details a[href^='/quests/']")).toBeNull();
  host.innerHTML = await renderGroups({ collection: "pve_crucible" });
  expect(host.querySelector('a[href*="chapter=me_crucible_ch02"]')?.textContent).toContain("1 guided quest");
  expect(host.querySelector('a[href*="chapter=me_crucible_ch01"]')?.textContent).not.toContain("guided");
});

it("keeps the normal map link alongside a direct link to the guided route in search", async () => {
  const href = "/quests/realm3?plan=1&path=13&guide=hero";
  vi.mocked(catalogGuideLinks).mockResolvedValueOnce(new Map([["realm3", href]]));
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await QuestExplorerPage({ searchParams: Promise.resolve({ q: "Despair Given Form" }) }));
  const card = host.querySelector('a[href="/quests/realm3"]')?.closest("article");
  expect(card?.querySelector('a[aria-label^="Open fight guide"]')?.getAttribute("href")).toBe(href);
  expect(card?.querySelectorAll(":scope > a")).toHaveLength(2);
});

async function browse(category: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(await QuestExplorerPage({ searchParams: Promise.resolve({ category }) })));
  const toggle = async (label: string) => {
    const card = [...host.querySelectorAll("details")].find(el => el.querySelector("summary strong")?.textContent === label)!;
    await act(async () => {
      card.querySelector("summary")!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    return card;
  };
  return { toggle, close: () => { act(() => root.unmount()); vi.unstubAllGlobals(); } };
}

it("expands the Gauntlet and Crucible with separate guide and map targets", async () => {
  const ordeal = "/quests/me_grandmastergauntlet_2";
  const legendary = "/quests/me_crucible_ch02_q02";
  vi.mocked(catalogGuideLinks).mockResolvedValueOnce(new Map([
    ["me_grandmastergauntlet_2", ordeal + "?plan=1&guide=hero"],
    ["me_crucible_ch02_q02", legendary + "?plan=1"],
  ]));
  const view = await browse("Special");
  try {
    const gauntlet = await view.toggle("The Grandmaster's Gauntlet");
    const guide = gauntlet.querySelector('a[aria-label="Open fight guide for The Ordeal"]');
    expect(guide?.getAttribute("href")).toBe(ordeal + "?plan=1&guide=hero");
    expect(gauntlet.querySelector(`a[href="${ordeal}"]`)?.textContent).toContain("7★ Nameless");
    expect(gauntlet.querySelectorAll('a[href*="plan=1"]')).toHaveLength(1);
    await view.toggle("The Grandmaster's Gauntlet");
    expect(gauntlet.querySelector('a[href^="/quests/"]')).toBeNull();
    const crucible = await view.toggle("The Crucible");
    expect(crucible.querySelector("details")).toBeNull();
    expect(crucible.querySelector(`a[href="${legendary}"]`)?.textContent).toContain("Act 8 · Legendary");
    expect(crucible.querySelector('a[href="/quests/me_crucible_ch01_q02"]')?.textContent).toContain("Act 7 · Legendary");
  } finally { view.close(); }
});

it("groups long Story acts by chapter and keeps numbered map links", async () => {
  const view = await browse("Story");
  try {
    const act = await view.toggle("Act 5");
    expect(act.querySelector("summary")?.textContent).toContain("4 chapters · 24 quests");
    const chapters = act.querySelectorAll("details");
    expect(chapters).toHaveLength(4);
    expect(chapters[1].querySelector('a[href="/quests/a05_ch02_q01"]')?.textContent).toContain("5.2.1 · Weird Science");
  } finally { view.close(); }
});

it("labels Act 10 chapters before and after expansion and opens single chapters directly", async () => {
  const view = await browse("Story");
  try {
    const act = await view.toggle("Act 10");
    expect(act.querySelector("summary")?.textContent).toContain("4 chapters · 16 quests");
    const chapters = act.querySelectorAll("details");
    expect(chapters).toHaveLength(4);
    for (const [i, title] of ["Vengeance Assembled", "Broken Lines", "Vicious Variances", "Last Struggle"].entries()) {
      const summary = chapters[i].querySelector("summary")!;
      expect(summary.textContent).toContain(`Chapter ${i + 1}`);
      expect(summary.textContent).toContain(title);
      expect(summary.textContent).toContain("4 quests");
      expect(chapters[i].open).toBe(false);
      summary.click();
      expect(chapters[i].open).toBe(true);
      expect(chapters[i].querySelectorAll("a")).toHaveLength(4);
    }
    const first = await view.toggle("Act 1");
    expect(first.querySelector("summary")?.textContent).toContain("1 chapter · 6 quests");
    const onlyChapter = first.querySelector("details")!;
    expect(onlyChapter.open).toBe(true);
    expect(onlyChapter.querySelector("summary")?.textContent).toContain("Chapter 1");
  } finally { view.close(); }
});

it("shows the chapter title once and lists all four quests without pagination", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await QuestExplorerPage({
    searchParams: Promise.resolve({ act: "epilogue", chapter: "epilogue_ch01" }),
  }));
  const location = host.querySelector('nav[aria-label="Quest location"]')!;
  expect(location.textContent).toContain("Chapter 1");
  expect(location.textContent).not.toMatch(/Vengeance Assembled/i);
  const title = [...host.querySelectorAll("h2")].find(h => h.textContent === "Vengeance Assembled")!;
  expect(title.nextElementSibling?.textContent).toBe("4 quests");
  expect(host.querySelectorAll("article h3")).toHaveLength(4);
  expect(host.querySelector('nav[aria-label="Quest result pages"]')).toBeNull();
});

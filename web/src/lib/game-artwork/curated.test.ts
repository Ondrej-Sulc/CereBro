import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { collections, creatorParts, prepareCatalog } from "./curated";
import { artworkPopularity } from "./popular";
import items from "./curated.json";

const catalog = prepareCatalog(items);
const search = (query: string, saved: string[] = []) => catalog.search(query, saved);

it("uses unique, explicitly reviewed images with only public fields", () => {
  const projection = JSON.parse(readFileSync("web/src/lib/game-artwork/generated/discovery-v1.json", "utf8"));
  const reference = new Map(projection.assets.map((item: { id: string }) => [item.id, item]));
  expect(catalog.byId.size).toBe(items.length);
  for (const item of items) {
    const card = catalog.byId.get(item.id)!;
    expect(Object.keys(item).sort()).toEqual([
      "bytes", "family", ...(card.format === "JPEG" ? ["format"] : []), "height", "id", "name", ...(item.family === "creator" ? ["part"] : []),
      ...(card.format === "PNG" && !card.transparent ? ["transparent"] : []), "width",
    ]);
    if (item.family === "creator") expect(Object.hasOwn(creatorParts, card.part!)).toBe(true);
    expect(item.id).toMatch(/^[a-f0-9]{64}$/);
    expect(item.name).not.toMatch(/\.(png|jpe?g)|assetbundle|[a-f0-9]{32}/i);
    expect(Object.hasOwn(collections, item.family)).toBe(true);
    expect(reference.get(item.id)).toMatchObject({
      width: item.width, height: item.height, format: card.format, transparent: card.transparent,
    });
  }
  expect(search("family=materials").total).toBe(0);
  expect(search("q=assetbundle").total).toBe(0);
});

it("finds portraits separately from renders and understands common player terms", () => {
  expect(search("q=dr+doom").items.slice(0, 2).map(card => card.name)).toEqual(["Doctor Doom", "Doctor Doom"]);
  expect(search("q=dr+doom&family=renders").total).toBe(1);
  expect(search("q=spiderman+miles&family=portraits").total).toBe(1);
  expect(search("q=oml&family=renders").items[0].name).toBe("Old Man Logan");
  expect(search("q=t4a").items[0].name).toBe("Tier 4 Alpha Catalyst");
  expect(search("q=iso8&family=crystals").items.map(card => card.name)).toContain("Gold and ISO-8 Crystal");
  expect(search("q=units").items[0].name).toBe("Units");
  expect(search("family=portraits&minWidth=300").total).toBe(0);
});

it("filters by original format and background, including opaque PNGs", () => {
  const count = (query: string) => search(query).total;
  expect(count("format=JPEG")).toBeGreaterThan(0);
  expect(count("format=PNG&background=opaque")).toBeGreaterThan(0);
  expect(count("format=JPEG&background=transparent")).toBe(0);
  expect(count("background=transparent") + count("background=opaque")).toBe(search("").total);
  expect(count("format=JPEG") + count("format=PNG")).toBe(search("").total);
  expect(search("q=wallpaper&format=JPEG&minWidth=1920").items).toContainEqual(
    expect.objectContaining({ name: "Phoenix Inferno", family: "backgrounds", transparent: false }),
  );
  expect(count("family=videos&q=bastion")).toBeGreaterThan(0);
  expect(count("family=relics&q=venom")).toBeGreaterThan(0);
});

it("restricts favorites, counts, and all pages to the reviewed catalog", () => {
  expect(search("family=saved", [items[0].id, "f".repeat(64)]).total).toBe(1);
  const seen = new Set<string>();
  const last = search("page=9999").page;
  for (let page = 1; page <= last; page++) {
    for (const card of search("page=" + page).items) seen.add(card.id);
  }
  expect(seen).toEqual(new Set(items.filter(item => item.family !== "creator").map(item => item.id)));
  expect(search("").families?.reduce((sum, group) => sum + group.count, 0)).toEqual(items.length);
});

it("keeps creator pieces out of general results and supports mixed favorites", () => {
  const pieces = items.filter(item => item.family === "creator");
  const piece = pieces[0];
  const query = "q=" + encodeURIComponent(piece.name);
  expect(search(query).items.map(card => card.id)).not.toContain(piece.id);
  expect(search("family=creator&" + query).items.map(card => card.id)).toContain(piece.id);
  expect(search("family=saved", [piece.id, items[0].id]).total).toBe(2);
  expect(search("family=creator").total).toBe(pieces.length);
  expect(search("").total + pieces.length).toBe(items.length);
  for (const part of Object.keys(creatorParts)) {
    const expected = new Set(pieces.filter(item => item.part === part).map(item => item.id));
    expect(expected.size).toBeGreaterThan(0);
    const params = "family=creator&part=" + part;
    const pages = search(params + "&page=9999").page;
    const results = Array.from({ length: pages }, (_, i) => search(params + "&page=" + (i + 1)).items);
    expect(new Set(results.flat().map(card => card.id))).toEqual(expected);
  }
});

it("ranks only repeated opens within the last seven days", () => {
  const popularity = artworkPopularity();
  const day = 86_400_000;
  for (let i = 0; i < 6; i++) popularity.record("Hulk", 0);
  for (let i = 0; i < 5; i++) popularity.record("Storm", day);
  popularity.record("Groot", day);
  expect(popularity.top(6 * day)).toEqual(["Hulk", "Storm"]);
  expect(popularity.top(7 * day)).toEqual(["Storm"]);
  expect(popularity.top(8 * day)).toEqual([]);
});

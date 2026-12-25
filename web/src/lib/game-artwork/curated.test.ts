import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { collections, prepareCatalog } from "./curated";
import { artworkPopularity } from "./popular";
import items from "./curated.json";

const catalog = prepareCatalog(items);
const search = (query: string, saved: string[] = []) => catalog.search(query, saved);

it("uses unique, explicitly reviewed PNGs with only public fields", () => {
  const projection = JSON.parse(readFileSync("web/src/lib/game-artwork/generated/discovery-v1.json", "utf8"));
  const reference = new Map(projection.assets.map((item: { id: string }) => [item.id, item]));
  expect(catalog.byId.size).toBe(items.length);
  for (const item of items) {
    expect(Object.keys(item).sort()).toEqual(["bytes", "family", "height", "id", "name", "width"]);
    expect(item.id).toMatch(/^[a-f0-9]{64}$/);
    expect(item.name).not.toMatch(/\.png|assetbundle|[a-f0-9]{32}/i);
    expect(Object.hasOwn(collections, item.family)).toBe(true);
    expect(reference.get(item.id)).toMatchObject({
      width: item.width, height: item.height, format: "PNG", transparent: true,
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
  expect(search("q=iso8").items[0].name).toBe("Gold and ISO-8 Crystal");
  expect(search("q=units").items[0].name).toBe("Units");
  expect(search("family=portraits&minWidth=300").total).toBe(0);
});

it("restricts favorites, counts, and all pages to the reviewed catalog", () => {
  expect(search("family=saved", [items[0].id, "f".repeat(64)]).total).toBe(1);
  const seen = new Set<string>();
  const last = search("page=9999").page;
  for (let page = 1; page <= last; page++) {
    for (const card of search("page=" + page).items) seen.add(card.id);
  }
  expect(seen).toEqual(new Set(items.map(item => item.id)));
  expect(search("").families?.reduce((sum, group) => sum + group.count, 0)).toEqual(items.length);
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

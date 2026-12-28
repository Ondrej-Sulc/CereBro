// Import the reviewed portrait posters from the CereBro HQ generator. No database or browser required.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const source = process.argv[2];
assert(source, "Pass the path to the Effect Guides Generator directory");
const root = fileURLToPath(new URL("../web/", import.meta.url));
const dir = join(root, "public/effect-guides");
const { titles, guides } = JSON.parse(await readFile(join(source, "catalog.json"), "utf8"));
const { roster, date, rows } = JSON.parse(await readFile(join(source, "snapshot.json"), "utf8"));
const abilities = process.argv.includes("--abilities");
const icons = new Map(rows.filter(r => r.icon).map(r => [r.effectId, r.icon]));
assert(guides.length && new Set(guides.map(g => g.slug)).size === guides.length);
const portraits = {};
function portrait(name) {
  const url = roster[name].portrait;
  assert(url.startsWith("https://storage.googleapis.com/champion-images/"));
  portraits[name] = url;
}
function condition({ group, detail, amount, kind, needs }) {
  assert(titles[group] && Array.isArray(needs) && kind !== "duration");
  needs.flat().forEach(portrait);
  if (abilities) {
    assert(group === (needs.length ? 1 : 0));
    assert(["", "Passive", "Buff", "Debuff"].includes(amount));
    return { group, detail, form: amount, needs };
  }
  return { group, detail, amount, kind, needs };
}

const records = guides.map(g => {
  assert(abilities ? ["GAIN", "INFLICT"].includes(g.direction) : g.direction === undefined,
    "Use --abilities only with the ability guide catalog");
  assert(g.date === date && /^[a-z0-9-]+$/.test(g.slug) && Number.isInteger(g.effectId));
  assert(g.entries.length && new Set(g.entries.map(e => e.name)).size === g.entries.length);
  const entries = g.entries.map(entry => {
    const { name, rect, other } = entry;
    const [x,y,w,h] = rect;
    assert(x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= 1080 && y+h <= 1920);
    portrait(name);
    return { name, rect, conditions: [entry, ...other].map(condition) };
  });
  const iconUrl = icons.get(g.effectId) ?? null;
  assert(!iconUrl || iconUrl.startsWith("https://storage.googleapis.com/champion-images/mcoc/glossary-icons/"));
  const slug = abilities ? "abilities-" + g.slug : g.slug;
  return { effect: g.effect, id: g.effectId, slug, direction: g.direction, iconUrl, entries };
});
await mkdir(dir, { recursive: true });
for (const { slug } of records) {
  const filename = abilities ? slug.slice("abilities-".length) : slug;
  const image = sharp(join(source, "gallery", filename + ".png"));
  const { width, height } = await image.metadata();
  assert(width === 1080 && height === 1920);
  await image.webp({ quality: 88 }).toFile(join(dir, slug + ".webp"));
}
await writeFile(join(root, "src/lib/data", abilities ? "ability-guides.json" : "effect-guides.json"),
  JSON.stringify({ date, titles, portraits, guides: records }, null, 2) + "\n");
console.log("Imported", records.length, "guides with", records.flatMap(g => g.entries).length, "champion placements.");

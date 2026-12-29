// Import the reviewed portrait posters from the CereBro HQ generator. No database or browser required.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { isOfficialEffectIcon } from "../web/src/lib/game-icon-url.ts";

const source = process.argv[2];
assert(source, "Pass the path to the Effect Guides Generator directory");
const root = fileURLToPath(new URL("../web/", import.meta.url));
const dir = join(root, "public/effect-guides");
const symbols = JSON.parse(await readFile(join(root, "src/lib/data/effect-form-symbols.json"), "utf8"));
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
function condition({ group, detail, amount, kind, needs }, instant) {
  assert(titles[group] && Array.isArray(needs) && kind !== "duration");
  needs.flat().forEach(portrait);
  if (abilities) {
    assert(group === (needs.length ? 1 : 0));
    assert(["", "Passive", "Buff", "Debuff"].includes(amount));
    // Keep an explicit form authoritative. "Instantly grants Power" or an
    // unrelated Instant Power Burn do not classify a Bleed or Shock.
    const form = amount || (instant?.test(detail) ? "Instant" : "");
    return { group, detail, form, needs };
  }
  return { group, detail, amount, kind, needs };
}

const records = guides.map(g => {
  assert(abilities ? ["GAIN", "INFLICT"].includes(g.direction) : g.direction === undefined,
    "Use --abilities only with the ability guide catalog");
  assert(g.date === date && /^[a-z0-9-]+$/.test(g.slug) && Number.isInteger(g.effectId));
  assert(g.entries.length && new Set(g.entries.map(e => e.name)).size === g.entries.length);
  const effect = g.effect.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const instant = g.direction === "INFLICT"
    ? new RegExp(`\\binstant (?:Direct Damage |Physical |Repulsor )?${effect}s?\\b`, "i") : null;
  const entries = g.entries.map(entry => {
    const { name, rect, other } = entry;
    const [x,y,w,h] = rect;
    assert(x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= 1080 && y+h <= 1920);
    portrait(name);
    return { name, rect, conditions: [entry, ...other].map(c => condition(c, instant)) };
  });
  const iconUrl = icons.get(g.effectId) ?? null;
  assert(!iconUrl || isOfficialEffectIcon(iconUrl), "Unexpected effect icon for " + g.effect);
  const slug = abilities ? "abilities-" + g.slug : g.slug;
  return { effect: g.effect, id: g.effectId, slug, direction: g.direction, iconUrl, entries };
});
await mkdir(dir, { recursive: true });
// Burn the same form symbols into the downloadable guide and the interactive
// poster. Keep portraits, synergy partners and their click targets in place.
function formOverlay(entries) {
  function badge(form, x, y, size) {
    const { color, path } = symbols[form];
    return `<g transform="translate(${x} ${y}) scale(${size / 24})">
      <circle cx="12" cy="12" r="11.25" fill="#060d1b" stroke="${color}" stroke-width="1.5"/>
      <path d="${path}" transform="translate(2.4 2.4) scale(.8)" fill-rule="evenodd" fill="${color}"/>
    </g>`;
  }
  const forms = Object.keys(symbols).filter(f => entries.some(e => e.conditions.some(c => c.form === f)));
  const marks = entries.map(({ rect: [x,y,w,h], conditions }) => {
    const active = forms.filter(f => conditions.some(c => c.form === f));
    if (!active.length) return "";
    // Synergy hit areas also enclose the teammate strip. Mark the top
    // corner of the centered main portrait, leaving every partner visible.
    const synergy = conditions[0].needs.length > 0;
    const side = synergy ? Math.min(...entries.filter(e => e.rect[1] === y).map(e => e.rect[2])) : w;
    // Leave room for faces on dense guides like Fury (over 200 portraits).
    const size = Math.min(42, Math.round(side * (synergy ? .36 : .42)), (side - 2) / active.length);
    const left = x + (w - side) / 2 + 1;
    return active.map((f,i) => badge(f, left + i * size, synergy ? y : y + h - size + 2, size)).join("");
  });
  const key = forms.map((f,i) => {
    const x = 1040 - (forms.length - i) * 229;
    return badge(f, x, 1871, 39) + `<text x="${x+48}" y="1901" fill="#edf6ff" font-family="Arial, sans-serif" font-weight="bold" font-size="31">${f}</text>`;
  });
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">
    ${marks.join("")}<rect x="310" y="1864" width="770" height="56" fill="#070e1c"/>${key.join("")}
  </svg>`);
}

for (const { slug, direction, entries } of records) {
  const filename = abilities ? slug.slice("abilities-".length) : slug;
  const image = sharp(join(source, "gallery", filename + ".png"));
  const { width, height } = await image.metadata();
  assert(width === 1080 && height === 1920);
  if (direction) image.composite([{ input: formOverlay(entries) }]);
  await image.webp({ quality: 88 }).toFile(join(dir, slug + ".webp"));
}
await writeFile(join(root, "src/lib/data", abilities ? "ability-guides.json" : "effect-guides.json"),
  JSON.stringify({ date, titles, portraits, guides: records }, null, 2) + "\n");
console.log("Imported", records.length, "guides with", records.flatMap(g => g.entries).length, "champion placements.");

export const guideTypes = ["all", "counters", "inflicts", "gains"] as const;
export type GuideParams = Partial<Record<"q" | "type" | "sort", string | string[]>>;

// Some catalog names were title-cased after the apostrophe. Keep the original lookup key.
export const guideChampionLabel = (name: string) => name.replace(/(['’])S\b/g, "$1s");
type Filters = { query: string; mode: typeof guideTypes[number]; sort?: "name" | "count" };

// Keep punctuation and spacing optional in both the library and the reader.
export const guideSearchKey = (value: string) => value.toLowerCase().replace(/[\s'’().-]/g, "");

// Both the portrait rail and the counter key use the same downloaded 1080 × 1920 image.
export function posterCrop(slug: string, left: number, top: number, side: number) {
  return {
    backgroundImage: 'url("/effect-guides/' + slug + '.webp")',
    backgroundSize: (1080 / side) * 100 + '% auto',
    backgroundPosition: (left / (1080 - side)) * 100 + '% ' + (top / (1920 - side)) * 100 + '%',
  };
}

export function readGuideFilters({ q, type, sort }: GuideParams): Required<Filters> {
  return {
    query: typeof q === "string" ? q.slice(0, 100) : "",
    mode: guideTypes.find(key => key === type) ?? "all",
    sort: sort === "name" ? "name" : "count",
  };
}

// Only carry library filters through the reader. Both destinations stay local.
export function guideSearch({ query, mode, sort }: Filters) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (mode !== "all") params.set("type", mode);
  if (sort === "name") params.set("sort", sort);
  return params.size ? "?" + params : "";
}

export function effectAccent(effect: string) {
  if (/Bleed|Rupture|Armor|Crush/.test(effect)) return "#ff786e";
  if (/Poison|Regeneration|Wither|Heal Block|Energize|Indestructible/.test(effect)) return "#75df95";
  if (/Incinerate|Flame|Stun|Fury|Power Burn|Precision|Cruelty|Aptitude/.test(effect)) return "#ffb453";
  if (/Nullify|Stagger|Buff|Fate Seal|Neutralize|Degen|Power Gain|Prowess/.test(effect)) return "#c297ff";
  return "#70cfff";
}

import catalog from "./effect-guides.json";
import abilities from "./ability-guides.json";

export type Guide = {
  effect: string;
  slug: string;
  id: number;
  iconUrl: string | null;
  direction?: "GAIN" | "INFLICT";
  entries: {
    name: string;
    rect: number[];
    conditions: {
      group: number;
      detail: string;
      amount?: string;
      kind?: string;
      form?: string;
      // One champion from each set is needed for this specific source.
      needs: string[][];
    }[];
  }[];
};

export const guides: Guide[] = catalog.guides;
export const abilityGuides: Guide[] = abilities.guides.map(g => {
  if (g.direction !== "GAIN" && g.direction !== "INFLICT") throw Error("Missing direction for " + g.effect);
  return { ...g, direction: g.direction };
});

function makeIndex(collection: Guide[]) {
  return collection.map(({ effect, slug, iconUrl, entries }) => ({
    effect, slug, iconUrl, count: entries.length,
    search: [...new Set(entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]))].join(" ").toLowerCase(),
  })).sort((a, b) => b.count - a.count || a.effect.localeCompare(b.effect, "en"));
}
export const guideIndex = makeIndex(guides);
const inflictIndex = makeIndex(abilityGuides.filter(g => g.direction === "INFLICT"));
const gainIndex = makeIndex(abilityGuides.filter(g => g.direction === "GAIN"));

export function guideForEffect(name: string, mode: "counters" | "abilities" = "counters") {
  return (mode === "abilities" ? abilityGuides : guides).find(g => g.effect === name);
}

export function guideProps(guide: Guide) {
  const { titles, date, portraits }: { titles: string[]; date: string; portraits: Record<string, string> } =
    guide.direction ? abilities : catalog;
  const index = guide.direction === "GAIN" ? gainIndex : guide.direction === "INFLICT" ? inflictIndex : guideIndex;
  const destination = (list: typeof guideIndex) => (list.find(g => g.effect === guide.effect) ?? list[0]).slug;
  const names = new Set(guide.entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]));
  return {
    guide, index, titles, date,
    modes: { Counters: destination(guideIndex), Inflicts: destination(inflictIndex), Gains: destination(gainIndex) },
    portraits: Object.fromEntries([...names].map(name => [name, portraits[name]])),
  };
}

import catalog from "./effect-guides.json";

export type Guide = {
  effect: string;
  slug: string;
  id: number;
  iconUrl: string | null;
  entries: {
    name: string;
    rect: number[];
    conditions: {
      group: number;
      detail: string;
      amount: string;
      kind: string;
      // One champion from each set is needed for this specific source.
      needs: string[][];
    }[];
  }[];
};

export const guides: Guide[] = catalog.guides;
export const guideIndex = guides.map(({ effect, slug, iconUrl, entries }) => ({
  effect, slug, iconUrl, count: entries.length,
  search: [...new Set(entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]))].join(" ").toLowerCase(),
}));

export function guideForEffect(name: string) {
  return guides.find(g => g.effect === name);
}

export function guideProps(guide: Guide) {
  const portraits: Record<string, string> = catalog.portraits;
  const names = new Set(guide.entries.flatMap(e => [e.name, ...e.conditions.flatMap(c => c.needs.flat())]));
  return {
    guide, index: guideIndex, titles: catalog.titles, date: catalog.date,
    portraits: Object.fromEntries([...names].map(name => [name, portraits[name]])),
  };
}

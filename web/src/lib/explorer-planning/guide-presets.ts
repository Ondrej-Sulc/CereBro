/** Scope display only. Listing saved runs does not load a map, roster or quest definition. */
export const presetLabels = {
  "masterful-mutants": { title: "Masterful Mutants", shortTitle: "Mutants" },
  "deathless": { title: "Deathless Disciple", shortTitle: "Deathless" },
  "worthy-gods": { title: "Worthy Gods", shortTitle: "Gods" },
  "carinas-challengers": { title: "Chosen Challengers", shortTitle: "Carina" },
  "ten-year-challenge": { title: "New Challengers Approaching", shortTitle: "10 Year" },
  "out-of-this-world": { title: "Out of This World", shortTitle: "Dimensional" },
} as const;

const labels = new Map(Object.entries(presetLabels).map(([slug, label]) => ["preset:" + slug, label]));

export function getPresetLabel(scopeKey: string) {
  return labels.get(scopeKey);
}

export function getPresetTitle(scopeKey: string): string | null {
  return getPresetLabel(scopeKey)?.title ?? null;
}

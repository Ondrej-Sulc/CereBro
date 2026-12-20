import * as kit from "@cerebro/core/domain/champion-kit";

export * from "@cerebro/core/domain/champion-kit";

type CategorizedEffect = { name: string; categories?: { name: string }[] };
type CategorizedLink = { ability: CategorizedEffect; resistances?: { effect: CategorizedEffect }[] };
export type ChampionKitEffect = kit.ChampionKitEffect & { categories?: string[] };

export const kitEffectKinds = { ABILITY: "ability", IMMUNITY: "immunity", RESISTANCE: "resistance" } as const;

// Read targets directly so a resistance never borrows its parent ability's categories.
export function kitCategoriesByName(links: CategorizedLink[]) {
  const names = new Map<string, string[]>();
  function remember(effect: CategorizedEffect) {
    if (effect.categories?.length && !names.has(effect.name)) {
      names.set(effect.name, effect.categories.map(category => category.name));
    }
  }
  for (const link of links) {
    remember(link.ability);
    for (const resistance of link.resistances ?? []) remember(resistance.effect);
  }
  return names;
}

function withCategories(effects: kit.ChampionKitEffect[], links: CategorizedLink[]): ChampionKitEffect[] {
  const categories = kitCategoriesByName(links);
  return effects.map(effect => categories.has(effect.name) ? { ...effect, categories: categories.get(effect.name) } : effect);
}

export function buildChampionKitOverviewEffects(...args: Parameters<typeof kit.buildChampionKitOverviewEffects>) {
  return withCategories(kit.buildChampionKitOverviewEffects(...args), args[0]);
}

export function buildChampionKitEffects(...args: Parameters<typeof kit.buildChampionKitEffects>) {
  return withCategories(kit.buildChampionKitEffects(...args), args[0]);
}

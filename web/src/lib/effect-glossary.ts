import { createChampionEffectProjector, type ChampionEffect, type ChampionEffectSource, type EffectEvidenceRecord } from '@cerebro/core/domain/champion-effects';
import { isChampionKitSourceAvailableAtRarity } from '@cerebro/core/domain/champion-kit';
import { getObtainableStarLevels } from './champion-obtainable';
import { glossaryEffectId, normalizeGlossaryReturnTo } from './glossary-navigation';
export { glossaryEffectId, glossaryHref, glossaryQuery } from './glossary-navigation';

export const GLOSSARY_GROUPS = [
  { id: 'ABILITY', label: 'Champions with this effect' },
  { id: 'IMMUNITY', label: 'Immune' },
  { id: 'RESISTANCE', label: 'Resistant' },
] as const;
export type GlossaryGroup = typeof GLOSSARY_GROUPS[number]['id'];
export type GlossaryParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
export function normalizeGlossaryFilters(params: GlossaryParams) {
  const value = (key: string) => first(params[key]) ?? '';
  return {
    q: value('q').trim().slice(0, 100),
    category: glossaryEffectId(value('category')),
    access: value('access') === 'kit' || value('access') === 'team' ? value('access') : '',
    form: ['BUFF', 'DEBUFF', 'PASSIVE', 'UNKNOWN'].includes(value('form')) ? value('form') : '',
    direction: ['GAIN', 'INFLICT', 'UNKNOWN'].includes(value('direction')) ? value('direction') : '',
    stars: /^[1-7]$/.test(value('stars')) ? value('stars') : '',
    championClass: ['SCIENCE', 'SKILL', 'MUTANT', 'TECH', 'COSMIC', 'MYSTIC', 'SUPERIOR'].includes(value('class')) ? value('class') : '',
    group: (GLOSSARY_GROUPS.some(group => group.id === value('group')) ? value('group') : '') as GlossaryGroup | '',
    returnTo: normalizeGlossaryReturnTo(value('returnTo')),
  };
}
export type GlossaryFilters = ReturnType<typeof normalizeGlossaryFilters>;
export function isSynergyApplication(application: { source: string | null; synergyChampions: unknown[] }): boolean {
  return application.synergyChampions.length > 0 || /^Synergy:/i.test(application.source ?? '');
}

export type GlossaryChampionInput = {
  id: number; name: string; slug: string | null; class: string; images: unknown;
  obtainable: string[]; isPlayable: boolean; abilities: ChampionEffectSource[];
};
export type GlossaryChampion = Omit<GlossaryChampionInput, 'abilities' | 'isPlayable'> & { stars: number[]; applications: ChampionEffect[] };

/** Shared canonical projection validates summaries and resistance receipts. Never classify by display name. */
export function projectGlossaryChampions(champions: GlossaryChampionInput[], evidence: EffectEvidenceRecord[], effectId: number, filters: GlossaryFilters) {
  const groups: Record<GlossaryGroup, GlossaryChampion[]> = { ABILITY: [], IMMUNITY: [], RESISTANCE: [] };
  const available = new Set<GlossaryGroup>();
  const project = createChampionEffectProjector(evidence);
  for (const champion of champions) {
    const stars = getObtainableStarLevels(champion);
    if (!champion.isPlayable || !stars.length) continue;
    // Only valid public sources establish availability, before any user filters.
    const effects = project(champion.abilities).filter(effect => effect.ability.id === effectId
      && stars.some(star => isChampionKitSourceAvailableAtRarity(effect.source, star)));
    for (const effect of effects) available.add(effect.type);
    if ((filters.stars && !stars.some(star => star === Number(filters.stars)))
      || (filters.championClass && champion.class !== filters.championClass)) continue;
    for (const group of GLOSSARY_GROUPS) {
      const applications = effects.filter(effect => effect.type === group.id
        && (!filters.stars || isChampionKitSourceAvailableAtRarity(effect.source, Number(filters.stars)))
        && (group.id !== 'ABILITY'
          || ((!filters.form || effect.effectForm === filters.form) && (!filters.direction || effect.effectDirection === filters.direction))));
      if (!applications.length) continue;
      if (filters.access && (filters.access === 'team') !== applications.every(isSynergyApplication)) continue;
      groups[group.id].push({ id: champion.id, name: champion.name, slug: champion.slug, class: champion.class,
        images: champion.images, obtainable: champion.obtainable, stars: [...stars], applications });
    }
  }
  for (const group of GLOSSARY_GROUPS) groups[group.id].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id - b.id);
  const availableGroups = GLOSSARY_GROUPS.filter(group => available.has(group.id));
  return { groups, availableGroups };
}

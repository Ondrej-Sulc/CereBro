import { createChampionEffectProjector, type ChampionEffect, type ChampionEffectSource, type EffectEvidenceRecord } from '@cerebro/core/domain/champion-effects';
import { isChampionKitSourceAvailableAtRarity } from '@cerebro/core/domain/champion-kit';
import { overviewSourceHash } from '@cerebro/core/domain/champion-overview-summary';
import { getObtainableStarLevels } from './champion-obtainable';
import { getChampionImageUrlOrPlaceholder } from './championHelper';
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
  const q = value('q').trim().slice(0, 100);
  return {
    q, exact: !!q && value('exact') === '1',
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
type GlossaryApplication = ChampionEffect & { signatureRecordId?: number };
export type GlossaryChampion = Omit<GlossaryChampionInput, 'abilities' | 'isPlayable'> & { stars: number[]; applications: GlossaryApplication[] };

// Two legacy Death Immunity links describe surviving a knockout. Validate the original
// owner, link, effect, metadata, partners and text before adjusting the public grouping.
function glossaryApplication(champion: GlossaryChampionInput, effect: ChampionEffect): GlossaryApplication {
  if (effect.type !== 'IMMUNITY' || effect.ability.id !== 740 || effect.championId !== champion.id) return effect;
  const link = champion.abilities.find(row => row.id === effect.id);
  if (!link) return effect;
  const hash = overviewSourceHash({ ...link, name: link.ability.name, synergyChampionIds: effect.synergyChampions.map(p => p.championId) });
  if (hash === 'ebc7fe3142798e41b8d0f3e0ce1896aa3b90af96d55536fbb83d16c498084dc6') {
    // Claire consumes Death Touch to gain a Death Immunity Buff.
    return { ...effect, type: 'ABILITY', effectDirection: 'GAIN', effectForm: 'BUFF', signatureRecordId: 80103 };
  }
  if (hash === '657ad93e842b4bdd06f458c51da861ab5f01360f5a15627af6ef103d9b2be21f') {
    // Kindred survives during Root without gaining a named Death Immunity effect.
    return { ...effect, type: 'ABILITY', effectDirection: 'UNKNOWN', effectForm: 'UNKNOWN', signatureRecordId: 83913 };
  }
  return effect;
}

/** Browse and detail share the same source, evidence and owner-rarity checks. */
function* publicGlossaryEffects(champions: GlossaryChampionInput[], evidence: EffectEvidenceRecord[]) {
  const project = createChampionEffectProjector(evidence);
  for (const champion of champions) {
    const stars = getObtainableStarLevels(champion);
    if (!champion.isPlayable || !stars.length) continue;
    const effects = project(champion.abilities)
      .filter(effect => stars.some(star => isChampionKitSourceAvailableAtRarity(effect.source, star)))
      .map(effect => glossaryApplication(champion, effect));
    yield { champion, stars, effects };
  }
}

function byChampionName(a: { name: string; id: number }, b: { name: string; id: number }) {
  return a.name.localeCompare(b.name, 'en') || a.id - b.id;
}

type Portrait = { id: number; name: string; championClass: string; portrait: string };
export type GlossaryPreview = { group: GlossaryGroup; total: number; champions: Portrait[] };

/** Match the first nonempty detail group. Multiple applications only count once per champion. */
export function projectGlossaryPreviews(champions: GlossaryChampionInput[], evidence: EffectEvidenceRecord[]) {
  const members = new Map<number, Record<GlossaryGroup, Set<GlossaryChampionInput>>>();
  for (const { champion, effects } of publicGlossaryEffects(champions, evidence)) {
    for (const effect of effects) {
      const id = effect.ability.id;
      const groups = members.get(id) ?? { ABILITY: new Set(), IMMUNITY: new Set(), RESISTANCE: new Set() };
      groups[effect.type].add(champion);
      members.set(id, groups);
    }
  }
  // Store artwork once, even when the same champion illustrates many different effects.
  const portraits: Record<number, Portrait> = {};
  const index: Record<number, { group: GlossaryGroup; total: number; ids: number[] }> = {};
  for (const [effectId, groups] of members) {
    for (const { id: group } of GLOSSARY_GROUPS) {
      const total = groups[group].size;
      if (!total) continue;
      const ids = [...groups[group]].sort(byChampionName).slice(0, 3).map(({ id, name, class: championClass, images }) => {
        portraits[id] ??= { id, name, championClass, portrait: getChampionImageUrlOrPlaceholder(images, '64') };
        return id;
      });
      index[effectId] = { group, total, ids };
      break;
    }
  }
  return { index, portraits };
}

export function projectGlossaryChampions(champions: GlossaryChampionInput[], evidence: EffectEvidenceRecord[], effectId: number, filters: GlossaryFilters) {
  const groups: Record<GlossaryGroup, GlossaryChampion[]> = { ABILITY: [], IMMUNITY: [], RESISTANCE: [] };
  const available = new Set<GlossaryGroup>();
  for (const { champion, stars, effects: allEffects } of publicGlossaryEffects(champions, evidence)) {
    // Only valid public sources establish availability, before any user filters.
    const effects = allEffects.filter(effect => effect.ability.id === effectId);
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
  for (const group of GLOSSARY_GROUPS) groups[group.id].sort(byChampionName);
  const availableGroups = GLOSSARY_GROUPS.filter(group => available.has(group.id));
  return { groups, availableGroups };
}

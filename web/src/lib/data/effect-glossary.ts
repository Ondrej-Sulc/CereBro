import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatGameText } from '@cerebro/core/domain/champion-ability-text/renderer';
import { getGameEffectColors } from '@cerebro/core/domain/champion-kit';
import { resistanceEvidenceRecords } from '@cerebro/core/domain/champion-resistance-classification';
import { glossaryCard } from './glossary-card';
import { searchGlossaryCards } from '../glossary-card-search';
import {
  glossaryEffectId, normalizeGlossaryFilters, projectGlossaryChampions, projectGlossaryPreviews,
  type GlossaryFilters, type GlossaryParams, type GlossaryChampionInput, type GlossaryPreview,
} from '../effect-glossary';
import { rankGlossarySearchOptions, type GlossarySearchOption } from '../glossary-search';

const effectSelect = {
  id: true, name: true, description: true, iconUrl: true, gameGlossaryTermId: true,
  gameGlossaryTerm: { select: { description: true, iconUrl: true, raw: true } },
  categories: { select: { id: true, name: true, description: true } },
} as const satisfies Prisma.AbilitySelect;
type EffectRow = Prisma.AbilityGetPayload<{ select: typeof effectSelect }>;
function presentEffect(effect: EffectRow) {
  const description = effect.description?.trim() || effect.gameGlossaryTerm?.description?.trim();
  return { id: effect.id, name: effect.name, description: description ? formatGameText(description) : null,
    iconUrl: effect.iconUrl || effect.gameGlossaryTerm?.iconUrl || null,
    ...getGameEffectColors(effect.gameGlossaryTerm?.raw), categories: effect.categories };
}
export type GlossaryEffect = ReturnType<typeof presentEffect>;

// Preferences only. The live catalog determines membership, artwork and totals.
const preferredExamples = new Map([
  ['damage over time', ['Bleed', 'Shock', 'Incinerate']],
  ['auto-block counters', ['Crush', 'True Accuracy', 'True Sense']],
  ['evasion counters', ['Coldsnap', 'Slow', 'True Strike']],
  ['miss counters', ['Tracking', 'True Focus', 'Vigilance']],
  ['death counters', ['Death Immunity', 'Immortality', 'Indestructible']],
  ['unblockable counters', ['Steadfast', 'Fear', 'Destroy']],
  ['unstoppable counters', ['Decelerate', 'Grit', 'Slow']],
  ['buff control (opponent)', ['Armor Break', 'Nullify', 'Stagger']],
  ['power control (opponent)', ['Enervate', 'Power Drain', 'Power Lock']],
  ['regeneration control (opponent)', ['Acid Burn', 'Heal Block', 'Poison']],
  ['ability accuracy reduction', ['Concussion', 'Disorient', 'Neutralize']],
  ['debuff control (self)', ['Cleanse', 'Tranquilize', 'Purify']],
  ['power control (self)', ['Energize', 'Power Steal', 'Power Gain']],
  ['regeneration (self)', ['Regeneration', 'Rejuvenate', 'Self-Repair']],
]);

function examples(members: GlossaryEffect[], preferred: string[] = []) {
  const picks = new Set<GlossaryEffect>();
  for (const name of preferred) {
    const match = members.find(effect => effect.name === name);
    if (match) picks.add(match);
  }
  // Fill missing slots alphabetically, preferring bound art over fallback symbols.
  for (const effect of [...members.filter(member => member.iconUrl), ...members]) {
    if (picks.size === 3) break;
    picks.add(effect);
  }
  return Array.from(picks, ({ id, name, iconUrl, color }) => ({ id, name, iconUrl, color }));
}

export const getGlossaryEffect = cache(async (identity: string) => {
  const id = glossaryEffectId(identity);
  if (!id) return null;
  const row = await prisma.ability.findUnique({ where: { id }, select: effectSelect });
  return row ? presentEffect(row) : null;
});

export async function loadEffectGlossary(params: GlossaryParams) {
  const filters = normalizeGlossaryFilters({ q: params.q, category: params.category });
  const [catalog, categoryRows, { index, portraits }] = await Promise.all([
    loadCatalogEffects(),
    prisma.abilityCategory.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, description: true } }),
    loadPreviewIndex(),
  ]);
  // Guides know the category name. Resolve it from this catalog so links also
  // work when beta and production allocated different IDs for the same category.
  if (filters.category === null && typeof params.category === 'string') {
    filters.category = categoryRows.find(category => category.name === params.category)?.id ?? null;
  }
  const members = new Map(categoryRows.map(category => [category.id, [] as typeof catalog]));
  for (const row of catalog) {
    for (const category of row.effect.categories) members.get(category.id)?.push(row);
  }
  const categories = categoryRows.map(category => {
    const rows = members.get(category.id)!;
    const key = category.name.toLowerCase().replace(/ \(dot\)$/, '');
    return { ...category, _count: { abilities: rows.length },
      examples: examples(rows.map(row => row.effect), preferredExamples.get(key)) };
  });
  const allExamples = examples(catalog.map(row => row.effect), ['Armor Up', 'Fury', 'Regeneration']);
  const scoped = filters.category ? members.get(filters.category) ?? [] : catalog;
  const searchOptions = scoped.map(row => row.option);
  const matches = filters.q ? rankGlossarySearchOptions(searchOptions, filters.q, searchOptions.length) : searchOptions;
  const previews: Record<number, GlossaryPreview> = {};
  for (const { id } of matches) {
    const preview = index[id];
    if (preview) previews[id] = { group: preview.group, total: preview.total, champions: preview.ids.map(key => portraits[key]) };
  }
  // Reuse the public search projection for browsing. Do not send 800+ duplicate effect objects.
  return { filters, categories, allExamples, catalogTotal: catalog.length, searchOptions, results: { total: matches.length, rows: matches, previews } };
}

// Request-scoped reuse keeps server results and client suggestions on one public catalog projection.
const loadCatalogEffects = cache(async () => {
  const rows = await prisma.ability.findMany({ select: effectSelect, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
  return rows.map(row => {
    const effect = presentEffect(row);
    const nativeDescription = row.gameGlossaryTerm?.description?.trim();
    const searchText = nativeDescription ? formatGameText(nativeDescription) : null;
    const option: GlossarySearchOption = {
      id: effect.id, name: effect.name, description: effect.description, iconUrl: effect.iconUrl,
      color: effect.color, secondaryColor: effect.secondaryColor,
      categories: effect.categories.map(({ id, name }) => ({ id, name })),
      ...(searchText && searchText !== effect.description ? { searchText } : {}),
    };
    return { effect, option };
  }).sort((a, b) => a.effect.name.localeCompare(b.effect.name, 'en') || a.effect.id - b.effect.id);
});

const championSelect = { id: true, name: true, slug: true, class: true, images: true, obtainable: true, isPlayable: true } as const;
const sourceSelect = {
  id: true, championId: true, abilityId: true, source: true, type: true, effectForm: true, effectDirection: true,
  ability: { select: { id: true, name: true } },
  resistances: { select: { effectId: true, sourceHash: true, evidence: true, mechanism: true, percent: true, effect: { select: { id: true, name: true } } } },
} as const satisfies Prisma.ChampionAbilityLinkSelect;

async function readEvidence(links: { resistances: { evidence: unknown }[] }[]) {
  const ids = [...new Set(links.flatMap(link => link.resistances.flatMap(row =>
    resistanceEvidenceRecords(row.evidence)?.map(record => record.recordId) ?? [])))];
  return ids.length ? prisma.championAbilityText.findMany({
    where: { id: { in: ids } }, select: { id: true, championId: true, template: true },
  }) : [];
}

// One public index across searches and categories. Only the counts and example portraits are cached.
const loadPreviewIndex = unstable_cache(async () => {
  const champions = await prisma.champion.findMany({
    where: { isPlayable: true },
    select: {
      ...championSelect,
      abilities: { select: {
        ...sourceSelect,
        synergyChampions: { select: { championId: true, champion: { select: { name: true } } } },
      } },
    },
  });
  const evidence = await readEvidence(champions.flatMap(champion => champion.abilities));
  return projectGlossaryPreviews(champions, evidence);
}, ['glossary-champion-previews-v1'], { revalidate: 300, tags: ['champions', 'champion-details', 'champion-details-shared'] });

export async function readGlossaryChampions(effectId: number, filters: GlossaryFilters, championId?: number) {
  // Only this effect's applications and incoming protections. No roster, player or full champion payloads.
  const links = await prisma.championAbilityLink.findMany({
    where: { ...(championId ? { championId } : {}), champion: { isPlayable: true }, OR: [{ abilityId: effectId }, { resistances: { some: { effectId: effectId } } }] },
    select: {
      ...sourceSelect, champion: { select: championSelect },
      overviewSummary: { select: { text: true, sourceHash: true } },
      synergyChampions: { select: { championId: true, champion: { select: { id: true, name: true, slug: true, images: true, class: true } } } },
    }, orderBy: { id: 'asc' },
  });
  const evidence = await readEvidence(links);
  const championRows = new Map<number, GlossaryChampionInput>();
  for (const link of links) {
    const row = championRows.get(link.championId) ?? { ...link.champion, abilities: [] };
    row.abilities.push(link);
    championRows.set(link.championId, row);
  }
  return { ...projectGlossaryChampions([...championRows.values()], evidence, effectId, filters), links };
}

export async function loadGlossaryDetail(identity: string, params: GlossaryParams) {
  const effect = await getGlossaryEffect(identity);
  if (!effect) return null;
  const filters = normalizeGlossaryFilters(params);
  const projected = await readGlossaryChampions(effect.id, filters);
  const { availableGroups } = projected;
  const groups = {
    ABILITY: projected.groups.ABILITY.map(glossaryCard),
    IMMUNITY: projected.groups.IMMUNITY.map(glossaryCard),
    RESISTANCE: projected.groups.RESISTANCE.map(glossaryCard),
  };
  // Search is local so clearing a search or looking up a teammate never re-reads the kits.
  const matches = searchGlossaryCards(groups, filters.q, filters.exact);
  const selected = availableGroups.find(item => item.id === filters.group)
    ?? availableGroups.find(item => matches[item.id].length)
    ?? availableGroups.at(0);
  const group: typeof filters.group = selected?.id ?? '';
  return { effect, availableGroups, filters: { ...filters, group }, groups };
}
export type GlossaryDetail = NonNullable<Awaited<ReturnType<typeof loadGlossaryDetail>>>;
export type GlossaryCatalog = Awaited<ReturnType<typeof loadEffectGlossary>>;

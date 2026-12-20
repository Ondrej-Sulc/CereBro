import { cache } from 'react';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatGameText, prepareChampionAbilityTextView } from '@cerebro/core/domain/champion-ability-text/renderer';
import { buildChampionKitOverviewEffects, findChampionKitAbilityTarget, getGameEffectColors, groupChampionKitSources, summarizeChampionKitSource } from '@cerebro/core/domain/champion-kit';
import { resistanceEvidenceRecords } from '@cerebro/core/domain/champion-resistance-classification';
import { buildChampionSynergyView } from '@cerebro/core/domain/champion-synergies';
import { glossaryEffectId, glossaryPage, isSynergyApplication, normalizeGlossaryFilters, projectGlossaryChampions, type GlossaryParams, type GlossaryChampionInput } from '../effect-glossary';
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
  const filters = normalizeGlossaryFilters(params);
  const [catalog, categoryRows] = await Promise.all([
    loadCatalogEffects(),
    prisma.abilityCategory.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, description: true } }),
  ]);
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
  const effectsById = new Map(scoped.map(row => [row.effect.id, row.effect]));
  const matches = filters.q ? rankGlossarySearchOptions(searchOptions, filters.q, searchOptions.length) : searchOptions;
  const results = glossaryPage(matches.map(option => effectsById.get(option.id)!), filters.page, 24);
  return { filters: { ...filters, page: results.page }, categories, allExamples, catalogTotal: catalog.length, searchOptions, results };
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
export async function loadGlossaryDetail(identity: string, params: GlossaryParams) {
  const effect = await getGlossaryEffect(identity);
  if (!effect) return null;
  const filters = normalizeGlossaryFilters(params);
  // Only this effect's applications and incoming protections. No roster, player or full champion payloads.
  const links = await prisma.championAbilityLink.findMany({
    where: { champion: { isPlayable: true }, OR: [{ abilityId: effect.id }, { resistances: { some: { effectId: effect.id } } }] },
    include: {
      champion: { select: championSelect }, ability: { select: { id: true, name: true } },
      overviewSummary: { select: { text: true, sourceHash: true } },
      synergyChampions: { include: { champion: { select: { id: true, name: true, slug: true, images: true, class: true } } } },
      resistances: { include: { effect: { select: { id: true, name: true } } } },
    }, orderBy: { id: 'asc' },
  });
  const evidenceIds = [...new Set(links.flatMap(link => link.resistances.flatMap(row => resistanceEvidenceRecords(row.evidence)?.map(record => record.recordId) ?? [])))];
  const evidence = evidenceIds.length ? await prisma.championAbilityText.findMany({ where: { id: { in: evidenceIds } }, select: { id: true, championId: true, template: true } }) : [];
  const championRows = new Map<number, GlossaryChampionInput>();
  for (const link of links) {
    const row = championRows.get(link.championId) ?? { ...link.champion, abilities: [] };
    row.abilities.push(link);
    championRows.set(link.championId, row);
  }
  const { groups, availableGroups } = projectGlossaryChampions([...championRows.values()], evidence, effect.id, filters);
  const selected = availableGroups.find(item => item.id === filters.group)
    ?? availableGroups.find(item => groups[item.id].length)
    ?? availableGroups.at(0);
  const group: typeof filters.group = selected?.id ?? '';
  const results = glossaryPage(group ? groups[group] : [], filters.page, 12);
  const texts = results.rows.length ? await prisma.championAbilityText.findMany({ where: { championId: { in: results.rows.map(row => row.id) } }, select: { id: true, championId: true, title: true, group: true, sortOrder: true, template: true } }) : [];
  const synergyChampionIds = results.rows.filter(row => row.applications.some(isSynergyApplication)).map(row => row.id);
  const synergyRows = synergyChampionIds.length ? await prisma.gameSynergy.findMany({
    where: { enabled: true, members: { some: { championId: { in: synergyChampionIds } } } },
    select: { id: true, name: true, description: true, enabled: true, unique: true, requiredHeroGroups: true,
      members: { select: { role: true, rarity: true, champion: { select: { id: true, name: true, shortName: true, class: true, slug: true, images: true } } } } },
  }) : [];
  const rows = results.rows.map(champion => {
    const view = prepareChampionAbilityTextView({ records: texts.filter(text => text.championId === champion.id) });
    const synergyView = buildChampionSynergyView(synergyRows, champion.id, filters.stars ? Number(filters.stars) : null);
    const applications = champion.applications.map(application => {
      // Reuse Kit overview navigation and its canonical synergy header reader, per actual application.
      const original = links.find(link => link.id === application.id)!;
      const synergy = isSynergyApplication(application);
      const target = !synergy ? findChampionKitAbilityTarget(application.ability.name, application.source ?? '', view)
        ?? findChampionKitAbilityTarget(original.ability.name, application.source ?? '', view) : null;
      const kitInput = { ...application, synergyChampions: application.synergyChampions.map(partner => ({ champion: {
        name: partner.champion.name, slug: partner.champion.slug ?? null, images: partner.champion.images, class: partner.champion.class,
      } })) };
      const kitEffect = synergy ? buildChampionKitOverviewEffects([kitInput], new Map())[0] : null;
      const synergySource = kitEffect ? groupChampionKitSources(kitEffect, view, [...synergyView.owned, ...synergyView.incoming])[0]?.synergies[0] : undefined;
      const synergyLink = synergySource?.links[0];
      const requirements = synergySource?.partnerRequirement && synergyLink?.rarities?.length ? {
        ownerStars: synergyLink.rarities, partners: synergySource.partnerRequirement, nonStacking: synergySource.unique === true,
        condition: synergyLink.conditions[0] ?? null,
      } : null;
      const query = new URLSearchParams({ tab: synergy ? 'synergies' : 'abilities' });
      if (filters.stars) query.set('rarity', filters.stars);
      if (target) { query.set('ability', target.recordId); query.set('chapter', target.chapter); }
      if (synergyLink?.synergyId) query.set('synergy', synergyLink.synergyId);
      const anchor = synergyLink?.synergyId ? `#champion-synergy-${encodeURIComponent(synergyLink.synergyId)}` : target ? `#ability-record-${target.recordId}` : '';
      const sourceName = summarizeChampionKitSource(application.source ?? '');
      return { ...application, sourceHref: champion.slug ? `/champions/${champion.slug}?${query}${anchor}` : null,
        sourceLabel: synergy ? 'Synergy requirements' : target ? ['Base kit', 'Conditional'].includes(sourceName) ? 'Read source' : sourceName : 'Full abilities', requirements };
    });
    const synergyInputs = applications.filter(isSynergyApplication).map(application => ({ ...application,
      // A legacy header cannot establish activation requirements. Keep its full condition.
      overviewSummary: application.requirements ? application.overviewSummary : null,
      synergyChampions: application.synergyChampions.map(partner => ({ champion: {
        name: partner.champion.name, slug: partner.champion.slug ?? null, images: partner.champion.images, class: partner.champion.class,
      } })),
    }));
    const synergyEffect = buildChampionKitOverviewEffects(synergyInputs, new Map()).find(item => item.type === group && item.name === effect.name);
    const synergyGroups = synergyEffect ? groupChampionKitSources(synergyEffect, view, [...synergyView.owned, ...synergyView.incoming], { championName: champion.name }) : [];
    return { ...champion, applications, synergySources: synergyEffect && synergyGroups.length ? { effect: synergyEffect, groups: synergyGroups } : null };
  });
  return { effect, availableGroups, filters: { ...filters, group, page: results.page }, counts: { ABILITY: groups.ABILITY.length, IMMUNITY: groups.IMMUNITY.length, RESISTANCE: groups.RESISTANCE.length }, results: { ...results, rows } };
}
export type GlossaryDetail = NonNullable<Awaited<ReturnType<typeof loadGlossaryDetail>>>;
export type GlossaryCatalog = Awaited<ReturnType<typeof loadEffectGlossary>>;

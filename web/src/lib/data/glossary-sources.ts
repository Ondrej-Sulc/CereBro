import { readAbilitySource } from '@cerebro/core/domain/ability-source';
import type { ChampionEffect } from '@cerebro/core/domain/champion-effects';
import { nativeEffectFacts, type EffectFact } from '@cerebro/core/domain/champion-effect-facts';
import { maxSigForRarity } from '../mcoc-prestige';
import { prepareChampionAbilityTextView } from '@cerebro/core/domain/champion-ability-text/renderer';
import { buildChampionKitOverviewEffects, findChampionKitAbilityTarget, groupChampionKitSources,
  readKitSynergyHeader, summarizeChampionKitSource, type ChampionKitSourceGroup } from '@cerebro/core/domain/champion-kit';
import { buildChampionSynergyView } from '@cerebro/core/domain/champion-synergies';
import { groupSynergySourceDisplay, synergySourcePresentation } from '../champion-kit-source-display';
import { getChampionImageUrlOrPlaceholder } from '../championHelper';
import { glossaryEffectId, isSynergyApplication, normalizeGlossaryFilters, type GlossaryParams } from '../effect-glossary';
import { prisma } from '../prisma';
import { readGlossaryChampions } from './effect-glossary';
import { readableSource } from './glossary-card';

function nativeSource(application: ChampionEffect, href: string | null, facts?: EffectFact[]) {
  const { condition, effectForm, effectDirection } = readAbilitySource(application);
  const original = readableSource(condition);
  const summary = readableSource(application.overviewSummary);
  const brief = summary || original;
  let label = summarizeChampionKitSource(application.source ?? '');
  if (label === 'Base kit' || label === 'Conditional') {
    label = summarizeChampionKitSource(brief);
    if (/^start(?:s)? each fight\b/i.test(brief)) label = 'Fight start';
    else if (/^special attacks\b/i.test(brief)) label = 'Special Attacks';
    else if (label === 'Base kit') label = application.type === 'IMMUNITY' ? 'Immunity' : application.type === 'RESISTANCE' ? 'Resistance' : 'Ability';
  }
  return { id: application.id, href, label, effectForm, effectDirection, brief, reviewed: !!summary, ...(facts && { facts }),
    resistance: application.resistance, unlinkedCondition: !href && original !== label && !brief.includes(original) ? original : '' };
}

// Public disclosures need the matched links and conditions, never the source templates or raw grouping keys.
function presentSynergies(effect: ReturnType<typeof buildChampionKitOverviewEffects>[number], groups: ChampionKitSourceGroup[]) {
  return groups.flatMap(group => groupSynergySourceDisplay(group.synergies).map((source, i) => {
    const presentation = synergySourcePresentation(source, group, effect);
    const key = group.key + '-' + i;
    return {
      form: group.effectForm, direction: group.effectDirection,
      presentation,
      source: { ...source, key, references: source.references.map((reference, idx) => ({ ...reference, key: key + '-' + idx })) },
    };
  }));
}

export async function loadGlossaryChampion(identity: string, championIdentity: string, params: GlossaryParams) {
  const effectId = glossaryEffectId(identity);
  const championId = glossaryEffectId(championIdentity);
  const filters = normalizeGlossaryFilters(params);
  const group = filters.group;
  if (!effectId || !championId || !group) return null;
  const { links, groups } = await readGlossaryChampions(effectId, filters, championId);
  const champion = groups[group].find(row => row.id === championId);
  if (!champion) return null;
  const kit = champion.applications.filter(application => !isSynergyApplication(application));
  const synergy = champion.applications.filter(isSynergyApplication);
  const [records, cards] = await Promise.all([
    prisma.championAbilityText.findMany({ where: { championId }, select: { id: true, championId: true, title: true, group: true, sortOrder: true, template: true } }),
    synergy.length ? prisma.gameSynergy.findMany({
      where: { enabled: true, members: { some: { championId } } },
      select: { id: true, name: true, description: true, enabled: true, unique: true, requiredHeroGroups: true,
        members: { select: { role: true, rarity: true, champion: { select: { id: true, name: true, shortName: true, class: true, slug: true, images: true } } } } },
    }) : [],
  ]);
  const maxSig = maxSigForRarity(Number(filters.stars));
  const view = prepareChampionAbilityTextView({ records, maxSig, sigLevel: maxSig });
  const base = champion.slug ? '/champions/' + champion.slug : null;
  const rarity = filters.stars ? '&rarity=' + filters.stars : '';
  const applications = kit.map(application => {
    const original = links.find(link => link.id === application.id)!;
    // A reviewed signature can describe protection without naming the glossary effect.
    const signature = application.signatureRecordId && view.signaturePanel.records.find(record =>
      record.id === application.signatureRecordId && record.prepared.status === 'ready');
    const target = signature
      ? { recordId: String(signature.id), chapter: 'signature', title: view.signaturePanel.title }
      : findChampionKitAbilityTarget(application.ability.name, application.source ?? '', view)
        ?? findChampionKitAbilityTarget(original.ability.name, application.source ?? '', view);
    const query = new URLSearchParams({ tab: 'abilities' });
    if (filters.stars) query.set('rarity', filters.stars);
    if (target) { query.set('ability', target.recordId); query.set('chapter', target.chapter); }
    const facts = group === 'ABILITY' ? nativeEffectFacts(application.ability.name, target,
      { ...readAbilitySource(application), overviewSummary: application.overviewSummary }, view, { maxSig }) : undefined;
    return nativeSource(application, base && base + '?' + query + (target ? '#ability-record-' + target.recordId : ''), facts);
  });
  const synergyEffect = buildChampionKitOverviewEffects(synergy.map(application => ({
    ...application,
    // Legacy descriptions may contain the only record of a partner or rarity constraint.
    overviewSummary: readKitSynergyHeader(application.source ?? '') ? application.overviewSummary : null,
    synergyChampions: application.synergyChampions.map(({ champion: partner }) => ({ champion: {
      name: partner.name, slug: partner.slug ?? null, class: partner.class,
      images: { p_64: getChampionImageUrlOrPlaceholder(partner.images, '64') },
    } })),
  })), new Map())[0];
  const synergyView = buildChampionSynergyView(cards, championId, filters.stars ? Number(filters.stars) : null);
  const synergyGroups = synergyEffect
    ? groupChampionKitSources(synergyEffect, view, [...synergyView.owned, ...synergyView.incoming], { championName: champion.name }) : [];
  return {
    id: champion.id, group, effectName: champion.applications[0].ability.name,
    applications, synergies: synergyEffect ? presentSynergies(synergyEffect, synergyGroups) : [],
    synergiesHref: base ? base + '?tab=synergies' + rarity : undefined,
  };
}

export type GlossarySources = NonNullable<Awaited<ReturnType<typeof loadGlossaryChampion>>>;

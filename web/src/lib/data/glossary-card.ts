import type { ChampionEffect } from '@cerebro/core/domain/champion-effects';
import { readAbilitySource, type EffectDirection, type EffectForm } from '@cerebro/core/domain/ability-source';
import { formatGameText } from '@cerebro/core/domain/champion-ability-text/renderer';
import { readKitSynergyHeader, summarizeChampionKitSource } from '@cerebro/core/domain/champion-kit';
import { resistanceLabel } from '@cerebro/core/domain/champion-resistance';
import { synergyPartners } from '../champion-kit-source-display';
import { getChampionImageUrlOrPlaceholder } from '../championHelper';
import { isSynergyApplication, type GlossaryChampion } from '../effect-glossary';
import { effectActivation } from '../effect-detail-copy';
import captions from './glossary-captions.json';

// Editorial captions apply only to an exact, current, reviewed summary. A revised or stale
// source automatically falls back to the public source text, regardless of champion or effect.
const reviewedCaptions = new Map(Object.entries(captions));

export function readableSource(text?: string | null) {
  if (!text || /[{}]|\b(?:unresolved|legacy|audit)\b|\b(?:text|link|addition):\s*\d+|\bvalue\s+(?:missing|not recorded)/i.test(text)) return '';
  return formatGameText(text).trim();
}

function sourcePreview(source: ChampionEffect) {
  const header = readKitSynergyHeader(source.source ?? '');
  const raw = header?.condition ?? readAbilitySource(source).condition;
  const legacy = isSynergyApplication(source) && !header;
  const summary = !legacy && readableSource(source.overviewSummary);
  const condition = summary || readableSource(raw);
  const label = summarizeChampionKitSource(raw);
  const awakened = label === 'Signature ability' || /^(?:awakened ability|when awakened|with (?:his|her|their) signature)\b/i.test(condition);
  return { condition, raw, label, awakened, caption: summary && (effectActivation(summary)?.trigger ?? reviewedCaptions.get(summary)) };
}

// A card is an activation hint. Prefer a complete sentence or an explicit trigger over a cut-off paragraph.
// Never rewrite the full source, or infer a trigger from the effect's name or a champion's class.
function activationHint(text: string) {
  // Avoid splitting abbreviations in names like "Mr. Fantastic" or "J. Jonah Jameson".
  const sentence = text.split(/;\s+|(?<=[a-z]{3}\.)\s+(?=[A-Z])/)[0];
  const stem = sentence.replace(/, (?:ignoring|increasing|reducing|dealing|preventing)\b.*/i, '');
  if (stem.length <= 64 && stem.length > 3) return stem;
  if (/\b(?:only|unless|except|instead)\b/i.test(sentence)) return sentence;
  const event = sentence.match(/^((?:when(?:ever)?|on|after|upon|before|while|if|during|at|once) [^,;]{2,56}), /i)?.[1];
  if (event) return event;
  const action = sentence.match(/^((?:Activating |Landing |Each |All |The (?:first|final|last) )?(?:(?:SP[1-3]|Special|Heavy|Medium|Light|Basic|Critical|Well-Timed)(?: Attacks?| Blocks?| Hits?)?|a Special)) (can |may |(?:has|have) a chance to )?(?:grant|inflict|trigger|activate)s?\b/i);
  if (action && !/\b(?:while|if|when|against|after|during|before|with)\b/i.test(sentence)) {
    return action[1] + (action[2] ? ' · Chance' : '');
  }
  return sentence;
}

function triggerText(sources: ReturnType<typeof sourcePreview>[], team: boolean, type: ChampionEffect['type']) {
  // A list of plain attacks is useful as one line. Keep distinct conditions separate in the disclosure.
  if (sources.length > 1 && sources.every(s => /^(?:light|medium|heavy)(?: attacks?)?$|^(?:sp|special(?: attack)?)\s*[123]$/i.test(s.raw))) {
    return [...new Set(sources.map(s => s.raw.replace(/^SP\s*(\d)$/i, 'Special $1')))].join(' · ');
  }
  const first = sources.find(s => s.condition && !s.awakened) ?? sources.find(s => s.condition) ?? sources[0];
  if (first.caption) return first.caption;
  const text = first.condition
    .replace(/^Synergy:\s*/i, '')
    .replace(/^(?:Awakened ability\.|With (?:his|her|their) signature,)\s*/i, '')
    .replace(/^With this (?:non-?stacking )?synergy,\s*/i, '')
    .replace(/\s+/g, ' ').trim();
  if (text && !/^synergy$/i.test(text)) {
    const hint = activationHint(text);
    const short = hint.length > 115 ? hint.slice(0, 115).replace(/\s+\S*$/, '') + '…' : hint;
    return short.charAt(0).toUpperCase() + short.slice(1);
  }
  if (!['Base kit', 'Conditional'].includes(first.label)) return first.label;
  if (team) return 'Check synergy requirements';
  return type === 'IMMUNITY' ? 'Immunity listed in kit' : 'View ability details';
}

function cardPartners(applications: ChampionEffect[]) {
  const all = new Map<number, { name: string; label: string; portrait: string }>();
  const modes = new Set<string>();
  for (const app of applications) {
    if (!isSynergyApplication(app)) continue;
    const entries = app.synergyChampions;
    const members = entries.map(({ champion }) => ({ ...champion, slug: champion.slug ?? null, images: champion.images }));
    const activation = synergyPartners(members, readKitSynergyHeader(app.source ?? '')?.partners);
    modes.add(activation.mode);
    activation.partners.forEach((partner, i) => all.set(entries[i].championId, {
      name: partner.name, label: partner.shortName ?? partner.name,
      portrait: getChampionImageUrlOrPlaceholder(partner.images, '32'),
    }));
  }
  const partners = [...all.values()];
  // Multiple independent single-partner synergies are alternatives. Never flatten mixed AND/OR groups.
  const anyOne = modes.size && [...modes].every(mode => mode === 'SINGLE' || mode === 'OR');
  const label = anyOne && partners.length === 1 ? partners[0].label
    : anyOne ? 'Any 1 of ' + partners.length
    : modes.has('AND') && applications.length === 1 ? 'All ' + partners.length
    : partners.length ? partners.length + ' partners' : modes.size ? 'Synergy' : '';
  return { partners, partnerLabel: label };
}

/** The list never needs entire ability records, game synergy cards or full-resolution image dictionaries. */
export function glossaryCard(champion: GlossaryChampion) {
  const { id, name, slug, applications } = champion;
  const kit = applications.filter(app => !isSynergyApplication(app));
  const team = kit.length === 0;
  const primary = team ? applications : kit;
  const sources = primary.map(sourcePreview);
  const forms = new Map<Exclude<EffectForm, 'UNKNOWN'>, EffectDirection>();
  const resistance = new Set<string>();
  for (const { effectForm, effectDirection, resistance: detail } of primary) {
    if (effectForm !== 'UNKNOWN') {
      const current = forms.get(effectForm);
      forms.set(effectForm, current && current !== effectDirection ? 'UNKNOWN' : effectDirection);
    }
    if (detail) resistance.add(resistanceLabel(detail));
  }
  return {
    id, name, slug, championClass: champion.class, portrait: getChampionImageUrlOrPlaceholder(champion.images, '128'),
    team, trigger: triggerText(sources, team, primary[0].type), awakened: sources.every(s => s.awakened),
    forms: [...forms].map(([form, direction]) => ({ form, direction })),
    resistance: resistance.size > 1 ? 'Varies by source' : [...resistance].at(0),
    ...cardPartners(applications), sourceCount: applications.length,
  };
}

export type GlossaryCard = ReturnType<typeof glossaryCard>;

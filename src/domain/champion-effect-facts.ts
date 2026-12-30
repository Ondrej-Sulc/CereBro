import { prepareChampionAbilityText, type PreparedChampionAbilityText, type PreparedChampionAbilityTextNode, type PreparedChampionAbilityTextView } from './champion-ability-text/renderer';
import type { EffectForm } from './ability-source';
import type { ChampionKitAbilityTarget } from './champion-kit';
import type { ResistanceValueContext } from './champion-resistance-values';
import { buildSynergyCardContent, type ChampionSynergyCard } from './champion-synergies';

/** Small, public display values. Never send templates, curve parameters or evidence notes to the glossary. */
export type EffectFact = { value: string; label: string; detail?: string };
const seconds = (value: string, label = 'Duration'): EffectFact => ({ value: value + 's', label });
const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nodeText(node: PreparedChampionAbilityTextNode, slots = false): string {
  if (node.type === 'color') return node.children.map(child => nodeText(child, slots)).join('');
  if (node.type === 'glossary') return node.label;
  if (node.type === 'text') return node.value;
  if (slots) return `{${node.placeholderIndex}}`;
  // A missing value must not join adjacent words or become zero.
  return node.resolution.status === 'resolved' ? node.resolution.displayValue : '�';
}

function paragraphs(prepared: PreparedChampionAbilityText, slots = false) {
  return prepared.status === 'ready' ? prepared.blocks.map(block => block.children.map(node => nodeText(node, slots)).join('').trim()) : [];
}

// A number elsewhere in the paragraph can be a cooldown, a damage period or another effect.
// Only capture a duration directly attached to the named effect. Keep conditional pairs together.
function duration(name: string, text: string): EffectFact[] | undefined {
  text = text.replace(/(\d)s\b/g, '$1 seconds');
  const term = escape(name);
  if (!term || /(?:up to|at most|at least|per stack|each stack|for every|for each|instead of)\b/i.test(text)) return;
  const timed = new RegExp(`\\b${term}(?: (?:Buff|Debuff|Passive))? for (\\d+(?:\\.\\d+)?) seconds?\\b`, 'i').exec(text);
  const prefixed = new RegExp(`\\b(\\d+(?:\\.\\d+)?)[ -]second ${term}\\b`, 'i').exec(text);
  const match = timed ?? prefixed;
  if (!match || Number(match[1]) <= 0 || (prefixed && /[.\d–-]$/.test(text.slice(0, prefixed.index)))) return;
  const tail = text.slice(match.index + match[0].length);
  const versus = /^\. Against (Mutants|Mystics|Skill|Science|Cosmic|Tech)(?: Champions)? this becomes (\d+(?:\.\d+)?) seconds?\b/i.exec(tail);
  const alternate = /^, or (\d+(?:\.\d+)?) seconds? against (Mutants|Mystics|Skill|Science|Cosmic|Tech)(?: Champions)?\b/i.exec(tail);
  const count = text.match(/\bseconds?\b/gi)?.length;
  if (versus || alternate) {
    if (count !== 2) return;
    return [seconds(match[1], 'Normally'), seconds(versus?.[2] ?? alternate![1], 'vs. ' + (versus?.[1] ?? alternate![2]))];
  }
  if (count !== 1 || /^(?:,? (?:or|to|per|for each|for every|against|if|unless)\b)/i.test(tail)) return;
  const facts = [seconds(match[1])];
  const stacks = /\.\s+Max stacks: (\d+)\.?$/i.exec(tail);
  if (stacks && prefixed && Number(stacks[1]) > 0) facts.push({ value: stacks[1], label: 'Max stacks' });
  return facts;
}

function measuredFacts(name: string, text: string) {
  const timed = duration(name, text);
  if (timed) return timed;
  // The effect itself is indefinite. The timer belongs to its return, not its duration.
  const returns = new RegExp(`\\bindefinite ${escape(name)} (?:Passive|Buff)[^.]*\\. If this ends for any reason it returns after (\\d+(?:\\.\\d+)?) seconds?\\b`, 'i').exec(text);
  if (returns) return [seconds(returns[1], 'To return')];
}

// A target can be shared by two different activations (e.g. a Buff and its retrigger).
// Check the source's own timing before lifting a number out of the selected record.
function agreesWithSource(facts: EffectFact[], source: string, selected: () => string) {
  const timers = facts.filter(f => f.value.endsWith('s'));
  if (!timers.length) return false;
  if (timers.length === 2) {
    const [normal, alternate] = timers.map(f => escape(f.value.slice(0, -1)));
    const opponent = escape(timers[1].label.replace(/^vs\. /, ''));
    return new RegExp(`\\b${normal}(?: seconds?|s),? or ${alternate}(?: seconds?|s)? against ${opponent}\\b`, 'i').test(source);
  }
  const times = [...source.matchAll(/(\d+(?:\.\d+)?|\{\d+\})(?:[ -]seconds?\b|s\b)/gi)];
  if (times.length !== 1) return false;
  const [time] = times;
  if (!time[1].startsWith('{')) return Number(time[1]) === Number(timers[0].value.slice(0, -1));
  // When the source uses a slot, it must be the same duration slot on this record.
  const slot = 'for ' + time[1] + ' seconds';
  return facts[0].label === 'Duration' && source.includes(slot) && selected().includes(slot);
}

/** A ranked navigation link alone is not proof of which activation a timer belongs to. */
export function nativeEffectFacts(name: string, target: ChampionKitAbilityTarget | null,
  { condition: source, effectForm, overviewSummary: summary }: { condition: string; effectForm: EffectForm; overviewSummary?: string | null },
  view: PreparedChampionAbilityTextView, context: ResistanceValueContext = {}): EffectFact[] | undefined {
  if (!target || !summary || !name || /\b(?:uncertain|unverified|unconfirmed|unknown|unresolved|legacy|not confirmed|not known)\b/i.test(summary)) return;
  if (target.chapter !== 'signature' && !/\bseconds?\b|\ds\b|\d+\+/.test(source)) return;
  const panel = [view.signaturePanel, ...view.descriptionPanels].find(p => p.group === target.chapter);
  if (!panel) return;
  const record = panel.records.find(r => String(r.id) === target.recordId);
  if (!record) return;
  const term = new RegExp(`\\b${escape(name)}s?\\b`, 'gi');
  const blocks = paragraphs(record.prepared);
  const hits = blocks.filter(text => text.match(term));
  if (hits.length !== 1) return;
  const text = hits[0];
  // A conversion, immunity or retrigger can point at the original ability with a different form.
  const actualForm = new RegExp(`\\b${escape(name)} (Buff|Passive|Debuff)s?\\b`, 'i').exec(text)?.[1];
  if (actualForm && effectForm !== 'UNKNOWN' && actualForm.toUpperCase() !== effectForm) return;
  if (target.chapter !== 'signature') {
    const threshold = /^At (\d+\+) ([\w-]+): Gain a /i.exec(text);
    if (threshold && source.includes(threshold[1]) && summary.toLowerCase().includes(threshold[2].toLowerCase())) return [{ value: threshold[1], label: threshold[2] }];
    const facts = measuredFacts(name, text);
    const withSlots = () => paragraphs(record.prepared, true)[blocks.indexOf(text)];
    if (!facts || !agreesWithSource(facts, source, withSlots)) return;
    const healing = /\bSelf-Repair Buff healing (\d+(?:\.\d+)?)% of missing Health or (\d+(?:\.\d+)?)% of Max Health, whichever is greater\./i.exec(text);
    if (name === 'Self-Repair' && healing) facts[0].detail = 'Heals ' + healing[1] + '% of missing Health or ' + healing[2] + '% of Max Health, whichever is greater.';
    if (name === 'Pursuit' && /^The first hit cannot be Evaded and grants a non-stacking Pursuit Passive\b/.test(text)) {
      facts[0].detail = 'This hit can’t be Evaded. Pursuit doesn’t stack.';
    }
    if (facts[0].label === 'Duration' && /\b(?:duration (?:decreases?|increases?|reduced|extended)|lasts? longer|shorter|per (?:personal |active )?\w+)\b/i.test(summary)) {
      return [{ ...facts[0], label: 'Base duration' }, ...facts.slice(1)];
    }
    return facts;
  }
  const signature = /\b(?:signature|awakened)\b/i;
  if (!signature.test(summary) || !signature.test(source) || context.sigLevel === 0) return;
  if (panel.records.some(r => r !== record && paragraphs(r.prepared).some(t => t.match(term)))) return;
  const maxSig = context.maxSig ?? 200;
  const levels = context.sigLevel != null && !context.preview ? [context.sigLevel] : [1, maxSig];
  const values: EffectFact[] = [];
  for (const sigLevel of levels) {
    const prepared = prepareChampionAbilityText({ template: record.template, curves: view.selectedCurves, maxSig, sigLevel, stat: context.stat });
    const blocks = paragraphs(prepared).filter(block => block.match(term));
    const facts = blocks.length === 1 && measuredFacts(name, blocks[0]);
    if (!facts || facts.length !== 1 || facts[0].label !== 'Duration') return;
    values.push({ value: facts[0].value, label: 'At Sig ' + sigLevel });
  }
  if (values.length > 1 && values[0].value === values[1].value) return [{ ...values[0], label: 'Duration' }];
  return values;
}

/** Require agreement between the selected recipient's imported bonus and the exact application.
 * A synergy's numeric parameter may describe a different teammate. */
export function synergyEffectFact(effect: string, card: ChampionSynergyCard, condition: string, champion?: string): EffectFact | undefined {
  if (!champion || !effect) return;
  const rows = buildSynergyCardContent(card.description, card.unique).bonuses.filter(row => {
    const target = row.label.map(s => s.text).join('').replace(/:\s*$/, '').trim().toLowerCase();
    return target === champion.toLowerCase() || target === 'synergy champions';
  });
  if (rows.length !== 1) return;
  const text = rows[0].body.map(segment => segment.text).join('').trim();
  const term = new RegExp(`\\b${escape(effect)}s?\\b`, 'gi');
  if (text.match(term)?.length !== 1 || condition.match(term)?.length !== 1) return;
  const chance = new RegExp(`\\b(\\d+(?:\\.\\d+)?)% chance to activate (?:${escape(champion)}['’]s )?${escape(effect)}\\b`, 'i');
  const percent = chance.exec(text)?.[1];
  if (percent && percent === chance.exec(condition)?.[1]) return { value: percent + '%', label: 'Chance' };
  const time = duration(effect, text);
  const recorded = duration(effect, condition);
  if (time?.length === 1 && recorded?.length === 1 && time[0].value === recorded[0].value) return time[0];
}

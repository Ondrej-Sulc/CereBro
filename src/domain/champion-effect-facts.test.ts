import { describe, expect, it } from 'vitest';
import { prepareChampionAbilityTextView } from './champion-ability-text/renderer';
import { nativeEffectFacts, synergyEffectFact } from './champion-effect-facts';

const target = { recordId: '4', chapter: 'base', title: 'Heavy attacks' };
const source = { condition: 'Pursuit for 10s or 16s against Mutants.', overviewSummary: 'Pursuit lasts longer against Mutants.', effectForm: 'PASSIVE' } as const;

function view(...lines: string[]) {
  return prepareChampionAbilityTextView({ records: [{ id: 4, title: target.title, group: 'base', template: {
    raw: lines.join('\n'), blocks: lines.map(value => ({ type: 'paragraph', children: [{ type: 'text', value }] })),
  } }] });
}

const heavy = 'The first hit cannot be Evaded and grants a non-stacking Pursuit Passive for 10 seconds. Against Mutants this becomes 16 seconds.';

describe('effect values attached to a specific game record', () => {
  it('keeps the normal duration and class exception together, ignoring unrelated paragraphs', () => {
    expect(nativeEffectFacts('Pursuit', target, source, view('The cooldown lasts 18 seconds.', heavy))).toEqual([
      { value: '10s', label: 'Normally', detail: 'This hit can’t be Evaded. Pursuit doesn’t stack.' },
      { value: '16s', label: 'vs. Mutants' },
    ]);
  });

  it('does not turn a cooldown or a conditional duration into a fixed timer', () => {
    const row = { ...source, condition: '10 seconds' };
    for (const paragraph of ['Pursuit has a cooldown of 10 seconds.', 'Gain Pursuit for 10s per stack.',
      'Gain Pursuit for 10 seconds or until struck.', 'Gain Pursuit for 10 seconds. Gain Fury for 2 seconds.',
      'Gain Pursuit for 10 seconds against Tech.', 'Gain Pursuit. Gain Fury for 10 seconds.']) {
      expect(nativeEffectFacts('Pursuit', target, row, view(paragraph)), paragraph).toBeUndefined();
    }
    const armor = { condition: 'Armor Up returns after 14s.', overviewSummary: 'Indefinite Armor Up.', effectForm: 'BUFF' } as const;
    expect(nativeEffectFacts('Armor Up', target, armor, view('Gain an indefinite Armor Up Buff. If this ends for any reason it returns after 14 seconds.')))
      .toEqual([{ value: '14s', label: 'To return' }]);
  });

  it('requires a reviewed summary, matching source, form and unique target paragraph', () => {
    const record = view(heavy);
    expect(nativeEffectFacts('Pursuit', null, source, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', { ...target, recordId: '5' }, source, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, overviewSummary: null }, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, overviewSummary: 'The duration is uncertain.' }, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, effectForm: 'BUFF' }, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, condition: 'Pursuit for 10s or 16s against Skill.' }, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, condition: 'Gain Pursuit for 10s.' }, record)).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, source, view(heavy, 'Pursuit activates here too.'))).toBeUndefined();
    expect(nativeEffectFacts('Pursuit', target, { ...source, condition: 'Gain Pursuit for 5 seconds.' }, view('Gain Pursuit for 9 seconds.'))).toBeUndefined();
  });

  it('preserves both healing alternatives and the stack limit', () => {
    const text = 'Gain a 10-second Self-Repair Buff healing 8% of missing Health or 3% of Max Health, whichever is greater. Max stacks: 2.';
    expect(nativeEffectFacts('Self-Repair', target, { condition: text, overviewSummary: 'Heals over time.', effectForm: 'BUFF' }, view(text))).toEqual([
      { value: '10s', label: 'Duration', detail: 'Heals 8% of missing Health or 3% of Max Health, whichever is greater.' },
      { value: '2', label: 'Max stacks' },
    ]);
  });

  it('resolves signature endpoints for previews, the owned level for a roster, and no value for an unawakened build', () => {
    const sig = { ...target, chapter: 'signature' };
    const trigger = { ...source, condition: 'Signature ability grants Pursuit.', overviewSummary: 'With her signature, dash to gain Pursuit.' };
    const template = {
      raw: 'Gain Pursuit Passive for {2} seconds.',
      blocks: [{ type: 'paragraph', children: [
        { type: 'text', value: 'Gain ' }, { type: 'glossary', id: 'pursuit', label: 'Pursuit' },
        { type: 'text', value: ' Passive for ' },
        { type: 'color', color: '16982bff', children: [
          { type: 'value', key: 'placeholder_2', placeholderIndex: 2, source: {
            kind: 'abilityParam', componentId: 'daz_sig_pursuit_200', buffType: 'pursuit', paramName: 'duration',
            display: { precision: 2, multiplier: 1 }, gameBinding: {
              version: 1, slot: 2, value: 1.9314720630645752,
              growth: { coefficient: 0, curve: { id: 'crv_dazzler_200_b', a: 0.06852787733078003, b: 0, c: 0, exponent: 0.8999999761581421 } },
            },
          } },
        ] },
        { type: 'text', value: ' seconds.' },
      ] }],
    };
    const base = { id: 4, group: 'base', title: 'Dash', template };
    const sourceWithSlots = { ...source, condition: 'Gain Pursuit Passive for {2} seconds.' };
    expect(nativeEffectFacts('Pursuit', target, sourceWithSlots, prepareChampionAbilityTextView({ records: [base] }))?.[0].value).toBe('10s');
    const mixed = { ...base, template: { ...template, raw: template.raw + ' Gain Armor Up for {3} seconds.',
      blocks: [...template.blocks, { type: 'paragraph', children: [{ type: 'text', value: 'Gain Armor Up for {3} seconds.' }] }] } };
    expect(nativeEffectFacts('Pursuit', target, { ...sourceWithSlots, condition: 'Gain Pursuit for {3} seconds.' },
      prepareChampionAbilityTextView({ records: [mixed] }))).toBeUndefined();
    const entry = { id: 4, group: 'signature', title: 'Tempo', template };
    const data = prepareChampionAbilityTextView({ records: [entry] });
    expect(nativeEffectFacts('Pursuit', sig, trigger, data)).toEqual([
      { label: 'At Sig 1', value: '2s' }, { label: 'At Sig 200', value: '10s' },
    ]);
    expect(nativeEffectFacts('Pursuit', sig, trigger, data, { sigLevel: 115 })).toEqual([{ label: 'At Sig 115', value: '6.83s' }]);
    expect(nativeEffectFacts('Pursuit', sig, trigger, data, { sigLevel: 0 })).toBeUndefined();
    const ambiguous = prepareChampionAbilityTextView({ records: [entry, { ...entry, id: 9 }] });
    expect(nativeEffectFacts('Pursuit', sig, trigger, ambiguous)).toBeUndefined();
  });
});

describe('synergy details', () => {
  const text = 'Intercepting has a 30% chance to activate Killmonger’s True Strike.';
  const card = { id: 'kings', name: 'Kings', description: `[b]Killmonger:[/b] ${text}\n[b]Black Panther:[/b] Gain True Strike for 10s.`, unique: true, partners: [], iconUrl: null };

  it('only uses a matching bonus for the affected champion', () => {
    expect(synergyEffectFact('True Strike', card, text, 'Killmonger')).toEqual({ value: '30%', label: 'Chance' });
    expect(synergyEffectFact('True Strike', card, 'Gain True Strike for 10 seconds.', 'Black Panther')).toEqual({ value: '10s', label: 'Duration' });
    expect(synergyEffectFact('True Strike', card, text, 'Black Panther')).toBeUndefined();
    expect(synergyEffectFact('True Strike', card, text.replace('30%', '100%'), 'Killmonger')).toBeUndefined();
    expect(synergyEffectFact('True Strike', { ...card, description: card.description + '\n' + card.description }, text, 'Killmonger')).toBeUndefined();
  });
});

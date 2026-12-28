import { expect, it, vi } from 'vitest';
import { createGlossarySearch, rankGlossarySearchOptions, type GlossarySearchOption } from './glossary-search';

it('matches familiar plural effect names against the singular catalog entry', () => {
  const options: GlossarySearchOption[] = ['Bleed', 'Poison', 'Incinerate', 'Shock', 'Rupture'].map((name, index) => ({
    id: index + 1, name, description: null, iconUrl: null, color: '#b8c5d6', secondaryColor: '#263142', categories: [],
  }));
  for (const option of options) expect(rankGlossarySearchOptions(options, `${option.name.toLowerCase()}s`).map(row => row.id)).toEqual([option.id]);
});

const option = (id: number, name: string, description: string | null = null): GlossarySearchOption => ({
  id, name, description, iconUrl: null, color: '#ffffff', secondaryColor: '#222222', categories: [],
});
const effects = [option(1, 'Ability Accuracy Reduction'), option(2, 'Critical Bleed', 'Deals damage over time.'),
  option(3, 'Bleed', 'A damage over time effect.'), option(4, 'Slow', 'Reduces Unstoppable and Evade ability accuracy.')];

it('prioritizes exact names and name prefixes over definition-only matches', () => {
  expect(rankGlossarySearchOptions(effects, 'bleed').map(row => row.id)).toEqual([3, 2]);
  expect(rankGlossarySearchOptions(effects, 'ability accuracy').map(row => row.id)).toEqual([1, 4]);
  expect(rankGlossarySearchOptions(effects, 'damage time').map(row => row.id)).toEqual([3, 2]);
});

it('accepts reordered words, punctuation, accents and familiar spelling variants', () => {
  expect(rankGlossarySearchOptions(effects, 'REDUC abil acc').map(row => row.id)).toEqual([1, 4]);
  expect(rankGlossarySearchOptions([option(5, 'Armour Break'), option(6, 'Réunion Passive')], 'armor break').map(row => row.id)).toEqual([5]);
  expect(rankGlossarySearchOptions([option(6, 'Réunion Passive')], 'reunion passives').map(row => row.id)).toEqual([6]);
  expect(rankGlossarySearchOptions([option(7, 'Bleed Immunity')], 'immune bleed').map(row => row.id)).toEqual([7]);
});

it('keeps distinct IDs and exact numeric terms while bounding suggestions without mutating data', () => {
  const input = [option(3, 'Bleed'), option(8, 'Bleed'), option(9, 'Level 17 Fury'), option(10, 'Level 7 Fury')];
  const before = structuredClone(input);
  expect(rankGlossarySearchOptions(input, 'bleed', 1).map(row => row.id)).toEqual([3]);
  expect(rankGlossarySearchOptions(input, '7 fury').map(row => row.id)).toEqual([10]);
  expect(rankGlossarySearchOptions(input, 'bleed', 20).map(row => row.id)).toEqual([3, 8]);
  expect(rankGlossarySearchOptions(input, '   ')).toEqual([]);
  expect(rankGlossarySearchOptions(input, 'missing')).toEqual([]);
  expect(rankGlossarySearchOptions(input, 'bleed', 0)).toEqual([]);
  expect(input).toEqual(before);
});

it('preserves native-only definition matches without replacing displayed definitions', () => {
  const input = [{ ...option(20, 'Amplify', 'Increases a recorded potency.'), searchText: 'Native definition mentions Charging Heavy.' }];
  expect(rankGlossarySearchOptions(input, 'charging heavy').map(row => row.id)).toEqual([20]);
  expect(input[0].description).toBe('Increases a recorded potency.');
});

it('keeps autocomplete in catalog order across prefixes, edits and mixed-field queries', () => {
  const input = [...effects, option(8, 'Bleed'), option(5, 'Armour Break'), option(6, 'Réunion Passive'),
    { ...option(7, 'Bleed Immunity', 'Level 7'), searchText: 'Charging Heavy' }, option(9, 'Bleed Immunity', 'Level 70')];
  const search = createGlossarySearch(input);
  for (const query of ['b', 'blee', 'bleeds', 'immune bleed', 'bleed 7', '7 charging bleed', 'damage time', '', 'armor', 'reunion passives', 'b']) {
    const expected = rankGlossarySearchOptions(input, query);
    expect(search(query)).toEqual(expected);
    expect(search(query, 1)).toEqual(expected.slice(0, 1));
  }
  expect(search('7 charging bleed')[0]).toBe(input[7]);
});

it('only prepares searchable words when needed and reuses them after clearing the query', () => {
  const name = vi.fn(() => 'Power Gain');
  const description = vi.fn(() => 'Grants energy.');
  const entry = { ...option(1, ''), get name() { return name(); }, get description() { return description(); } };
  const search = createGlossarySearch([entry]);
  for (const query of ['', '  ', '---']) expect(search(query)).toEqual([]);
  for (const limit of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(search('power', limit)).toEqual([]);
  expect(name).not.toHaveBeenCalled();
  expect(search('power')).toHaveLength(1);
  expect(description).not.toHaveBeenCalled();
  expect(search('power en')).toHaveLength(1);
  expect(search('')).toEqual([]);
  expect(search('energy')).toHaveLength(1);
  expect(name).toHaveBeenCalledTimes(1);
  expect(description).toHaveBeenCalledTimes(1);
});

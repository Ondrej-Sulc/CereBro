import type { ChampionEffect } from '@cerebro/core/domain/champion-effects';
import { describe, expect, it } from 'vitest';
import { glossaryCard } from './glossary-card';

const base: ChampionEffect = {
  id: 1, championId: 7, ability: { id: 912, name: 'True Strike' }, type: 'ABILITY',
  source: 'On a Heavy Attack', effectForm: 'BUFF', effectDirection: 'GAIN',
  synergyChampions: [], overviewSummary: null,
};
const partnerA = { championId: 3, champion: { name: 'Alpha' } };
const partnerB = { championId: 4, champion: { name: 'Beta' } };

function card(...applications: ChampionEffect[]) {
  return glossaryCard({
    id: 7, name: 'Champion', slug: 'champion', class: 'TECH', images: {},
    stars: [7], obtainable: ['7*'], applications,
  });
}

function synergy(join: 'OR' | 'AND'): ChampionEffect {
  return { ...base, id: 2, effectForm: 'PASSIVE', synergyChampions: [partnerA, partnerB],
    source: `Synergy: A TEAM (7★) with Alpha (5★) ${join} Beta (6★). On a Light Attack.` };
}

describe('glossary champion summaries', () => {
  it('distinguishes alternatives, required partners and different requirements in separate sources', () => {
    expect(card(synergy('OR')).partnerLabel).toBe('Any 1 of 2');
    expect(card(synergy('AND')).partnerLabel).toBe('All 2');
    const mixed = card(synergy('AND'), { ...synergy('OR'), id: 3 });
    expect(mixed).toMatchObject({ team: true, partnerLabel: '2 partners', sourceCount: 2 });
    expect(mixed.partners.map(p => p.name)).toEqual(['Alpha', 'Beta']);
  });

  it('keeps an optional synergy searchable without changing the built-in trigger or form', () => {
    const result = card(synergy('OR'), base);
    expect(result).toMatchObject({ team: false, trigger: 'On a Heavy Attack', sourceCount: 2 });
    expect(result.forms).toEqual([{ form: 'BUFF', direction: 'GAIN' }]);
    expect(result.partners).toHaveLength(2);
  });

  it('uses the short editorial caption only while the matching summary is current', () => {
    const overviewSummary = 'Awakened ability. Gains True Strike at fight start and when reaching two bars of Power.';
    expect(card({ ...base, overviewSummary })).toMatchObject({
      awakened: true, trigger: 'At fight start and when you reach 2 bars of Power.',
    });
    expect(card({ ...base, overviewSummary: 'Awakened ability. Only at fight start.' }).trigger).toBe('Only at fight start.');
    expect(card({ ...base, source: 'Duration: {3} seconds' }).trigger).not.toContain('{3}');
  });

  it('does not imply a signature requirement when another source works without it', () => {
    const signature = { ...base, id: 3, overviewSummary: 'Awakened ability. Only at fight start.' };
    expect(card(signature, base)).toMatchObject({ awakened: false, trigger: 'On a Heavy Attack' });
  });
});

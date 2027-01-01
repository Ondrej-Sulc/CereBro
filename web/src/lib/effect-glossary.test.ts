import { describe, expect, it, vi } from 'vitest';
import { glossaryEffectId, glossaryHref, normalizeGlossaryFilters, projectGlossaryChampions, projectGlossaryPreviews } from './effect-glossary';
import { glossaryCard } from './data/glossary-card';
import { GET } from '../app/api/glossary/[id]/champions/[championId]/route';
import { overviewSourceHash } from '../../../src/domain/champion-overview-summary';
import type { ChampionEffectSource } from '../../../src/domain/champion-effects';
import { resistanceEvidenceHash } from '../../../src/domain/champion-resistance-classification';

const champion = { id: 1, name: 'Test Champion', slug: 'test', class: 'SCIENCE', images: {}, obtainable: ['6*', '7-star'], isPlayable: true };
function link(id = 10, extra: Partial<ChampionEffectSource> = {}): ChampionEffectSource {
  return { id, championId: 1, abilityId: 5, ability: { id: 5, name: 'Bleed' }, type: 'ABILITY', source: 'While blocking', effectForm: 'DEBUFF', effectDirection: 'GAIN', synergyChampions: [], ...extra };
}
const project = (links: ChampionEffectSource[], query = {}) => projectGlossaryChampions([{ ...champion, abilities: links }], [], 5, normalizeGlossaryFilters(query)).groups;

const db = vi.hoisted(() => ({ championAbilityLink: { findMany: vi.fn() }, championAbilityText: { findMany: vi.fn() } }));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/logger', () => ({ default: { error: vi.fn() } }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

describe('reviewed Death Immunity signatures', () => {
  const ability = { id: 740, name: 'Death Immunity' };
  const claire = { ...champion, id: 504, name: 'Black Widow (Claire Voyant)', slug: 'black-widow-claire-voyant' };
  const kindred = { ...champion, id: 609, name: 'Kindred', slug: 'kindred' };
  const signatures = [
    { champion: claire, id: 16054, record: 80103, form: 'BUFF', direction: 'GAIN',
      source: 'Signature: lethal incoming damage while SP3 Death Touch is active consumes Death Touch and grants Death Immunity. Buff lifetime is unspecified by imported text; its separate healing property restores {1}% Max Health over {2} seconds (healing values unresolved) Death Touch availability is {1} seconds per Charge removed by SP3 (text:80102, separately unresolved); this is not the Death Immunity or healing lifetime.',
      summary: 'With signature unlocked, lethal incoming damage while SP3 Death Touch is active consumes Death Touch and grants Death Immunity.' },
    { champion: kindred, id: 23414, record: 83913, form: 'UNKNOWN', direction: 'UNKNOWN',
      source: 'Signature ability; once-per-fight Root at 5% Health prevents Kindred being knocked out while Root active or attempting activation; delayed to end of opponent Special if triggered during one. Root lasts {2} seconds.',
      summary: "With his signature, limited-use Root at the low-Health threshold prevents Kindred being knocked out while Root is active or attempting activation, with activation delayed until an opponent's ongoing Special ends." },
  ] as const;
  const owners = signatures.map(({ champion, id, form, source, summary }) => {
    const original = link(id, { championId: champion.id, abilityId: ability.id, ability, source,
      type: 'IMMUNITY', effectForm: form, effectDirection: 'UNKNOWN', resistances: [] });
    const sourceHash = overviewSourceHash({ ...original, name: ability.name, synergyChampionIds: [] });
    return { ...champion, abilities: [{ ...original, overviewSummary: { sourceHash, text: summary } }] };
  });

  it('counts both signatures as abilities but only Claire gains a Death Immunity buff', () => {
    const previews = owners.map(owner => ({ ...owner, abilities: owner.abilities.map(row => ({ ...row, overviewSummary: null })) }));
    expect(projectGlossaryPreviews(previews, []).index[740]).toEqual({ group: 'ABILITY', total: 2, ids: [504, 609] });
    const detail = projectGlossaryChampions(owners, [], 740, normalizeGlossaryFilters({}));
    expect(detail.availableGroups.map(group => group.id)).toEqual(['ABILITY']);
    expect(detail.groups.ABILITY.map(glossaryCard)).toMatchObject([
      { id: 504, awakened: true, forms: [{ form: 'BUFF', direction: 'GAIN' }] },
      { id: 609, awakened: true, forms: [] },
    ]);
    const filters = normalizeGlossaryFilters({ group: 'ABILITY', direction: 'GAIN', form: 'BUFF' });
    expect(projectGlossaryChampions(owners, [], 740, filters).groups.ABILITY.map(row => row.id)).toEqual([504]);
    expect(owners.map(owner => owner.abilities[0].type)).toEqual(['IMMUNITY', 'IMMUNITY']);
  });

  it('leaves edited sources, different links and different owners in their original group', () => {
    for (const owner of owners) {
      const original = owner.abilities[0];
      for (const change of [{ source: original.source + ' Edited' }, { id: 99 }, { championId: 99 }, { effectDirection: 'GAIN' as const }]) {
        const input = [{ ...owner, abilities: [{ ...original, ...change }] }];
        expect(projectGlossaryPreviews(input, []).index[740].group).toBe('IMMUNITY');
      }
    }
  });

  it.each(signatures)('links the public disclosure to signature $record without relabeling its source', async entry => {
    const owner = owners.find(row => row.id === entry.champion.id)!;
    db.championAbilityLink.findMany.mockResolvedValue([{ ...owner.abilities[0], champion: entry.champion }]);
    db.championAbilityText.findMany.mockResolvedValue([{ id: entry.record, championId: owner.id,
      title: 'Signature ability', group: 'signature', sortOrder: 1, template: { raw: entry.summary } }]);
    const request = (query: string) => GET(new Request('https://cerebro.test/api/glossary/740/champions/' + owner.id + '?' + query),
      { params: Promise.resolve({ id: '740', championId: String(owner.id) }) });
    const response = await request(entry.direction === 'GAIN' ? 'group=ABILITY&direction=GAIN' : 'group=ABILITY');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ group: 'ABILITY', applications: [{
      id: entry.id, brief: entry.summary, reviewed: true, effectForm: entry.form, effectDirection: entry.direction,
      href: '/champions/' + owner.slug + '?tab=abilities&ability=' + entry.record + '&chapter=signature#ability-record-' + entry.record,
    }] });
    expect((await request('group=IMMUNITY')).status).toBe(404);
    if (owner.id === kindred.id) expect((await request('group=ABILITY&direction=GAIN')).status).toBe(404);
  });
});

describe('effect glossary identities and filters', () => {
  it('uses canonical numeric IDs, so normalized and duplicate names never collide', () => {
    expect(glossaryHref(5)).toBe('/glossary/5');
    expect(glossaryHref(6)).toBe('/glossary/6');
    for (const input of ['0', '01', '-1', 'bleed', '1e2', '2147483648', '5/6']) expect(glossaryEffectId(input)).toBeNull();
    expect(glossaryEffectId('5')).toBe(5);
  });
  it('bounds input and clamps invalid filter values', () => {
    expect(normalizeGlossaryFilters({ q: [' a ', 'ignored'], page: '-5', access: 'other', form: 'BUFF', direction: 'GAIN', stars: '8', group: 'bad' })).toMatchObject({ q: 'a', access: '', form: 'BUFF', direction: 'GAIN', stars: '', group: '' });
  });
  it('accepts only glossary browse return destinations and keeps browse filters separate from champion filters', () => {
    const filters = normalizeGlossaryFilters({ q: 'Gentle', returnTo: '/glossary?category=7&q=bleed&page=2&group=IMMUNITY&returnTo=%2Felsewhere#other' });
    expect(filters).toMatchObject({ q: 'Gentle', returnTo: '/glossary?q=bleed&category=7#effects-results' });
    for (const returnTo of ['https://example.com/glossary', '//example.com/glossary', '/champions', '/glossary/5', '/glossary/../admin', 'javascript:alert(1)']) {
      expect(normalizeGlossaryFilters({ returnTo }).returnTo).toBe('');
    }
    expect(normalizeGlossaryFilters({}).returnTo).toBe('');
    expect(glossaryHref(5, '/glossary?page=3#effect-5')).toBe('/glossary/5?returnTo=%2Fglossary%23effect-5');
    expect(glossaryHref(5, '/glossary#effect-5%22')).toBe('/glossary/5?returnTo=%2Fglossary%23effects-results');
  });
});

describe('public source-bound effect projection', () => {
  it('matches effect/form/direction on the same application without name inference', () => {
    const rows = [link(), link(11, { effectForm: 'BUFF', effectDirection: 'INFLICT' })];
    expect(project(rows, { form: 'DEBUFF', direction: 'INFLICT' }).ABILITY).toHaveLength(0);
    expect(project(rows, { form: 'DEBUFF', direction: 'GAIN' }).ABILITY[0].applications).toHaveLength(1);
  });
  it('keeps multiple actual source applications and required partners distinct', () => {
    const partner = { championId: 2, champion: { name: 'Partner', slug: 'partner' } };
    const rows = project([link(), link(11, { source: 'Synergy: Partner required; while blocking', synergyChampions: [partner] })]).ABILITY;
    expect(rows).toHaveLength(1);
    expect(rows[0].applications.map(source => source.id)).toEqual([10, 11]);
    expect(rows[0].applications[1].synergyChampions).toEqual([partner]);
  });
  it('classifies after the source filters, keeping optional synergies on the native card', () => {
    const team = link(11, { source: 'Synergy: Test', effectForm: 'BUFF' });
    expect(project([link(), team], { access: 'kit' }).ABILITY[0].applications).toHaveLength(2);
    expect(project([link(), team], { access: 'team' }).ABILITY).toHaveLength(0);
    expect(project([link(), team], { access: 'team', form: 'BUFF' }).ABILITY[0].applications.map(a => a.id)).toEqual([11]);
    expect(project([team], { access: 'kit' }).ABILITY).toEqual([]);
  });
  it('never promotes conditional immunity or 100% resistance into unconditional immunity', () => {
    const source = link(12);
    const hash = overviewSourceHash({ ...source, name: source.ability.name, synergyChampionIds: [] });
    const result = project([link(10, { type: 'IMMUNITY', source: 'Only while blocking', effectDirection: 'INFLICT' }),
      { ...source, resistances: [{ effectId: 5, effect: { id: 5, name: 'Bleed' }, mechanism: 'DAMAGE', percent: null, sourceHash: hash, evidence: { version: 1, records: [] } }] }]);
    expect(result.IMMUNITY[0].applications[0]).toMatchObject({ source: 'Only while blocking', effectDirection: 'UNKNOWN' });
    expect(result.RESISTANCE[0].applications[0].resistance?.mechanism).toBe('DAMAGE');
  });
  it('rejects stale summary, changed partners and stale resistance evidence', () => {
    const source = link();
    const hash = overviewSourceHash({ ...source, name: source.ability.name, synergyChampionIds: [] });
    const changed = { ...source, source: 'New condition', overviewSummary: { text: 'Old summary', sourceHash: hash }, resistances: [{ effectId: 5, effect: source.ability, mechanism: 'DAMAGE' as const, percent: null, sourceHash: hash, evidence: { version: 1, records: [] } }] };
    const result = project([changed]);
    expect(result.RESISTANCE).toHaveLength(0);
    expect(result.ABILITY[0].applications[0].overviewSummary).toBeNull();
    const bound = { ...source, overviewSummary: { text: 'Valid summary', sourceHash: hash }, resistances: [{ effectId: 5, effect: source.ability, mechanism: 'DAMAGE' as const, percent: 100, sourceHash: hash, evidence: { version: 1, records: [{ recordId: 90, templateHash: resistanceEvidenceHash({ text: '100%' }) }] } }] };
    const inputs = [{ ...champion, abilities: [bound] }];
    const valid = projectGlossaryChampions(inputs, [{ id: 90, championId: 1, template: { text: '100%' } }], 5, normalizeGlossaryFilters({}));
    expect(valid.groups.RESISTANCE[0].applications[0].resistance?.percent).toBe(100);
    expect(valid.availableGroups.map(group => group.id)).toEqual(['RESISTANCE']);
    const stale = projectGlossaryChampions(inputs, [{ id: 90, championId: 1, template: { text: 'changed' } }], 5, normalizeGlossaryFilters({}));
    expect(stale.groups.RESISTANCE).toHaveLength(0);
    expect(stale.availableGroups.map(group => group.id)).toEqual(['ABILITY']);
    expect(project([{ ...bound, synergyChampions: [{ championId: 2, champion: { name: 'New partner' } }] }]).ABILITY[0].applications[0].overviewSummary).toBeNull();
  });
  it('uses IDs for effect matching and obtainable rarities for public filtering', () => {
    expect(project([link(10, { abilityId: 6, ability: { id: 6, name: 'Bleed' } })]).ABILITY).toHaveLength(0);
    expect(project([link()], { stars: '5' }).ABILITY).toHaveLength(0);
    expect(project([link()], { stars: '7' }).ABILITY).toHaveLength(1);
    expect(projectGlossaryChampions([{ ...champion, isPlayable: false, abilities: [link()] }], [], 5, normalizeGlossaryFilters({})).availableGroups).toHaveLength(0);
    const synergy = link(20, { source: 'Synergy: Test (6★) with Partner (5★): While blocking', synergyChampions: [{ championId: 2, champion: { name: 'Partner' } }] });
    expect(project([synergy], { stars: '7' }).ABILITY).toHaveLength(0);
    expect(project([synergy], { stars: '6' }).ABILITY).toHaveLength(1);
    const impossible = [{ ...champion, obtainable: ['7*'], abilities: [synergy] }];
    expect(projectGlossaryChampions(impossible, [], 5, normalizeGlossaryFilters({})).availableGroups).toHaveLength(0);
  });
});

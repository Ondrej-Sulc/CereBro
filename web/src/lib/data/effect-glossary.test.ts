import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  champion: { findMany: vi.fn() },
  ability: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  abilityCategory: { findMany: vi.fn() }, championAbilityLink: { findMany: vi.fn() }, championAbilityText: { findMany: vi.fn() },
  gameSynergy: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
import { overviewSourceHash } from '@cerebro/core/domain/champion-overview-summary';
import { resistanceEvidenceHash } from '@cerebro/core/domain/champion-resistance-classification';
import { searchGlossaryCards } from '../glossary-card-search';
import { loadGlossaryChampion } from './glossary-sources';
import { getGlossaryEffect, loadEffectGlossary, loadGlossaryDetail } from './effect-glossary';
const effect = { id: 5, name: 'Bleed', description: 'Recorded definition.', iconUrl: null, gameGlossaryTermId: null, gameGlossaryTerm: null, categories: [] };
beforeEach(() => {
  vi.resetAllMocks();
  db.ability.findUnique.mockResolvedValue(effect);
  db.ability.count.mockResolvedValue(50);
  db.ability.findMany.mockResolvedValue([effect]);
  db.champion.findMany.mockResolvedValue([]);
  db.abilityCategory.findMany.mockResolvedValue([]);
  db.championAbilityLink.findMany.mockResolvedValue([]);
  db.championAbilityText.findMany.mockResolvedValue([]);
  db.gameSynergy.findMany.mockResolvedValue([]);
});
describe('glossary read boundaries', () => {
  it('previews distinct eligible champions for matched effects without putting any kits or portraits in search', async () => {
    const application = (id: number, abilityId = 5, source = 'While blocking') => ({
      id, championId: id, abilityId, source, type: 'ABILITY', effectForm: 'DEBUFF', effectDirection: 'INFLICT',
      ability: { id: abilityId, name: abilityId === 5 ? 'Bleed' : 'Shock' }, synergyChampions: [], resistances: [],
    });
    const owner = (id: number, name: string, abilities = [application(id)]) => ({
      id, name, class: 'TECH', slug: name, obtainable: ['7-star'], isPlayable: true, abilities,
      images: { p_64: '/' + id + '.png', hero: '/private-large-image.png' },
    });
    db.ability.findMany.mockResolvedValue([effect, { ...effect, id: 8, name: 'Shock', description: null }]);
    db.champion.findMany.mockResolvedValue([
      owner(9, 'Delta'), owner(7, 'Beta'), owner(2, 'Alpha', [application(2), application(2, 5, 'Heavy hit')]),
      owner(4, 'Charlie', [application(4, 5, 'Synergy: TEAM (7★) with Partner (6★); does not stack: Bleed.')]),
      owner(1, 'Aardvark', [application(1, 5, 'Synergy: TEAM (6★) with Partner (6★); does not stack: Bleed.')]),
      owner(8, 'Abyss', [{ ...application(8), type: 'IMMUNITY' }]),
      { ...owner(10, 'Absent'), obtainable: [] }, { ...owner(11, 'NPC'), isPlayable: false },
      owner(12, 'Other effect', [application(12, 8)]),
    ]);
    const data = await loadEffectGlossary({ q: 'bleed' });
    expect(db.champion.findMany).toHaveBeenCalledTimes(1);
    expect(db.champion.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isPlayable: true } }));
    expect(db.championAbilityLink.findMany).not.toHaveBeenCalled();
    expect(db.championAbilityText.findMany).not.toHaveBeenCalled();
    expect(data.results.previews).toEqual({ 5: { group: 'ABILITY', total: 4, champions: [
      { id: 2, name: 'Alpha', championClass: 'TECH', portrait: '/2.png' },
      { id: 7, name: 'Beta', championClass: 'TECH', portrait: '/7.png' },
      { id: 4, name: 'Charlie', championClass: 'TECH', portrait: '/4.png' },
    ] } });
    expect(JSON.stringify(data.searchOptions)).not.toMatch(/Alpha|portrait|Synergy/);
    expect(data.results.rows[0]).toBe(data.searchOptions[0]);
  });
  it('uses the default detail group and reclassifies stale evidence before choosing portraits', async () => {
    const source = { id: 10, championId: 1, abilityId: 8, name: 'Mitigation', type: 'ABILITY' as const,
      source: 'Blocking', effectForm: 'UNKNOWN' as const, effectDirection: 'UNKNOWN' as const, synergyChampionIds: [] };
    const template = { text: 'Reduce damage by 50%' };
    const link = { ...source, ability: { id: 8, name: source.name }, synergyChampions: [], resistances: [{
      effectId: 5, effect, sourceHash: overviewSourceHash(source), mechanism: 'DAMAGE', percent: 50,
      evidence: { version: 1, records: [{ recordId: 90, templateHash: resistanceEvidenceHash(template) }] },
    }] };
    const owner = { id: 1, name: 'Owner', class: 'SKILL', images: {}, isPlayable: true, obtainable: ['6*'], abilities: [link] };
    db.ability.findMany.mockResolvedValue([effect, { ...effect, id: 8, name: 'Mitigation' }]);
    db.champion.findMany.mockResolvedValue([owner]);
    db.championAbilityText.findMany.mockResolvedValue([{ id: 90, championId: 1, template }]);
    const current = (await loadEffectGlossary({})).results.previews;
    expect(db.championAbilityText.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [90] } } }));
    expect(current[5]).toMatchObject({ group: 'RESISTANCE', total: 1, champions: [{ name: 'Owner' }] });
    expect(current[8]).toBeUndefined();
    db.champion.findMany.mockResolvedValue([owner, { ...owner, id: 2, name: 'Immune', abilities: [
      { ...link, championId: 2, abilityId: 5, ability: effect, type: 'IMMUNITY', resistances: [] },
    ] }]);
    expect((await loadEffectGlossary({})).results.previews[5]).toMatchObject({ group: 'IMMUNITY', total: 1, champions: [{ name: 'Immune' }] });
    db.championAbilityText.findMany.mockResolvedValue([{ id: 90, championId: 1, template: { text: 'Changed' } }]);
    expect((await loadEffectGlossary({})).results.previews[8]).toMatchObject({ group: 'ABILITY', total: 1 });
  });
  it('rejects invalid IDs without database reads and returns missing effects', async () => {
    expect(await getGlossaryEffect('bleed')).toBeNull();
    expect(db.ability.findUnique).not.toHaveBeenCalled();
    db.ability.findUnique.mockResolvedValue(null);
    expect(await loadGlossaryDetail('999', {})).toBeNull();
    expect(db.championAbilityLink.findMany).not.toHaveBeenCalled();
  });
  it('returns every ranked match in the category, even for an old paginated URL', async () => {
    const category = { id: 50, name: 'Damage Over Time', description: 'Public category description.' };
    const effects = Array.from({ length: 52 }, (_, index) => ({ ...effect, id: index + 1, name: `Bleed ${String(index + 1).padStart(2, '0')}`, categories: [category] }));
    db.ability.findMany.mockResolvedValue([...effects, { ...effect, id: 99, name: 'Bleed outside category' }]);
    db.abilityCategory.findMany.mockResolvedValue([{ ...category, _count: { abilities: 52 } }]);
    const data = await loadEffectGlossary({ q: 'blee', category: '50', page: '99999' });
    expect(data.results.total).toBe(52);
    expect(data.results).not.toHaveProperty('pages');
    expect(data.results.rows.map(row => row.id)).toEqual(effects.map(row => row.id));
    expect(data.filters).toMatchObject({ q: 'blee', category: 50 });
    expect(data.searchOptions.map(option => option.id)).toEqual(effects.map(row => row.id));
    expect(data.searchOptions.some(option => option.id === 99)).toBe(false);
    expect(data.catalogTotal).toBe(53);
    expect(data.categories).toMatchObject([{ ...category, _count: { abilities: 52 } }]);
    expect(data.categories[0].examples.map(example => example.id)).toEqual([1, 2, 3]);
  });
  it('resolves a counter guide category against the local catalog and keeps numeric links canonical', async () => {
    const category = { id: 117, name: 'Unblockable Counters', description: 'Block or prevent Unblockable.' };
    db.abilityCategory.findMany.mockResolvedValue([category]);
    db.ability.findMany.mockResolvedValue([
      { ...effect, name: 'Steadfast', categories: [category] },
      { ...effect, id: 8, name: 'Unblockable' },
    ]);
    const named = await loadEffectGlossary({ category: 'Unblockable Counters' });
    expect(named.filters.category).toBe(117);
    expect(named.results.rows.map(row => row.name)).toEqual(['Steadfast']);
    expect(named).toEqual(await loadEffectGlossary({ category: '117' }));
    expect((await loadEffectGlossary({ category: 'Unblockable' })).filters.category).toBeNull();
  });
  it('takes preferred examples only from current members and fills gaps independently of the search', async () => {
    const dot = { id: 105, name: 'Damage Over Time (DoT)', description: null };
    const other = { id: 9, name: 'New category', description: null };
    db.abilityCategory.findMany.mockResolvedValue([dot, other, { ...other, id: 10, name: 'Empty' }]);
    db.ability.findMany.mockResolvedValue([
      { ...effect, id: 1, name: 'Armor Up', categories: [other] },
      { ...effect, id: 2, name: 'Shock', categories: [other] },
      { ...effect, id: 3, name: 'Acid Burn', categories: [dot] },
      { ...effect, id: 4, name: 'Poison', iconUrl: '/poison.svg', categories: [dot, other] },
      { ...effect, categories: [dot], gameGlossaryTerm: { raw: { color_primary: 'f71817' }, iconUrl: '/bleed.svg' } },
      { ...effect, id: 6, name: 'Incinerate', categories: [dot] },
    ]);
    const data = await loadEffectGlossary({ category: '9', q: 'shock' });
    expect(data.results.total).toBe(1);
    expect(data.allExamples.map(item => item.name)).toEqual(['Armor Up', 'Bleed', 'Poison']);
    expect(data.categories.map(category => category._count.abilities)).toEqual([4, 3, 0]);
    expect(data.categories.map(category => category.examples.map(item => item.name))).toEqual([
      ['Bleed', 'Incinerate', 'Poison'], ['Poison', 'Armor Up', 'Shock'], [],
    ]);
    expect(data.categories[0].examples[0]).toEqual({ id: 5, name: 'Bleed', color: '#f71817', iconUrl: '/bleed.svg' });
    expect(db.ability.findMany).toHaveBeenCalledTimes(1);
  });
  it('sends only public effect lookup fields and excludes native raw and category metadata', async () => {
    db.ability.findMany.mockResolvedValue([{ ...effect, categories: [{ id: 50, name: 'Damage Over Time', description: 'Category prose.' }],
      gameGlossaryTermId: 'native-bleed', gameGlossaryTerm: { description: 'Full native definition.', iconUrl: '/bleed.svg', raw: { color_primary: 'f71817', privateTestMarker: 'must-not-project' } } }]);
    const data = await loadEffectGlossary({ q: 'bleed' });
    expect(data.searchOptions).toHaveLength(1);
    const option = data.searchOptions[0];
    expect(option).toMatchObject({ id: 5, name: 'Bleed', description: 'Recorded definition.', iconUrl: '/bleed.svg', color: '#f71817', categories: [{ id: 50, name: 'Damage Over Time' }] });
    expect(Object.keys(option).sort()).toEqual(['categories', 'color', 'description', 'iconUrl', 'id', 'name', 'searchText', 'secondaryColor']);
    expect(JSON.stringify(option)).not.toMatch(/must-not-project|gameGlossaryTerm|Category prose/);
  });
  it('retains searches of displayed and bound native definitions with the same matching as suggestions', async () => {
    db.ability.findMany.mockResolvedValue([
      { ...effect, id: 5, name: 'Protected', description: 'A short reviewed summary.', gameGlossaryTerm: { description: 'Heavy attacks prevent regeneration.', iconUrl: null, raw: {} } },
      { ...effect, id: 6, name: 'Separate', description: 'Unrelated words.' },
    ]);
    const native = await loadEffectGlossary({ q: 'regeneration heavy' });
    expect(native.results.rows.map(row => row.id)).toEqual([5]);
    expect(native.results.rows[0].description).toBe('A short reviewed summary.');
    const reviewed = await loadEffectGlossary({ q: 'reviewed summary' });
    expect(reviewed.results.rows.map(row => row.id)).toEqual([5]);
    const empty = await loadEffectGlossary({ q: 'no-such-definition' });
    expect(empty.results.rows).toEqual([]);
    expect(empty.searchOptions).toHaveLength(2);
    const unknownCategory = await loadEffectGlossary({ category: '999' });
    expect(unknownCategory.searchOptions).toEqual([]);
    expect(unknownCategory.results.total).toBe(0);
  });
  it('avoids duplicating the displayed definition in suggestion search data and keeps blank browsing alphabetical', async () => {
    db.ability.findMany.mockResolvedValue([
      { ...effect, id: 7, name: 'Poison', description: null, gameGlossaryTerm: { description: '  Native definition.  ', iconUrl: null, raw: {} } },
      { ...effect, id: 5, name: 'Bleed', gameGlossaryTerm: { description: effect.description, iconUrl: null, raw: {} } },
    ]);
    const data = await loadEffectGlossary({ q: '   ' });
    expect(data.results.rows.map(row => row.name)).toEqual(['Bleed', 'Poison']);
    expect(data.searchOptions.map(option => option.description)).toEqual(['Recorded definition.', 'Native definition.']);
    expect(data.searchOptions.every(option => !Object.hasOwn(option, 'searchText'))).toBe(true);
  });
  it('restricts details to the exact effect and public champion sources', async () => {
    const data = await loadGlossaryDetail('5', { group: 'IMMUNITY' });
    expect(data?.availableGroups).toEqual([]);
    expect(data?.filters.group).toBe('');
    expect(data?.groups).toEqual({ ABILITY: [], IMMUNITY: [], RESISTANCE: [] });
    expect(db.championAbilityLink.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      champion: { isPlayable: true }, OR: [{ abilityId: 5 }, { resistances: { some: { effectId: 5 } } }],
    } }));
    expect(db.championAbilityText.findMany).not.toHaveBeenCalled();
  });
  it('keeps filtered groups selectable and recovers unavailable deep links with a matching group', async () => {
    const champion = { id: 1, name: 'Owner', slug: 'owner', class: 'SCIENCE', images: {}, obtainable: ['7*'], isPlayable: true };
    const source = { championId: 1, abilityId: 5, source: 'While blocking', effectForm: 'DEBUFF', effectDirection: 'GAIN', ability: effect, champion, synergyChampions: [], resistances: [] };
    const immunity = { ...source, id: 1, type: 'IMMUNITY' };
    db.championAbilityLink.findMany.mockResolvedValue([immunity, { ...source, id: 2, type: 'ABILITY' }]);
    const filtered = await loadGlossaryDetail('5', { group: 'ABILITY', form: 'BUFF' });
    expect(filtered?.availableGroups.map(group => group.id)).toEqual(['ABILITY', 'IMMUNITY']);
    expect(filtered?.groups.IMMUNITY).toHaveLength(1);
    expect(filtered?.groups.RESISTANCE).toEqual([]);
    expect(filtered?.filters.group).toBe('ABILITY');
    expect(filtered?.groups.ABILITY).toEqual([]);
    const fallback = await loadGlossaryDetail('5', { group: 'RESISTANCE', form: 'BUFF' });
    expect(fallback?.filters.group).toBe('IMMUNITY');
    expect(fallback?.groups.IMMUNITY).toHaveLength(1);
    db.championAbilityLink.findMany.mockResolvedValue([immunity, {
      ...source, id: 2, type: 'ABILITY', championId: 2, champion: { ...champion, id: 2, name: 'Owner (Variant)' },
    }]);
    const guide = await loadGlossaryDetail('5', { group: 'RESISTANCE', q: 'Owner', exact: '1' });
    expect(guide?.filters.group).toBe('IMMUNITY');
    const manual = await loadGlossaryDetail('5', { group: 'RESISTANCE', q: 'Owner' });
    expect(manual?.filters.group).toBe('ABILITY');

    db.championAbilityLink.findMany.mockResolvedValue([immunity]);
    const noMatches = await loadGlossaryDetail('5', { group: 'ABILITY', q: 'missing', page: '2' });
    expect(noMatches?.availableGroups.map(group => group.id)).toEqual(['IMMUNITY']);
    expect(noMatches?.filters).toMatchObject({ group: 'IMMUNITY', q: 'missing' });
    expect(searchGlossaryCards(noMatches!.groups, 'missing').IMMUNITY).toEqual([]);
    expect(searchGlossaryCards(noMatches!.groups, '').IMMUNITY).toHaveLength(1);
  });
  it('uses only the explicitly bound imported palette, retaining neutral fallback for absent colors', async () => {
    db.ability.findMany.mockResolvedValue([{ ...effect, gameGlossaryTerm: { description: null, iconUrl: '/bleed.svg', raw: { color_primary: 'f71817', color_secondary: 'fbc6c6' } } },
      { ...effect, id: 6, name: 'Poison', gameGlossaryTerm: null }]);
    const data = await loadEffectGlossary({});
    expect(data.results.rows[0]).toMatchObject({ color: '#f71817', secondaryColor: '#fbc6c6', iconUrl: '/bleed.svg' });
    expect(data.results.rows[1]).toMatchObject({ color: '#b8c5d6', secondaryColor: '#263142', iconUrl: null });
  });
  it('lists every champion without reading kits, then fetches only the requested champion’s applications', async () => {
    const champion = (id: number) => ({ id, name: `Champion ${String(id).padStart(2, '0')}`, slug: `champion-${id}`, class: 'SCIENCE', images: {}, obtainable: ['7*'], isPlayable: true });
    const source = (id: number, championId: number) => ({ id, championId, abilityId: 5, type: 'ABILITY', source: 'While blocking', effectForm: 'DEBUFF', effectDirection: 'GAIN', ability: effect, champion: champion(championId), overviewSummary: null, synergyChampions: [], resistances: [] });
    db.championAbilityLink.findMany.mockResolvedValue([...Array.from({ length: 13 }, (_, index) => source(index + 1, index + 1)), source(14, 1)]);
    const data = await loadGlossaryDetail('5', { page: '2' });
    expect(data?.groups.ABILITY.map(card => card.id)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(data?.groups.ABILITY[0]).toMatchObject({ sourceCount: 2, team: false });
    expect(data?.groups.ABILITY[0]).not.toHaveProperty('applications');
    expect(db.championAbilityText.findMany).not.toHaveBeenCalled();
    expect(db.gameSynergy.findMany).not.toHaveBeenCalled();
    expect(searchGlossaryCards(data!.groups, 'chàmpiON-01').ABILITY).toHaveLength(1);
    const last = await loadGlossaryChampion('5', '13', { group: 'ABILITY' });
    expect(last?.applications[0]).toMatchObject({ label: 'Blocking', href: '/champions/champion-13?tab=abilities' });
    expect(db.championAbilityLink.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ championId: 13 }) }));
    expect(db.championAbilityText.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { championId: 13 } }));
    const first = await loadGlossaryChampion('5', '1', { group: 'ABILITY', stars: '7' });
    expect(first?.applications.map(row => row.id)).toEqual([1, 14]);
    expect(first?.applications[0].href).toContain('&rarity=7');
    expect(await loadGlossaryChampion('5', '1', { group: 'ABILITY', direction: 'INFLICT' })).toBeNull();
    expect(await loadGlossaryChampion('5', '1', { group: 'IMMUNITY' })).toBeNull();
    expect(await loadGlossaryChampion('5', '2', { group: 'ABILITY', stars: '6' })).toBeNull();
  });
  it('groups equivalent synergy variants across applications while retaining every original card link', async () => {
    const champion = { id: 1, name: 'Owner', shortName: 'Owner', slug: 'owner', class: 'SCIENCE', images: {}, obtainable: ['7*'], isPlayable: true };
    const partner = { id: 2, name: 'Partner', shortName: 'Partner', slug: 'partner', class: 'TECH', images: {} };
    const condition = 'While blocking, gain Bleed immunity.';
    db.championAbilityLink.findMany.mockResolvedValue([1, 2].map(level => ({ id: level, championId: 1, abilityId: 5, type: 'IMMUNITY', source: `Synergy: TEST - Lv. ${level} (7\u2605) with Partner (${level + 4}\u2605); does not stack: ${condition}`, effectForm: 'UNKNOWN', effectDirection: 'UNKNOWN', ability: effect, champion, overviewSummary: null, synergyChampions: [{ championId: 2, champion: partner }], resistances: [] })));
    db.gameSynergy.findMany.mockResolvedValue([1, 2].map(level => ({ id: `test-${level}`, name: `TEST - Lv. ${level}`, description: condition, enabled: true, unique: true, requiredHeroGroups: false, members: [{ role: 'OWNER', rarity: 7, champion }, { role: 'REQUIRED', rarity: level + 4, champion: partner }] })));
    const data = await loadGlossaryDetail('5', { group: 'IMMUNITY' });
    const preview = data!.groups.IMMUNITY[0];
    expect(preview).toMatchObject({ team: true, sourceCount: 2, partnerLabel: 'Partner' });
    expect(searchGlossaryCards(data!.groups, 'Partner').IMMUNITY).toEqual([preview]);
    expect(db.gameSynergy.findMany).not.toHaveBeenCalled();
    const details = await loadGlossaryChampion('5', '1', { group: 'IMMUNITY' });
    const display = details!.synergies.map(row => row.source);
    expect(display).toHaveLength(1);
    expect(display[0].conditions).toEqual([condition]);
    expect(display[0].references.map(reference => reference.synergyId)).toEqual(['test-1', 'test-2']);
    expect(display[0].references.map(reference => reference.partnerRarities)).toEqual([[5], [6]]);
    expect(display[0].champions[0].class).toBe('TECH');
    expect(db.championAbilityLink.findMany.mock.calls[0][0].select.synergyChampions.select.champion.select.class).toBe(true);
  });
  it('rejects invalid disclosure IDs and missing source groups before querying the catalog', async () => {
    expect(await loadGlossaryChampion('5', '0001', { group: 'ABILITY' })).toBeNull();
    expect(await loadGlossaryChampion('5', '2147483648', { group: 'ABILITY' })).toBeNull();
    expect(await loadGlossaryChampion('5', '1', {})).toBeNull();
    expect(await loadGlossaryChampion('bleed', '1', { group: 'ABILITY' })).toBeNull();
    expect(db.championAbilityLink.findMany).not.toHaveBeenCalled();
  });
  it('keeps the first header when a longer condition cites another synergy with a different separator', async () => {
    const champion = { id: 1, name: 'Owner', slug: 'owner', class: 'TECH', images: {}, obtainable: ['7*'], isPlayable: true };
    const source = 'Synergy: FIRST (7★) with Partner (6★); does not stack: Duration: {2} seconds. Synergy: ALSO (5★) with Other (4★). More text.';
    db.championAbilityLink.findMany.mockResolvedValue([{ id: 7, championId: 1, abilityId: 5, type: 'ABILITY',
      champion, source, effectForm: 'BUFF', effectDirection: 'GAIN', ability: effect, resistances: [],
      synergyChampions: [{ championId: 2, champion: { name: 'Partner', slug: 'partner', images: {} } }] }]);
    const details = await loadGlossaryChampion('5', '1', { group: 'ABILITY', stars: '7' });
    expect(details?.synergies[0].source.references[0]).toMatchObject({ label: 'First', rarities: [7], partnerRarities: [6] });
    expect(details?.synergies[0].presentation.partners[0].name).toBe('Partner');
    expect(JSON.stringify(details)).not.toContain('{2}');
  });
  it('retains a legacy synergy condition when a shorter summary omits its activation requirements', async () => {
    const champion = { id: 1, name: 'Owner', slug: 'owner', class: 'SCIENCE', images: {}, obtainable: ['7*'], isPlayable: true };
    const source = { id: 10, championId: 1, abilityId: 5, name: 'Bleed', type: 'IMMUNITY' as const, source: 'Synergy: Only while blocking with Partner (6\u2605).', effectForm: 'UNKNOWN' as const, effectDirection: 'UNKNOWN' as const, synergyChampionIds: [2] };
    db.championAbilityLink.findMany.mockResolvedValue([{ ...source, ability: effect, champion, overviewSummary: { text: 'Short copy omitting requirements', sourceHash: overviewSourceHash(source) }, synergyChampions: [{ championId: 2, champion: { name: 'Partner', slug: 'partner', images: {} } }], resistances: [] }]);
    const data = await loadGlossaryDetail('5', { group: 'IMMUNITY' });
    expect(data?.groups.IMMUNITY[0].trigger).toContain('Only while blocking with Partner');
    const details = await loadGlossaryChampion('5', '1', { group: 'IMMUNITY' });
    expect(details?.synergies[0].source.conditions).toEqual([source.source]);
    expect(JSON.stringify(details)).not.toContain('Short copy omitting requirements');
  });
  it('uses Kit synergy matching for exact navigation and correlated rarity requirements', async () => {
    const champion = { id: 1, name: 'Owner', shortName: 'Owner', slug: 'owner', class: 'SCIENCE', images: {}, obtainable: ['6*', '7*'], isPlayable: true };
    const partner = { id: 2, name: 'Partner', shortName: 'Partner', slug: 'partner', class: 'TECH', images: {} };
    db.championAbilityLink.findMany.mockResolvedValue([{ id: 10, championId: 1, abilityId: 5, type: 'IMMUNITY', source: 'Synergy: TEST (6★) with Partner (5★); does not stack: While blocking, gain Bleed immunity.', effectForm: 'UNKNOWN', effectDirection: 'UNKNOWN', ability: effect, champion, overviewSummary: null, synergyChampions: [{ championId: 2, champion: partner }], resistances: [] }]);
    db.gameSynergy.findMany.mockResolvedValue([{ id: 'test-exact', name: 'TEST', description: 'While blocking, gain Bleed immunity.', enabled: true, unique: true, requiredHeroGroups: false, members: [{ role: 'OWNER', rarity: 6, champion }, { role: 'REQUIRED', rarity: 5, champion: partner }] }]);
    const data = await loadGlossaryDetail('5', { group: 'IMMUNITY', stars: '6' });
    expect(data?.groups.IMMUNITY[0].team).toBe(true);
    const details = await loadGlossaryChampion('5', '1', { group: 'IMMUNITY', stars: '6' });
    expect(details?.synergiesHref).toBe('/champions/owner?tab=synergies&rarity=6');
    expect(details).toMatchObject({ effectName: 'Bleed', group: 'IMMUNITY' });
    expect(details?.synergies[0].source).toMatchObject({
      champions: [{ name: 'Partner', slug: 'partner' }], partnerRarities: [5],
      references: [{ synergyId: 'test-exact', rarities: [6] }], conditions: ['While blocking, gain Bleed immunity.'],
    });
    expect(details?.synergies[0].presentation.nonStacking).toBe(true);
    expect((await loadGlossaryDetail('5', { stars: '7' }))?.groups.IMMUNITY).toHaveLength(0);
    expect(await loadGlossaryChampion('5', '1', { group: 'IMMUNITY', stars: '7' })).toBeNull();
  });
});

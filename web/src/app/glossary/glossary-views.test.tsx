// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { GlossaryCatalogView, GlossaryDetailView } from './glossary-views';
import { EffectIconProvider } from '@/components/effect-icon-provider';
import type { GlossarySources } from '@/lib/data/glossary-sources';
import { GlossarySourceRows } from './glossary-champion-sources';
import { groupSynergySourceDisplay, synergySourcePresentation } from '@/lib/champion-kit-source-display';
import type { ChampionKitSourceGroup } from '@/lib/champion-kit';
import { GlossarySearchForm } from './glossary-search-form';
import { GLOSSARY_GROUPS, normalizeGlossaryFilters } from '@/lib/effect-glossary';
import type { GlossaryDetail } from '@/lib/data/effect-glossary';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));

const effect = { id: 5, name: 'Bleed', description: 'A recorded Bleed definition.', iconUrl: null, color: '#ffffff', secondaryColor: '#222222', categories: [] };
function documentFor(html: string) { return new DOMParser().parseFromString(html, 'text/html'); }

function sourceCardDetail(): GlossaryDetail {
  const first: GlossaryDetail['groups']['ABILITY'][number] = {
    id: 1, name: 'Gentle', slug: 'gentle', championClass: 'MUTANT', portrait: '/gentle.png',
    team: false, trigger: 'While blocking.', awakened: false, partnerLabel: '', partners: [],
    forms: [{ form: 'PASSIVE', direction: 'GAIN' }], sourceCount: 1, resistance: undefined,
  };
  return {
    effect, filters: normalizeGlossaryFilters({ group: 'ABILITY' }), availableGroups: [GLOSSARY_GROUPS[0]],
    groups: { ABILITY: [first, { ...first, id: 2, name: 'Heimdall', slug: 'heimdall', championClass: 'COSMIC' }], IMMUNITY: [], RESISTANCE: [] },
  };
}
describe('glossary rendered behavior', () => {
  it('keeps the portrait strip and total in a single effect link and labels protection-only matches', () => {
    const champions = [
      { id: 1, name: 'Gentle', championClass: 'MUTANT', portrait: '/gentle.png' },
      { id: 2, name: 'Heimdall', championClass: 'COSMIC', portrait: '/heimdall.png' },
      { id: 3, name: 'Iron Man', championClass: 'TECH', portrait: '/iron-man.png' },
    ];
    const rows = [effect, { ...effect, id: 6, name: 'Shock' }, { ...effect, id: 7, name: 'Rupture' },
      { ...effect, id: 8, name: 'Unrecorded', description: null }];
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={{ filters: normalizeGlossaryFilters({}),
      categories: [], allExamples: [], catalogTotal: 4, searchOptions: rows, results: { total: 4, rows, previews: {
        5: { group: 'ABILITY', total: 28, champions },
        6: { group: 'IMMUNITY', total: 1, champions: champions.slice(0, 1) },
        7: { group: 'RESISTANCE', total: 2, champions: champions.slice(1) },
      } } }} />));
    const card = doc.querySelector('#effect-5')!;
    expect(card.querySelectorAll('a,button')).toHaveLength(1);
    const link = card.querySelector('a')!;
    expect(link.getAttribute('style')).toContain('--effect-color:#ffffff');
    expect(link.textContent).toContain('28 champions, including Gentle, Heimdall, Iron Man');
    const portraits = Array.from(link.querySelectorAll('[title] img'));
    expect(portraits.map(img => img.parentElement!.title)).toEqual(champions.map(champion => champion.name));
    expect(portraits.every(img => img.getAttribute('loading') === 'lazy')).toBe(true);
    expect(link.querySelector('p')!.compareDocumentPosition(portraits[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(doc.querySelector('#effect-6 a')!.textContent).toContain('1 immune champion, Gentle');
    expect(doc.querySelector('#effect-7 a')!.textContent).toContain('2 resistant champions');
    expect(doc.querySelector('#effect-8 a')!.textContent).toBe('UnrecordedDefinition not recorded');
  });
  it.each([
    ['Unblockable Counters', 'unblockable', 38],
    ['Auto-Block Counters', 'auto-block', 57],
    ['Evasion Counters', 'evade', 131],
    ['Miss Counters', 'miss', 59],
    ['Unstoppable Counters', 'unstoppable', 62],
  ] as const)('links %s to the matching guide independently of catalog IDs', (name, slug, count) => {
    const categories = [{ id: 117, name, description: '', examples: [], _count: { abilities: 6 } }];
    const filters = normalizeGlossaryFilters({ category: '117' });
    const data = { filters, categories, allExamples: [], catalogTotal: 889, searchOptions: [], results: { previews: {}, rows: [effect], total: 6 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data}/>));
    const link = doc.querySelector(`#effects-results a[href="/glossary/guides/${slug}"]`);
    expect(link?.textContent).toBe(`Counter guide · ${count} champions`);
  });
  it('links to both gaining and countering Unblockable without requiring an immunity record', () => {
    const data = { ...sourceCardDetail(), effect: { ...effect, id: 913, name: 'Unblockable' } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    expect(doc.querySelector('a[href="/glossary/guides/unblockable"]')?.textContent).toBe('Counter guide');
    expect(doc.querySelector('a[href="/glossary/guides/abilities-unblockable"]')?.textContent).toBe('Gains guide');
  });
  it('uses recorded badges in the catalog and detail unless an admin supplies an override', () => {
    const recorded = { ...effect, iconUrl: 'https://storage.googleapis.com/champion-images/mcoc/glossary-icons/bleed.svg' };
    const catalog = <GlossaryCatalogView data={{ filters: normalizeGlossaryFilters({}), categories: [], allExamples: [],
      catalogTotal: 1, searchOptions: [], results: { previews: {}, rows: [recorded], total: 1 } }}/>;
    const detail = <GlossaryDetailView data={{ ...sourceCardDetail(), effect: recorded }}/>;
    for (const page of [catalog, detail]) {
      const doc = documentFor(renderToStaticMarkup(page));
      const destination = page === catalog ? '/effect-guides' : '/glossary/guides/bleed';
      expect(doc.querySelector(`a[href="${destination}"]`)?.textContent).toBe(page === catalog ? 'Effect guides' : 'Counter guide');
      expect(doc.querySelector('[data-variant=badge] > img')?.getAttribute('src')).toBe('/api/game-icons/glossary-icons/bleed.svg');
      const override = documentFor(renderToStaticMarkup(
        <EffectIconProvider overrides={{ Bleed: { symbol: 'attack', modifier: 'up' } }}>{page}</EffectIconProvider>
      ));
      expect(override.querySelector('[data-variant=badge][data-effect-icon=override][data-modifier=up]')).not.toBeNull();
      expect(override.querySelector('[data-variant=badge] > img')).toBeNull();
    }
  });
  it('keeps recorded art for names inherited from Object.prototype', () => {
    const data = sourceCardDetail();
    data.effect = { ...effect, name: 'constructor', iconUrl: '/recorded.svg' };
    const detail = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    expect(detail.querySelector('a[href^="/glossary/guides/"]')).toBeNull();
    expect(detail.querySelector('header [data-variant=badge] > img')?.getAttribute('src')).toBe('/recorded.svg');
  });
  it('passes the full scoped autocomplete projection and exact current return state to search', () => {
    const filters = normalizeGlossaryFilters({ q: 'bleed', category: '7', page: '2' });
    const options = [{ ...effect, categories: [{ id: 7, name: 'Damage Over Time' }] }];
    const page = GlossaryCatalogView({ data: { filters, categories: [], allExamples: [], catalogTotal: 883, searchOptions: options,
      results: { previews: {}, rows: [effect], total: 50 } } });
    function findSearch(node: ReactNode): ReactElement<ComponentProps<typeof GlossarySearchForm>> | undefined {
      if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
      if (node.type === GlossarySearchForm) return node as ReactElement<ComponentProps<typeof GlossarySearchForm>>;
      return Children.toArray(node.props.children).map(findSearch).find(Boolean);
    }
    const search = findSearch(page)!;
    expect(search.props.options).toEqual(options);
    expect(search.props.initialQuery).toBe('bleed');
    expect(search.props.categoryId).toBe(7);
    expect(search.props.returnTo).toBe('/glossary?q=bleed&category=7#effects-results');
    expect(search.props.clearHref).toBe('/glossary?category=7#effects-results');
  });
  it('returns from an effect to the same category, search and exact effect, including after detail filters', () => {
    const filters = normalizeGlossaryFilters({ q: 'bleed', category: '7', page: '2' });
    const catalog = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={{ filters, categories: [], allExamples: [], catalogTotal: 883, searchOptions: [],
      results: { previews: {}, rows: [effect], total: 50 } }}/>));
    const href = catalog.querySelector('a:has(h3)')!.getAttribute('href')!;
    const detailUrl = new URL(href, 'https://cerebro.test');
    const returnTo = '/glossary?q=bleed&category=7#effect-5';
    expect(detailUrl.searchParams.get('returnTo')).toBe(returnTo);
    const detail = sourceCardDetail();
    detail.availableGroups = GLOSSARY_GROUPS.slice(0, 2);
    detail.filters = { ...normalizeGlossaryFilters(Object.fromEntries(detailUrl.searchParams)), group: 'ABILITY' };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={detail}/>));
    expect(doc.querySelector('a')?.getAttribute('href')).toBe(returnTo);
    const abilityLink = doc.querySelector('nav[aria-label="Champion effect groups"] a')!;
    expect(abilityLink.getAttribute('aria-label')).toBe('Champions with this effect, 2 champions');
    expect(abilityLink.textContent).toContain('Has effect');
    const groupLink = abilityLink.getAttribute('href')!;
    expect(new URL(groupLink, 'https://cerebro.test').searchParams.get('returnTo')).toBe(returnTo);
    const fields = new FormData(doc.querySelector('form[aria-label="Find champions"]') as HTMLFormElement);
    expect(fields.get('returnTo')).toBe(returnTo);
    const filtered = sourceCardDetail();
    filtered.filters = { ...normalizeGlossaryFilters({ ...Object.fromEntries(Array.from(fields, ([key, value]) => [key, String(value)])), q: 'Gentle', page: '2' }), group: 'ABILITY' };
    const filteredDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={filtered}/>));
    expect(filteredDoc.querySelector('a')?.getAttribute('href')).toBe(returnTo);
    const reset = filteredDoc.querySelector('form[aria-label="Find champions"] a')!.getAttribute('href')!;
    expect(new URL(reset, 'https://cerebro.test').searchParams.get('returnTo')).toBe(returnTo);
    expect(filteredDoc.querySelector('a[rel=next],a[rel=prev]')).toBeNull();
    expect(filteredDoc.querySelectorAll('[data-champion-id]')).toHaveLength(1);
  });
  it('labels the only group without tabs, duplicate counts or single-page navigation', () => {
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={sourceCardDetail()} />));
    expect(doc.querySelector('nav')).toBeNull();
    expect(doc.querySelector('h2')?.textContent).toBe('Champions with this effect');
    expect(doc.body.textContent?.match(/2 champions/g)).toHaveLength(1);
    expect(doc.body.textContent).toContain('About this catalog');
    expect(doc.querySelector('input[name=group]')?.getAttribute('value')).toBe('ABILITY');
  });
  it('keeps the definition, category and full group names accessible in the compact controls', () => {
    const data = sourceCardDetail();
    data.effect = { ...effect, categories: [{ id: 8, name: 'Damage Over Time (DoT)', description: 'Deals damage over time.' }] };
    data.availableGroups = GLOSSARY_GROUPS.slice();
    const rows = (n: number) => Array.from({ length: n }, (_, id) => ({ ...data.groups.ABILITY[0], id: id + 1 }));
    data.groups = { ABILITY: rows(101), IMMUNITY: rows(69), RESISTANCE: rows(25) };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const heading = doc.querySelector('header')!;
    expect(heading.querySelector('h1')?.textContent).toBe('Bleed');
    expect(heading.querySelector('a[href="/glossary?category=8"]')?.textContent).toBe('Damage Over Time (DoT)');
    expect(heading.querySelector('p')?.textContent).toBe(effect.description);
    const tabs = Array.from(doc.querySelectorAll('nav[aria-label="Champion effect groups"] a'));
    expect(tabs.map(tab => tab.getAttribute('aria-label'))).toEqual([
      'Champions with this effect, 101 champions', 'Immune, 69 champions', 'Resistant, 25 champions',
    ]);
    expect(doc.querySelectorAll('[data-champion-id]')).toHaveLength(101);
    expect(doc.querySelector('a[rel=next], a[rel=prev], [name=page]')).toBeNull();
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect(doc.querySelectorAll('input[type="search"]')).toHaveLength(1);
  });
  it('retains both protection tabs and the browse context when search yields no matches', () => {
    const data = sourceCardDetail();
    data.availableGroups = GLOSSARY_GROUPS.slice(1);
    data.groups = { ABILITY: [], IMMUNITY: [], RESISTANCE: [{ ...data.groups.ABILITY[0], name: 'Test' }] };
    const returnTo = '/glossary?q=bleed#effects-results';
    data.filters = { ...data.filters, returnTo, group: 'IMMUNITY', q: 'test' };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const links = Array.from(doc.querySelectorAll('nav[aria-label="Champion effect groups"] a'));
    expect(links.map(link => link.textContent)).toEqual(['Immune0', 'Resistant1']);
    expect(links[0].getAttribute('aria-current')).toBe('page');
    expect(links[1].getAttribute('href')).toContain('q=test&group=RESISTANCE');
    const clear = Array.from(doc.links).find(link => link.textContent === 'Clear champion filters')!;
    expect(Object.fromEntries(new URL(clear.getAttribute('href')!, 'https://cerebro.test').searchParams)).toEqual({ group: 'IMMUNITY', returnTo });
  });
  it('keeps the definition without unusable search or filter controls when no sources exist', () => {
    const data = sourceCardDetail();
    data.availableGroups = [];
    data.filters.group = '';
    data.groups = { ABILITY: [], IMMUNITY: [], RESISTANCE: [] };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    expect(doc.body.textContent).toContain(effect.description);
    expect(doc.body.textContent).toContain('No champion sources recorded');
    expect(doc.querySelector('nav, form, article')).toBeNull();
    expect(doc.body.textContent).not.toContain('Clear champion filters');
  });
  it('keeps a safe glossary fallback for directly opened effects', () => {
    const detail = sourceCardDetail();
    detail.filters = { ...normalizeGlossaryFilters({ returnTo: 'https://example.com' }), group: 'ABILITY' };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={detail}/>));
    expect(doc.querySelector('a')?.getAttribute('href')).toBe('/glossary');
  });
  it('discloses each activation at its own destination with only reviewed gameplay values emphasized', () => {
    const base: GlossarySources['applications'][number] = {
      id: 10, label: 'Special 1', href: '/champions/gentle?tab=abilities&ability=one#ability-record-one',
      effectForm: 'DEBUFF', effectDirection: 'INFLICT', resistance: undefined, unlinkedCondition: '',
      brief: 'Special 1 has a 50% chance for 4 seconds.', reviewed: true,
    };
    const details: GlossarySources = {
      id: 1, group: 'ABILITY', effectName: 'Bleed', synergies: [], synergiesHref: undefined,
      applications: [base, { ...base, id: 11, label: 'Heavy', effectForm: 'PASSIVE', reviewed: false },
        { ...base, id: 12, href: null, label: 'Blocking', brief: 'Gain Bleed.', unlinkedCondition: 'Only after a Heavy.' }],
    };
    const doc = documentFor(renderToStaticMarkup(<GlossarySourceRows champion="Gentle" details={details} />));
    expect(doc.querySelectorAll('[data-source-id]')).toHaveLength(3);
    expect(doc.querySelectorAll('a[href="' + base.href + '"]')).toHaveLength(2);
    expect(doc.querySelector('[data-source-id="10"] a')?.getAttribute('aria-label')).toBe('Special 1 for Gentle · Bleed');
    expect(Array.from(doc.querySelectorAll('p strong'), node => node.textContent)).toEqual(['50%', '4 seconds']);
    expect(doc.querySelector('[data-source-id="11"]')?.textContent).toContain('Passive');
    const unlinked = doc.querySelector('[data-source-id="12"]')!;
    expect(unlinked.querySelector('a')).toBeNull();
    expect(unlinked.textContent).toContain('Only after a Heavy.');
  });
  it('keeps champions with optional synergies in their kit with no duplicate card or inline source dump', () => {
    const data = sourceCardDetail();
    const [kit, team] = data.groups.ABILITY;
    team.team = true;
    team.partnerLabel = 'Patriot';
    kit.partners = team.partners = [{ name: 'Patriot', label: 'Patriot', portrait: '/partner.png' }];
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const cards = doc.querySelectorAll('[data-champion-id]');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Optional synergy');
    expect(cards[1].textContent).toContain('Patriot');
    expect(cards[1].getAttribute('aria-expanded')).toBe('false');
    expect(cards[1].querySelectorAll('img')).toHaveLength(2);
    expect(cards[1].querySelector('[data-form="PASSIVE"]')?.textContent).toBe('Passive');
    expect(doc.querySelector('[data-source-id]')).toBeNull();
    expect(doc.querySelector('a[href="#glossary-team"]')?.textContent).toContain('Synergy (1)');
    expect(doc.querySelector('a[href="#glossary-kit"]')?.textContent).toContain('Kit (1)');
  });
  it('highlights champion portraits with their own class colors independently of the effect color', () => {
    const data = sourceCardDetail();
    data.effect = { ...data.effect, color: '#f97316' };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />));
    const portraits = Array.from(doc.querySelectorAll<HTMLElement>('[data-champion-id]'));
    expect(portraits.map(portrait => portrait.style.getPropertyValue('--champion-color'))).toEqual(['#eab308', '#06b6d4']);
  });
  it('exposes labeled GET filters, deterministic links and recovery from unmatched search', () => {
    const data = { filters: normalizeGlossaryFilters({ q: 'unmatched' }), categories: [], allExamples: [], catalogTotal: 883, searchOptions: [], results: { previews: {}, rows: [], total: 0 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    expect(doc.querySelector('form')?.getAttribute('action')).toBe('/glossary#effects-results');
    expect(doc.querySelector('input[name=q]')?.getAttribute('value')).toBe('unmatched');
    expect(doc.body.textContent).toContain('No effects found');
    expect(doc.querySelector('a[href="/glossary"]')).not.toBeNull();
  });
  it('puts search before the category control and shows a compact list of results', () => {
    const categories = [
      { id: 7, name: 'Death Counters', description: 'Prevent being knocked out.', examples: [], _count: { abilities: 6 } },
      { id: 8, name: 'Damage Over Time', description: '', examples: [], _count: { abilities: 15 } },
    ];
    const data = { filters: normalizeGlossaryFilters({}), categories, allExamples: [], catalogTotal: 20, searchOptions: [], results: { previews: {}, rows: [effect], total: 20 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    const nav = doc.querySelector('nav[aria-label="Effect categories"]');
    expect(nav).not.toBeNull();
    const search = doc.querySelector('form')!;
    const trigger = doc.querySelector('button[data-category-picker]')!;
    expect(doc.querySelector('h1')?.textContent).toBe('Effect glossary');
    expect(doc.querySelector('h1')!.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trigger.getAttribute('aria-label')).toContain('All effects, 20 effects');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(nav!.querySelector('a[href="/glossary?category=7#effects-results"]')?.textContent).toContain('Death');
    expect(nav!.querySelectorAll('a')).toHaveLength(3);
    const results = doc.querySelector('#effects-results')!;
    expect(trigger.compareDocumentPosition(results) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(results.querySelector('h2 + p')?.textContent).toBe('20 effects');
    expect(results.querySelector('li a h3')?.textContent).toBe('Bleed');
    expect(results.querySelector('li a p')?.textContent).toBe(effect.description);
    expect(results.querySelector('li a [data-variant=badge]')).not.toBeNull();
    expect(results.querySelector('li a > svg')).not.toBeNull();
  });
  it('retains the category during search, exposes selection and drops obsolete page parameters on category changes', () => {
    const categories = [{ id: 7, name: 'Death Counters', description: 'Prevent being knocked out.', examples: [], _count: { abilities: 6 } }];
    const filters = normalizeGlossaryFilters({ category: '7', q: 'death', page: '2' });
    const data = { filters, categories, allExamples: [], catalogTotal: 883, searchOptions: [], results: { previews: {}, rows: [effect], total: 50 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    const form = doc.querySelector('form[role=search]')!;
    const fields = new FormData(form as HTMLFormElement);
    expect(fields.get('category')).toBe('7');
    expect(fields.get('q')).toBe('death');
    expect(fields.has('page')).toBe(false);
    expect(doc.querySelector('nav[aria-label="Effect categories"] a[aria-current=page]')?.getAttribute('href')).toBe('/glossary?q=death&category=7#effects-results');
    expect(doc.querySelector('a[rel=next], a[rel=prev], a[href*="page="]')).toBeNull();
    expect(doc.querySelector('a[aria-label="Clear effect search"]')?.getAttribute('href')).toBe('/glossary?category=7#effects-results');
    const picker = doc.querySelector('button[data-category-picker]');
    expect(picker?.getAttribute('aria-expanded')).toBe('false');
    expect(picker?.getAttribute('aria-label')).toContain('Death counters, 6 effects');
    expect(doc.querySelector('#effects-results h2')?.textContent).toBe('Death Counters');
    expect(doc.querySelector('#effects-results a[href^="/glossary/guides/"]')).toBeNull();
    expect(doc.querySelector('#effects-results h2')?.nextElementSibling?.textContent).toBe('50 effects matching “death”');
  });
  it('keeps category context and recovery links for unknown or empty results', () => {
    const filters = normalizeGlossaryFilters({ category: '999', q: 'missing' });
    const data = { filters, categories: [], allExamples: [], catalogTotal: 883, searchOptions: [], results: { previews: {}, rows: [], total: 0 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    expect(doc.querySelector('input[type=hidden][name=category]')?.getAttribute('value')).toBe('999');
    expect(doc.querySelector('#effects-results h2')?.textContent).toBe('Unknown category');
    expect(doc.body.textContent).toContain('No effects found');
    expect(doc.querySelector('a[href="/glossary"]')).not.toBeNull();
    expect(doc.querySelector('button[data-category-picker]')?.getAttribute('aria-expanded')).toBe('false');
  });
  it('pairs related categories, separates scope labels, and retains unknown categories and exact links', () => {
    const categories = [
      { id: 4, name: 'Power Control (Self)', description: '', examples: [], _count: { abilities: 15 } },
      { id: 3, name: 'Power Control (Opponent)', description: '', examples: [], _count: { abilities: 24 } },
      { id: 2, name: 'Damage Over Time (DoT)', description: '', examples: [], _count: { abilities: 27 } },
      { id: 99, name: 'New category', description: '', examples: [], _count: { abilities: 1 } },
    ];
    const original = structuredClone(categories);
    const data = { filters: normalizeGlossaryFilters({}), categories, allExamples: [], catalogTotal: 883, searchOptions: [], results: { previews: {}, rows: [effect], total: 883 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data}/>));
    const choices = Array.from(doc.querySelectorAll('nav[aria-label="Effect categories"] a'));
    expect(choices.map(choice => choice.getAttribute('href'))).toEqual([
      '/glossary#effects-results', '/glossary?category=2#effects-results', '/glossary?category=3#effects-results', '/glossary?category=4#effects-results', '/glossary?category=99#effects-results',
    ]);
    expect(choices[2].getAttribute('aria-label')).toContain('Opponent · Power control, 24 effects');
    expect(choices[3].getAttribute('aria-label')).toContain('Self · Power control, 15 effects');
    expect(choices[4].textContent).toContain('New category');
    expect(categories).toEqual(original);
  });
  it('preserves form and direction while looking at conditional protections', () => {
    const data = sourceCardDetail();
    data.filters.group = 'IMMUNITY';
    data.availableGroups = [GLOSSARY_GROUPS[1]];
    data.groups.IMMUNITY = data.groups.ABILITY;
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />));
    expect(doc.querySelector('nav[aria-label="Champion effect groups"]')).toBeNull();
    expect(doc.querySelector('h2')?.textContent).toBe('Immune');
    expect(doc.querySelector('select[name=direction]')).toBeNull();
    expect(doc.querySelector('select[name=access] option[value=team]')?.textContent).toBe('Needs a teammate');
    expect(doc.querySelector('[aria-label^="Obtainable at"]')).toBeNull();
    const advanced = doc.querySelector('form[aria-label="Find champions"] details:has(select)');
    expect(advanced?.querySelector('summary')?.textContent).toContain('Filters');
    expect(advanced?.hasAttribute('open')).toBe(false);
    expect(advanced?.querySelector('select[name=stars]')).not.toBeNull();
    expect(doc.querySelector('form[aria-label="Find champions"]')?.getAttribute('method')).toBe('get');
    const caveat = Array.from(doc.querySelectorAll('details')).find(detail => detail.textContent?.includes('Immunity can be conditional'));
    expect(caveat?.hasAttribute('open')).toBe(false);
    expect(advanced?.querySelector('button[type=submit]')?.textContent).toContain('Apply filters');
    const scoped: GlossaryDetail = { ...data, availableGroups: [GLOSSARY_GROUPS[0]], filters: { ...data.filters, group: 'ABILITY', q: 'Test', stars: '7', championClass: 'SCIENCE', form: 'DEBUFF', direction: 'INFLICT' } };
    const scopeDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={scoped} />));
    expect(scopeDoc.querySelector('[aria-label="Active champion filters"]')?.textContent).toBe('Science7★DebuffInflictsReset');
    expect(scopeDoc.querySelector('select[name=form] option[value=DEBUFF]')?.hasAttribute('selected')).toBe(true);
    expect(scopeDoc.querySelector('a[href="/glossary/5?group=ABILITY"]')).not.toBeNull();
    expect(scopeDoc.querySelector('details select[name=direction]')).not.toBeNull();
    const protectionDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={{ ...data, filters: { ...scoped.filters, group: 'IMMUNITY' } }} />));
    expect(protectionDoc.querySelector('input[type=hidden][name=form]')?.getAttribute('value')).toBe('DEBUFF');
    expect(protectionDoc.querySelector('[aria-label="Active champion filters"]')?.textContent).toContain('Effect: DebuffEffect: Inflicts');
  });
  it('uses the shared kit synergy display with partner portraits and grouped level links', () => {
    const condition = 'This non-stacking synergy grants temporary Vigilance on Well-Timed Blocks.';
    const partner = { name: 'Patriot', slug: 'patriot', images: {} };
    const group: ChampionKitSourceGroup = { key: 'PASSIVE:GAIN', effectForm: 'PASSIVE', effectDirection: 'GAIN', nativeSources: [], synergies: [1, 2].map(level => ({ key: `teamwork-${level}`, champions: [partner], unique: true, partnerRarities: [level + 4], partnerRequirement: `Patriot (${level + 4}\u2605)`, links: [{ key: `teamwork-${level}`, label: `Teamwork - Lv. ${level}`, synergyId: `teamwork-${level}`, rarities: [6, 7], conditions: [condition] }] })) };
    const details: GlossarySources = {
      id: 1, group: 'ABILITY', effectName: 'Vigilance', applications: [], synergiesHref: '/champions/sam?tab=synergies',
      synergies: groupSynergySourceDisplay(group.synergies).map(source => ({
        form: group.effectForm, direction: group.effectDirection, source,
        presentation: synergySourcePresentation(source, group, { name: 'Vigilance', type: 'ABILITY', iconUrl: null, color: '#fff', secondaryColor: '#000', description: null, sources: [] }),
      })),
    };
    const doc = documentFor(renderToStaticMarkup(<GlossarySourceRows details={details} champion="Sam" />));
    const shared = doc.body;
    expect(shared?.textContent?.split('This synergy grants temporary Vigilance on Well-Timed Blocks.')).toHaveLength(2);
    expect(Array.from(shared!.querySelectorAll('[data-effect-mark]'), mark => mark.textContent)).toEqual(['Passive', 'Gains']);
    expect(shared?.querySelector('p [data-effect-mark]')).toBeNull();
    expect(shared?.querySelector('a[href="/champions/patriot"] img')).not.toBeNull();
    const block = shared?.querySelector('[data-synergy-source]');
    expect(block?.querySelector('h4 a')?.textContent).toBe('Teamwork');
    expect(block?.querySelector('li a')?.textContent).toBe('Patriot');
    expect(block?.textContent).toContain('Synergy with');
    expect(block?.querySelector('footer')?.textContent).toBe('Doesn’t stack');
    expect(block?.textContent).not.toContain('non-stacking');
    for (const level of [1, 2]) expect(shared?.querySelector(`a[href="/champions/sam?tab=synergies#champion-synergy-teamwork-${level}"]`)?.textContent).toBe(`Lv. ${level}`);
    expect(block?.textContent).toContain('Lv. 1Patriot 5★Lv. 2Patriot 6★');
    expect(doc.body.textContent).not.toContain('Requires this champion');
    expect(shared?.closest('details')).toBeNull();
    expect(doc.body.textContent).not.toContain('2 sources');
  });
  it('uses the bound effect palette for identity without changing category meaning or controls', () => {
    const colored = { ...effect, color: '#f71817', secondaryColor: '#fbc6c6', categories: [{ id: 50, name: 'Damage Over Time', description: 'Recorded category' }] };
    const data = { filters: normalizeGlossaryFilters({}), categories: [], allExamples: [], catalogTotal: 1, searchOptions: [], results: { previews: {}, rows: [colored], total: 1 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    const row = doc.querySelector('a:has(h3)');
    expect(row?.querySelector('[data-variant=badge]')?.getAttribute('style')).toContain('color:#f71817');
    expect(row?.textContent).toBe('BleedA recorded Bleed definition.');
    const detail = documentFor(renderToStaticMarkup(<GlossaryDetailView data={{ ...sourceCardDetail(), availableGroups: [...GLOSSARY_GROUPS], effect: colored }} />));
    const category = detail.querySelector('a[href="/glossary?category=50"]');
    expect(category?.textContent).toContain('Damage Over Time');
    expect(category?.querySelector('[data-variant=badge]')).toBeNull();
    const groups = detail.querySelector('nav[aria-label="Champion effect groups"]')!;
    expect(groups.textContent).not.toContain('Has effect');
    expect(groups.querySelector('[data-modifier="immunity"]')).not.toBeNull();
    expect(groups.querySelector('[data-modifier="resistance"]')).not.toBeNull();
  });
});

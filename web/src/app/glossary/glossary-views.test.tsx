// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { GlossaryCatalogView, GlossaryDetailView } from './glossary-views';
import { EffectIconProvider } from '@/components/effect-icon-provider';
import { GlossarySearchForm } from './glossary-search-form';
import { GLOSSARY_GROUPS, normalizeGlossaryFilters } from '@/lib/effect-glossary';
import type { GlossaryDetail } from '@/lib/data/effect-glossary';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));

const effect = { id: 5, name: 'Bleed', description: 'A recorded Bleed definition.', iconUrl: null, color: '#ffffff', secondaryColor: '#222222', categories: [] };
function documentFor(html: string) { return new DOMParser().parseFromString(html, 'text/html'); }

function sourceCardDetail(): GlossaryDetail {
  const application = { id: 40, championId: 1, type: 'ABILITY' as const, ability: { id: 5, name: 'Indestructible' }, source: 'The complete source has a longer native explanation.', effectForm: 'PASSIVE' as const, effectDirection: 'GAIN' as const, overviewSummary: 'Gain Indestructible while blocking.', synergyChampions: [], sourceHref: '/champions/gentle?tab=abilities&ability=one#ability-record-one', sourceLabel: 'Base kit', requirements: null };
  return { effect, filters: { ...normalizeGlossaryFilters({}), group: 'ABILITY' }, availableGroups: [GLOSSARY_GROUPS[0]], counts: { ABILITY: 2, IMMUNITY: 0, RESISTANCE: 0 }, results: { page: 1, pages: 1, total: 2, size: 12, rows: [
    { id: 1, name: 'Gentle', slug: 'gentle', class: 'MUTANT', images: {}, obtainable: ['7*'], stars: [7], synergySources: null, applications: [application] },
    { id: 2, name: 'Heimdall', slug: 'heimdall', class: 'COSMIC', images: {}, obtainable: ['7*'], stars: [7], synergySources: null, applications: [{ ...application, id: 41, championId: 2, sourceHref: '/champions/heimdall?tab=abilities&ability=two#ability-record-two' }] },
  ] } };
}
describe('glossary rendered behavior', () => {
  it('uses recorded badges in the catalog and detail unless an admin supplies an override', () => {
    const recorded = { ...effect, iconUrl: 'https://storage.googleapis.com/champion-images/mcoc/glossary-icons/bleed.svg' };
    const catalog = <GlossaryCatalogView data={{ filters: normalizeGlossaryFilters({}), categories: [], allExamples: [],
      catalogTotal: 1, searchOptions: [], results: { rows: [recorded], page: 1, pages: 1, total: 1, size: 24 } }}/>;
    const detail = <GlossaryDetailView data={{ ...sourceCardDetail(), effect: recorded }}/>;
    for (const page of [catalog, detail]) {
      const doc = documentFor(renderToStaticMarkup(page));
      expect(doc.querySelector('a[href="/glossary/guides/bleed"]')?.textContent).toBe(page === catalog ? 'Effect guides' : 'Counter guide');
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
      results: { rows: [effect], page: 2, pages: 3, total: 50, size: 24 } } });
    function findSearch(node: ReactNode): ReactElement<ComponentProps<typeof GlossarySearchForm>> | undefined {
      if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
      if (node.type === GlossarySearchForm) return node as ReactElement<ComponentProps<typeof GlossarySearchForm>>;
      return Children.toArray(node.props.children).map(findSearch).find(Boolean);
    }
    const search = findSearch(page)!;
    expect(search.props.options).toEqual(options);
    expect(search.props.initialQuery).toBe('bleed');
    expect(search.props.categoryId).toBe(7);
    expect(search.props.returnTo).toBe('/glossary?q=bleed&category=7&page=2#effects-results');
    expect(search.props.clearHref).toBe('/glossary?category=7#effects-results');
  });
  it('returns from an effect to the same category, search and result page, including after detail filters', () => {
    const filters = normalizeGlossaryFilters({ q: 'bleed', category: '7', page: '2' });
    const catalog = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={{ filters, categories: [], allExamples: [], catalogTotal: 883, searchOptions: [],
      results: { rows: [effect], page: 2, pages: 3, total: 50, size: 24 } }}/>));
    const href = catalog.querySelector('a:has(h3)')!.getAttribute('href')!;
    const detailUrl = new URL(href, 'https://cerebro.test');
    const returnTo = '/glossary?q=bleed&category=7&page=2#effects-results';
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
    filtered.results = { ...filtered.results, page: 2, pages: 3, total: 30 };
    const filteredDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={filtered}/>));
    expect(filteredDoc.querySelector('a')?.getAttribute('href')).toBe(returnTo);
    const reset = filteredDoc.querySelector('form[aria-label="Find champions"] a')!.getAttribute('href')!;
    expect(new URL(reset, 'https://cerebro.test').searchParams.get('returnTo')).toBe(returnTo);
    expect(new URL(filteredDoc.querySelector('a[rel=next]')!.getAttribute('href')!, 'https://cerebro.test').searchParams.get('returnTo')).toBe(returnTo);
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
    data.counts = { ABILITY: 101, IMMUNITY: 69, RESISTANCE: 25 };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const heading = doc.querySelector('header')!;
    expect(heading.querySelector('h1')?.textContent).toBe('Bleed');
    expect(heading.querySelector('a[href="/glossary?category=8"]')?.textContent).toBe('Damage Over Time (DoT)');
    expect(heading.querySelector('p')?.textContent).toBe(effect.description);
    const tabs = Array.from(doc.querySelectorAll('nav[aria-label="Champion effect groups"] a'));
    expect(tabs.map(tab => tab.getAttribute('aria-label'))).toEqual([
      'Champions with this effect, 101 champions', 'Immune, 69 champions', 'Resistant, 25 champions',
    ]);
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect(doc.querySelectorAll('input[type="search"]')).toHaveLength(1);
  });
  it('retains both protection tabs and the browse context when search yields no matches', () => {
    const data = sourceCardDetail();
    data.availableGroups = GLOSSARY_GROUPS.slice(1);
    data.counts = { ABILITY: 0, IMMUNITY: 0, RESISTANCE: 1 };
    const returnTo = '/glossary?q=bleed#effects-results';
    data.filters = { ...data.filters, returnTo, group: 'IMMUNITY', q: 'test' };
    data.results = { ...data.results, total: 0, rows: [] };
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
    data.counts = { ABILITY: 0, IMMUNITY: 0, RESISTANCE: 0 };
    data.results = { ...data.results, total: 0, rows: [] };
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
  it('links each activation directly to its champion context even when the original wording differs', () => {
    const data = sourceCardDetail();
    data.filters.stars = '7';
    const exact = '/champions/gentle?tab=abilities&rarity=7&ability=one&chapter=base#ability-record-one';
    const fallback = '/champions/heimdall?tab=abilities&rarity=7';
    data.results.rows[0].applications[0].sourceHref = exact;
    data.results.rows[1].applications[0].sourceHref = fallback;
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />));
    const source = doc.querySelector('[data-source-id="40"]')!;
    expect(source.querySelector(':scope > p')?.textContent).toBe('Gain Indestructible while blocking.');
    expect(source.querySelector('h4 a')?.getAttribute('href')).toBe(exact);
    expect(doc.querySelector('[data-source-id="41"] h4 a')?.getAttribute('href')).toBe(fallback);
    expect(doc.querySelector('[data-source-id] details')).toBeNull();
    expect(doc.body.textContent).not.toContain('The complete source has a longer native explanation.');
  });
  it('keeps a plain trigger and its distinct condition when the champion has no slug', () => {
    const data = sourceCardDetail();
    const champion = data.results.rows[0];
    champion.slug = null;
    const application = champion.applications[0];
    application.sourceHref = null;
    application.sourceLabel = 'Blocking';
    application.source = 'Only during the first 10 seconds.';
    const card = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />)).querySelector('article')!;
    expect(card.querySelector('a, details')).toBeNull();
    expect(card.querySelector('h4 span')?.textContent).toBe('Blocking');
    expect(card.textContent).toContain('Gain Indestructible while blocking.');
    expect(card.textContent).toContain('Only during the first 10 seconds.');
  });
  it('previews distinct forms with their own triggers and keeps sparse applications sharing a destination separate', () => {
    const data = sourceCardDetail();
    const champion = data.results.rows[0];
    const application = { ...champion.applications[0], ability: effect, overviewSummary: null, effectDirection: 'INFLICT' as const };
    const special = '/champions/punisher?tab=abilities&rarity=7&ability=86062&chapter=special1#ability-record-86062';
    Object.assign(champion, { name: 'Punisher', slug: 'punisher', class: 'SKILL' });
    champion.applications = [
      { ...application, id: 1, sourceLabel: 'Critical Hits', effectForm: 'DEBUFF', source: 'Critical Hits inflict Bleed Debuffs.', sourceHref: '#ability-record-86042' },
      { ...application, id: 2, sourceLabel: 'Base kit', effectForm: 'UNKNOWN', effectDirection: 'UNKNOWN', source: 'Special Attacks', sourceHref: special },
      { ...application, id: 3, sourceLabel: 'Signature ability', effectForm: 'PASSIVE', source: 'With his signature, an expiring Bleed may inflict a passive Bleed.', sourceHref: '#ability-record-86068' },
      { ...application, id: 4, sourceLabel: 'Special 1', effectForm: 'DEBUFF', source: 'On SP1 while Unstoppable.', sourceHref: special },
    ];
    const card = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>)).querySelector('article')!;
    expect(card.firstElementChild?.textContent).toBe('PunisherSkill');
    expect(Array.from(card.querySelectorAll(':scope > section > h4'), header => header.textContent)).toEqual([
      'Critical HitsDebuffInflicts', 'Signature abilityPassiveInflicts',
    ]);
    expect(card.querySelector('[data-source-id="1"] a')?.getAttribute('href')).toBe('#ability-record-86042');
    expect(card.querySelector('[data-source-id="3"] a')?.getAttribute('href')).toBe('#ability-record-86068');
    expect(Array.from(card.querySelectorAll(':scope > section > h4 [data-effect-mark]'), mark => mark.textContent)).toEqual(['Debuff', 'Inflicts', 'Passive', 'Inflicts']);
    expect(card.querySelectorAll(':scope > section > h4 [data-effect-mark] svg[aria-hidden="true"]')).toHaveLength(4);
    const more = card.querySelector('details')!;
    expect(more.open).toBe(false);
    expect(more.querySelector('summary')?.textContent).toContain('Special Attacks, Special 1');
    expect(more.querySelector('[data-source-id="2"]')?.textContent).toBe('Special Attacks');
    expect(more.querySelector('[data-source-id="2"] [data-effect-mark]')).toBeNull();
    expect(more.querySelector('[data-source-id="4"] h4')?.textContent).toBe('Special 1DebuffInflicts');
    expect(Array.from(more.querySelectorAll('h4 a'), link => link.getAttribute('href'))).toEqual([special, special]);
  });
  it('emphasizes only reviewed gameplay values beside the trigger link', () => {
    const data = sourceCardDetail();
    const application = data.results.rows[0].applications[0];
    const text = 'Charging Heavy after SP1 grants a 50% chance of Amplify for 4.5s.';
    Object.assign(application, { effectForm: 'BUFF', overviewSummary: text, source: 'Charging Heavy after SP1…',
      sourceLabel: 'Charging Heavy', sourceHref: '/champions/gentle?tab=abilities&rarity=7&ability=heavy&chapter=base#ability-record-heavy' });
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const source = doc.querySelector('[data-source-id="40"]')!;
    expect(source.querySelector('details')).toBeNull();
    expect(source.querySelector('h4 a')?.getAttribute('href')).toBe(application.sourceHref);
    expect(source.querySelector('p')?.textContent).toBe(text);
    expect(Array.from(source.querySelectorAll('strong'), item => item.textContent)).toEqual(['50%', '4.5s']);
  });
  it('omits unsupported metadata and internal evidence without losing a valid link or inventing a trigger', () => {
    const data = sourceCardDetail();
    const application = data.results.rows[0].applications[0];
    Object.assign(application, { source: 'audit {value}', overviewSummary: null, effectForm: 'UNKNOWN', effectDirection: 'UNKNOWN' });
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const source = doc.querySelector('[data-source-id="40"]')!;
    expect(source.textContent).toBe('Ability');
    expect(source.querySelector('a')?.getAttribute('href')).toBe(application.sourceHref);
    expect(source.querySelector('details, p')).toBeNull();
    Object.assign(application, { source: 'While blocking.', overviewSummary: 'unresolved', sourceHref: null, type: 'RESISTANCE', effectDirection: 'GAIN', resistance: { percent: 100, mechanism: 'DURATION' } });
    const protection = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>)).querySelector('[data-source-id="40"]')!;
    expect(protection.querySelector('h4')?.textContent).toBe('Blocking100% duration reduction');
    expect(protection.querySelector('p')?.textContent).toBe('While blocking.');
    expect(protection.querySelector('a, details')).toBeNull();
  });
  it('highlights champion portraits with their own class colors independently of the effect color', () => {
    const data = sourceCardDetail();
    data.effect = { ...data.effect, color: '#f97316' };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />));
    const portraits = Array.from(doc.querySelectorAll<HTMLElement>('article > div:has(> img)'));
    expect(portraits.map(portrait => portrait.style.getPropertyValue('--champion-color'))).toEqual(['#eab308', '#06b6d4']);
    expect(doc.querySelector('a[href="/champions/gentle"]')).not.toBeNull();
    expect(doc.querySelector('a[href="/champions/heimdall"]')).not.toBeNull();
  });
  it('exposes labeled GET filters, deterministic links and recovery from unmatched search', () => {
    const data = { filters: normalizeGlossaryFilters({ q: 'unmatched' }), categories: [], allExamples: [], catalogTotal: 883, searchOptions: [], results: { rows: [], page: 1, pages: 1, total: 0, size: 24 } };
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
    const data = { filters: normalizeGlossaryFilters({}), categories, allExamples: [], catalogTotal: 20, searchOptions: [], results: { rows: [effect], page: 1, pages: 1, total: 20, size: 24 } };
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
  it('retains the category during search, exposes selection and resets pagination on category changes', () => {
    const categories = [{ id: 7, name: 'Death Counters', description: 'Prevent being knocked out.', examples: [], _count: { abilities: 6 } }];
    const filters = normalizeGlossaryFilters({ category: '7', q: 'death', page: '2' });
    const data = { filters, categories, allExamples: [], catalogTotal: 883, searchOptions: [], results: { rows: [effect], page: 2, pages: 3, total: 50, size: 24 } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryCatalogView data={data} />));
    const form = doc.querySelector('form[role=search]')!;
    const fields = new FormData(form as HTMLFormElement);
    expect(fields.get('category')).toBe('7');
    expect(fields.get('q')).toBe('death');
    expect(fields.has('page')).toBe(false);
    expect(doc.querySelector('nav[aria-label="Effect categories"] a[aria-current=page]')?.getAttribute('href')).toBe('/glossary?q=death&category=7#effects-results');
    expect(doc.querySelector('a[rel=next]')?.getAttribute('href')).toBe('/glossary?q=death&category=7&page=3');
    expect(doc.querySelector('a[aria-label="Clear effect search"]')?.getAttribute('href')).toBe('/glossary?category=7#effects-results');
    const picker = doc.querySelector('button[data-category-picker]');
    expect(picker?.getAttribute('aria-expanded')).toBe('false');
    expect(picker?.getAttribute('aria-label')).toContain('Death counters, 6 effects');
    expect(doc.querySelector('#effects-results h2')?.textContent).toBe('Death Counters');
    expect(doc.querySelector('#effects-results h2')?.nextElementSibling?.textContent).toBe('50 effects matching “death”');
  });
  it('keeps category context and recovery links for unknown or empty results', () => {
    const filters = normalizeGlossaryFilters({ category: '999', q: 'missing' });
    const data = { filters, categories: [], allExamples: [], catalogTotal: 883, searchOptions: [], results: { rows: [], page: 1, pages: 1, total: 0, size: 24 } };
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
    const data = { filters: normalizeGlossaryFilters({}), categories, allExamples: [], catalogTotal: 883, searchOptions: [], results: { rows: [effect], page: 1, pages: 1, total: 883, size: 24 } };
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
  it('shows conditional protection and required partners with distinct source identities', () => {
    const application = { id: 10, championId: 1, type: 'IMMUNITY' as const, ability: { id: 5, name: 'Bleed' }, source: 'Synergy: Only while blocking with Partner (6★).', effectForm: 'UNKNOWN' as const, effectDirection: 'UNKNOWN' as const, overviewSummary: 'Short copy omitting requirements', synergyChampions: [{ championId: 2, champion: { name: 'Partner', slug: 'partner' } }], sourceHref: '/champions/test?tab=synergies', sourceLabel: 'Synergy requirements', requirements: null };
    const data: GlossaryDetail = { effect, filters: { ...normalizeGlossaryFilters({ group: 'IMMUNITY' }), group: 'IMMUNITY' }, availableGroups: [GLOSSARY_GROUPS[1]], counts: { ABILITY: 0, IMMUNITY: 1, RESISTANCE: 0 }, results: { page: 1, pages: 1, total: 1, size: 12, rows: [{ id: 1, name: 'Test Champion', slug: 'test', class: 'SCIENCE', images: {}, obtainable: ['7*'], stars: [7], synergySources: null, applications: [application, { ...application, id: 11, source: 'While charging Heavy' }] }] } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data} />));
    expect(doc.querySelector('[data-source-id="10"]')?.textContent).toContain('Only while blocking with Partner (6★).');
    expect(doc.querySelector('[data-source-id="11"]')).not.toBeNull();
    expect(doc.querySelector('a[href="/champions/partner"]')).not.toBeNull();
    expect(doc.querySelector('[data-source-id="10"] h4 a[href="/champions/test?tab=synergies"]')).not.toBeNull();
    expect(doc.querySelector('nav[aria-label="Champion effect groups"]')).toBeNull();
    expect(doc.querySelector('h2')?.textContent).toBe('Immune');
    expect(doc.querySelector('select[name=direction]')).toBeNull();
    const identity = doc.querySelector('article > div');
    expect(identity?.textContent).not.toContain('7★');
    expect(identity?.querySelector('[aria-label^="Obtainable at"]')).toBeNull();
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
    expect(scopeDoc.querySelector('[aria-label="Active champion filters"]')?.textContent).toBe('“Test”Science7★DebuffInflictsReset');
    expect(scopeDoc.querySelector('select[name=form] option[value=DEBUFF]')?.hasAttribute('selected')).toBe(true);
    expect(scopeDoc.querySelector('a[href="/glossary/5?group=ABILITY"]')).not.toBeNull();
    expect(scopeDoc.querySelector('details select[name=direction]')).not.toBeNull();
    expect(scopeDoc.querySelector('article > div')?.textContent).not.toContain('7★');
    expect(scopeDoc.querySelector('a[href="/champions/test?rarity=7"]')).not.toBeNull();
    const withRequirements: GlossaryDetail = { ...data, results: { ...data.results, rows: [{ ...data.results.rows[0], applications: [{ ...application, requirements: { ownerStars: [6, 7], partners: 'Partner (5★) OR Other (6★/7★)', nonStacking: true, condition: 'While blocking.' } }] }] } };
    const requirementsDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={withRequirements} />));
    const source = requirementsDoc.querySelector('[data-source-id="10"]');
    expect(source?.textContent).toContain('Synergy partners');
    expect(source?.textContent).toContain('Partner (5★) OR Other (6★/7★)');
    expect(source?.textContent).toContain('Test Champion 6–7★');
    expect(source?.querySelector('[data-synergy-source] footer')?.textContent).toBe('Doesn’t stack');
    expect(source?.querySelector('a[href="/champions/partner"]')).not.toBeNull();
    expect(requirementsDoc.querySelector('article > div')?.textContent).not.toContain('7★');
    const protectionDoc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={{ ...data, filters: { ...scoped.filters, group: 'IMMUNITY' } }} />));
    expect(protectionDoc.querySelector('input[type=hidden][name=form]')?.getAttribute('value')).toBe('DEBUFF');
    expect(protectionDoc.querySelector('[aria-label="Active champion filters"]')?.textContent).toContain('Effect: DebuffEffect: Inflicts');
  });
  it('uses the shared kit synergy display with partner portraits and grouped level links', () => {
    const condition = 'This non-stacking synergy grants temporary Vigilance on Well-Timed Blocks.';
    const partner = { name: 'Patriot', slug: 'patriot', images: {} };
    const application = { id: 10, championId: 1, type: 'ABILITY' as const, ability: { id: 5, name: 'Vigilance' }, source: 'Synergy: TEAMWORK', effectForm: 'PASSIVE' as const, effectDirection: 'GAIN' as const, overviewSummary: null, synergyChampions: [{ championId: 2, champion: partner }], sourceHref: '/champions/sam?tab=synergies', sourceLabel: 'Synergy requirements', requirements: null };
    const data: GlossaryDetail = { effect: { ...effect, name: 'Vigilance' }, filters: { ...normalizeGlossaryFilters({}), group: 'ABILITY' }, availableGroups: [GLOSSARY_GROUPS[0]], counts: { ABILITY: 1, IMMUNITY: 0, RESISTANCE: 0 }, results: { page: 1, pages: 1, total: 1, size: 12, rows: [{ id: 1, name: 'Captain America (Sam Wilson)', slug: 'sam', class: 'TECH', images: {}, obtainable: ['7*'], stars: [7], applications: [application, { ...application, id: 11 }], synergySources: {
      effect: { name: 'Vigilance', type: 'ABILITY', iconUrl: null, color: '#fff', secondaryColor: '#000', description: null, sources: [] },
      groups: [{ key: 'PASSIVE:GAIN', effectForm: 'PASSIVE', effectDirection: 'GAIN', nativeSources: [], synergies: [1, 2].map(level => ({ key: `teamwork-${level}`, champions: [partner], unique: true, partnerRarities: [level + 4], partnerRequirement: `Patriot (${level + 4}\u2605)`, links: [{ key: `teamwork-${level}`, label: `Teamwork - Lv. ${level}`, synergyId: `teamwork-${level}`, rarities: [6, 7], conditions: [condition] }] })) }],
    } }] } };
    const doc = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const shared = doc.querySelector('[data-effect-sources]');
    expect(shared).not.toBeNull();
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
    data.results.rows[0].applications.unshift(sourceCardDetail().results.rows[0].applications[0]);
    const mixed = documentFor(renderToStaticMarkup(<GlossaryDetailView data={data}/>));
    const grouped = mixed.querySelector('[data-synergy-sources]')!;
    expect(grouped.getAttribute('data-source-ids')).toBe('10,11');
    expect(grouped.closest('details')?.open).toBe(false);
    expect(grouped.closest('details')?.querySelector('summary')?.textContent).toContain('Patriot');
    expect(grouped.querySelectorAll('a[href*="champion-synergy-"]')).toHaveLength(2);
  });
  it('uses the bound effect palette for identity without changing category meaning or controls', () => {
    const colored = { ...effect, color: '#f71817', secondaryColor: '#fbc6c6', categories: [{ id: 50, name: 'Damage Over Time', description: 'Recorded category' }] };
    const data = { filters: normalizeGlossaryFilters({}), categories: [], allExamples: [], catalogTotal: 1, searchOptions: [], results: { rows: [colored], page: 1, pages: 1, total: 1, size: 24 } };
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

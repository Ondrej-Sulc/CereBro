// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GLOSSARY_GROUPS, normalizeGlossaryFilters } from '@/lib/effect-glossary';
import type { GlossaryDetail } from '@/lib/data/effect-glossary';
import { ChampionResults } from './glossary-champion-results';
import { GlossaryEffectList } from './glossary-effect-list';

const effect = { id: 912, name: 'True Strike', description: null, iconUrl: null, color: '#fcf', secondaryColor: '#555', categories: [] };
const base = {
  id: 22, name: 'Héimdall', slug: 'heimdall', championClass: 'COSMIC', portrait: '/heimdall.png',
  team: false, trigger: 'Use any Special.', awakened: false, partnerLabel: '', partners: [],
  forms: [], sourceCount: 1, resistance: undefined,
};
const data: GlossaryDetail = {
  effect, filters: normalizeGlossaryFilters({ group: 'ABILITY', stars: '7', form: 'BUFF', direction: 'GAIN', returnTo: '/glossary#effect-912' }),
  availableGroups: [GLOSSARY_GROUPS[0]],
  groups: {
    ABILITY: [base, { ...base, id: 32, name: 'Daredevil', slug: 'daredevil', team: true, partnerLabel: 'Jessica Jones',
      partners: [{ name: 'Jessica Jones', label: 'Jessica Jones', portrait: '/jessica.png' }] }],
    IMMUNITY: [], RESISTANCE: [],
  },
};
const catalog = Array.from({ length: 128 }, (_, i) => ({ ...effect, id: i + 1, name: 'Effect ' + (i + 1) }));
const results = <ChampionResults data={data}/>;
const list = <GlossaryEffectList effects={catalog} previews={{ 65: { group: 'ABILITY', total: 1, champions: [base] } }} returnTo="/glossary"/>;
const fetcher = vi.fn();
const answer = (id: number) => Response.json({
  id, group: 'ABILITY', effectName: 'True Strike', synergies: [],
  applications: [{ id, label: 'Source ' + id, brief: 'Full activation', effectForm: 'BUFF', effectDirection: 'GAIN' }],
});
let root: Root;
let host: HTMLDivElement;
let originalScroll: typeof HTMLElement.prototype.scrollIntoView;
const pick = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const select = (id: number) => pick('[data-champion-id="' + id + '"]');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher.mockReset());
  originalScroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  HTMLElement.prototype.scrollIntoView = originalScroll;
  window.history.replaceState(null, '', '/');
  host.remove();
  vi.unstubAllGlobals();
});

it('hydrates the server cards without loading a kit, then discloses exactly the selected source and restores focus', async () => {
  host.innerHTML = renderToString(results);
  const original = select(22);
  await act(async () => { root = hydrateRoot(host, results); });
  expect(select(22)).toBe(original);
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(answer(22));
  await act(async () => select(22).click());
  expect(fetcher.mock.calls[0][0]).toBe('/api/glossary/912/champions/22?group=ABILITY&stars=7&form=BUFF&direction=GAIN');
  expect(original.getAttribute('aria-controls')).toBe('sources-22');
  expect(pick('#sources-22').textContent).toContain('Full activation');
  expect(pick('#sources-22 a').getAttribute('href')).toBe('/champions/heimdall?rarity=7');
  await act(async () => pick('[aria-label="Close details"]').click());
  expect(original.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(original);
  expect(pick('#sources-22')).toBeNull();
});

it('opens one labelled card with the verified numbers, continuation and source, without a second heading', async () => {
  const name = 'Bastion';
  const trigger = 'First hit of a Heavy Attack';
  const detail = 'This hit can’t be Evaded. Pursuit doesn’t stack.';
  const brief = 'The opening Heavy hit grants non-stacking Pursuit that lasts longer against Mutants.';
  const card = { ...base, name, trigger, slug: 'bastion', forms: [{ form: 'PASSIVE', direction: 'GAIN' } as const] };
  fetcher.mockResolvedValueOnce(Response.json({
    id: card.id, group: 'ABILITY', effectName: 'Pursuit', synergies: [],
    applications: [{ id: 1, label: 'Heavy attacks', brief, reviewed: true, href: '/champions/bastion?chapter=base',
      effectForm: 'PASSIVE', effectDirection: 'GAIN', facts: [{ value: '10s', label: 'Normally', detail }, { value: '16s', label: 'vs. Mutants' }] }],
  }));
  root = createRoot(host);
  await act(async () => root.render(<ChampionResults data={{ ...data, effect: { ...effect, name: 'Pursuit' },
    filters: normalizeGlossaryFilters({ group: 'ABILITY' }), groups: { ...data.groups, ABILITY: [card] } }}/>));
  await act(async () => select(card.id).click());
  const article = select(card.id).closest('article')!;
  const panel = pick('#sources-22');
  expect(article.contains(panel)).toBe(true);
  expect(article.querySelector('#' + panel.getAttribute('aria-labelledby'))?.textContent).toBe(name);
  expect(panel.querySelector('h4')).toBeNull();
  expect(panel.textContent).not.toContain(name);
  expect(panel.textContent).not.toContain(brief);
  expect(panel.textContent).toContain(detail);
  expect([...panel.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['Normally', 'vs. Mutants']);
  expect([...panel.querySelectorAll('dd')].map(node => node.textContent)).toEqual(['10s', '16s']);
  expect(panel.querySelector('a')?.getAttribute('href')).toBe('/champions/bastion?chapter=base');
});

it('cancels the older request on switch, ignores a late answer, and closes on Escape', async () => {
  let finish!: (value: Response) => void;
  fetcher.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; })).mockResolvedValueOnce(answer(32));
  root = createRoot(host);
  await act(async () => root.render(results));
  await act(async () => select(22).click());
  expect(pick('#sources-22 [role=status]').textContent).toContain('Loading');
  await act(async () => select(32).click());
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish(answer(22)));
  expect(host.querySelectorAll('[id^="sources-"][aria-labelledby]')).toHaveLength(1);
  expect(pick('#sources-32').textContent).toContain('Source 32');
  expect(pick('#sources-22')).toBeNull();
  await act(async () => { pick('#sources-32 a').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(pick('#sources-32')).toBeNull();
  expect(document.activeElement).toBe(select(32));
});

it('recovers from a dropped connection and refuses mismatched sources without losing the list', async () => {
  fetcher.mockRejectedValueOnce(new TypeError('Offline')).mockResolvedValueOnce(answer(32)).mockResolvedValueOnce(answer(22));
  root = createRoot(host);
  await act(async () => root.render(results));
  await act(async () => select(22).click());
  expect(pick('[role=alert]').textContent).toContain('Try again');
  await act(async () => pick('[role=alert] button').click());
  expect(pick('#sources-22').textContent).not.toContain('Source 32');
  await act(async () => pick('[role=alert] button').click());
  expect(pick('#sources-22').textContent).toContain('Full activation');
  expect(select(32)).not.toBeNull();
});

it('keeps a guide link on the selected champion until the reader edits the search', async () => {
  const filters = normalizeGlossaryFilters({ group: 'ABILITY', q: 'Jessica Jones', exact: '1', direction: 'GAIN' });
  const groups = { ...data.groups, ABILITY: [
    { ...base, name: 'Jessica Jones' }, data.groups.ABILITY[1], { ...base, id: 33, name: 'Jessica Jones (Variant)' },
  ] };
  root = createRoot(host);
  await act(async () => root.render(<ChampionResults data={{ ...data, groups, filters, availableGroups: GLOSSARY_GROUPS.slice(0, 2) }}/>));
  const form = host.querySelector('form')!;
  const tab = () => host.querySelector<HTMLAnchorElement>('nav a:last-child')!.search;
  expect(host.querySelectorAll('[data-champion-id]')).toHaveLength(1);
  expect(select(22)).not.toBeNull();
  expect(tab()).toContain('exact=1');
  expect(new FormData(form).get('exact')).toBe('1');
  expect(pick('form a[href*="group=ABILITY"]:not([aria-current])').getAttribute('href')).not.toContain('exact=');
  fetcher.mockResolvedValueOnce(answer(22));
  await act(async () => select(22).click());
  expect(fetcher.mock.calls[0][0]).toBe('/api/glossary/912/champions/22?group=ABILITY&direction=GAIN');
  const input = pick('input[type=search]');
  for (const value of ['jess', 'Jessica Jones']) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelectorAll('[data-champion-id]')).toHaveLength(3);
    expect(new FormData(form).has('exact')).toBe(false);
    expect(tab()).not.toContain('exact=');
  }
});

it('finds champions or their partners immediately, and clears without requesting kit text', async () => {
  root = createRoot(host);
  await act(async () => root.render(results));
  const input = pick('input[type=search]');
  const change = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await change('jessica-jones');
  expect(select(22)).toBeNull();
  expect(select(32)).not.toBeNull();
  await change('heimdall');
  expect(select(22)).not.toBeNull();
  expect(select(32)).toBeNull();
  await change('no matches');
  expect(host.textContent).toContain('No matching champions');
  await change('');
  expect(host.querySelectorAll('[data-champion-id]')).toHaveLength(2);
  expect(fetcher).not.toHaveBeenCalled();
});

it('progressively mounts catalog rows on intersection or keyboard focus without moving focus', async () => {
  let enter!: () => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { enter = () => cb([{ isIntersecting: true }]); }
    observe() {} disconnect() {}
  });
  root = createRoot(host);
  await act(async () => root.render(list));
  const first = pick('a');
  expect(pick('#effect-49')).toBeNull();
  await act(async () => enter());
  expect(pick('a')).toBe(first);
  expect(pick('#effect-96')).not.toBeNull();
  await act(async () => pick('#effect-96 a').focus());
  expect(document.activeElement).toBe(pick('#effect-96 a'));
  expect(pick('#effect-128')).not.toBeNull();
  expect(host.querySelector('a[rel=next],a[rel=prev]')).toBeNull();
});

it('makes the entire list reachable without IntersectionObserver and restores a deep return anchor', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  window.history.replaceState(null, '', '/glossary#effect-65');
  root = createRoot(host);
  await act(async () => root.render(list));
  expect(document.activeElement).toBe(pick('#effect-65 a'));
  expect(pick('#effect-65 [title="Héimdall"] img')).not.toBeNull();
  expect(pick('#effect-65 a').textContent).toContain('1 champion');
  await act(async () => frame(0));
  expect(pick('#effect-128')).not.toBeNull();
  expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
});

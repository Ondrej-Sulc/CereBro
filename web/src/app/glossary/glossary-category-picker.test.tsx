// @vitest-environment jsdom
import { act, type AnchorHTMLAttributes } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { normalizeGlossaryFilters } from '@/lib/effect-glossary';
import { GlossaryCategories } from './glossary-categories';

vi.mock('next/link', () => ({ default: ({ prefetch, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => {
  void prefetch;
  return <a {...props} onClick={event => { onClick?.(event); event.preventDefault(); }}/>;
} }));

const examples = ['Bleed', 'Shock', 'Incinerate'].map((name, id) => ({ id, name, color: '#fc1919', iconUrl: null }));
const categories = ['Power Control (Self)', 'Evasion Counters', 'Power Control (Opponent)', 'Damage Over Time (DoT)', 'New category']
  .map((name, index) => ({ id: index + 1, name, description: '', _count: { abilities: index + 3 }, examples }));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = (category?: string) => act(async () => root.render(
  <GlossaryCategories categories={categories} filters={normalizeGlossaryFilters({ category, q: 'a & b', page: '3' })}
    catalogTotal={100} allExamples={examples}/>,
));
const trigger = () => container.querySelector<HTMLButtonElement>('button[data-category-picker]')!;
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]');
const active = () => dialog()?.querySelector('[role=tab][aria-selected=true]');
const open = () => act(async () => trigger().click());
async function key(target: Element, key: string) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 5));
  });
}

it('shows how to filter before a category is selected, alongside the current scope and total', async () => {
  await render();
  const button = trigger();
  expect(button.textContent).toContain('Filter by category');
  expect(button.textContent).toContain('All effects');
  expect(button.textContent).toContain('100');
  expect(button.getAttribute('aria-label')).toBe('Filter by category, All effects, 100 effects');
  expect(button.getAttribute('aria-haspopup')).toBe('dialog');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('[aria-label="Clear category"]')).toBeNull();
  await open();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(dialog()?.querySelector('a[aria-current=page]')?.getAttribute('aria-label')).toBe('All effects, 100 effects');
});

it('opens on the deep-linked scope, pins both shortcuts, and exposes real accessible links', async () => {
  await render('1');
  expect(dialog()).toBeNull();
  expect(trigger().textContent).toContain('Filter by category');
  expect(trigger().textContent).toContain('Self · Power control');
  expect(trigger().getAttribute('aria-label')).toBe('Filter by category, Self · Power control, 3 effects');
  expect(container.querySelector('[aria-label="Clear category"]')?.getAttribute('href')).toBe('/glossary?q=a+%26+b#effects-results');
  await open();
  expect(active()?.textContent).toBe('Self');
  const links = Array.from(dialog()!.querySelectorAll('a'));
  expect(links.map(link => link.textContent)).toEqual(['All effects100', 'Damage over time6', 'Power control3']);
  expect(links[1].getAttribute('href')).toBe('/glossary?q=a+%26+b&category=4#effects-results');
  expect(links[1].querySelectorAll('[data-variant=badge]')).toHaveLength(3);
  expect(links[2].getAttribute('aria-current')).toBe('page');
  await act(async () => links[2].click());
  expect(dialog()).toBeNull();
});

it('supports roving tab focus and remembers a newly browsed group through Escape and reopening', async () => {
  await render('2');
  await open();
  expect(active()?.textContent).toBe('Counters');
  await act(async () => (active() as HTMLElement).focus());
  await key(active()!, 'ArrowRight');
  expect(active()?.textContent).toBe('Opponent');
  expect(document.activeElement).toBe(active());
  await key(active()!, 'Escape');
  expect(dialog()).toBeNull();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  expect(document.activeElement).toBe(trigger());
  await open();
  expect(active()?.textContent).toBe('Opponent');
  expect(dialog()?.querySelector('a[aria-label="Opponent · Power control, 5 effects"]')).toBeTruthy();
  await act(async () => dialog()!.querySelector<HTMLButtonElement>('[aria-label=Close]')!.click());
  expect(dialog()).toBeNull();
});

it('keeps the picker open on modified clicks and remembers the group after resetting to All effects', async () => {
  await render('1');
  await open();
  const all = dialog()!.querySelector('a')!;
  await act(async () => { all.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })); });
  expect(dialog()).toBeTruthy();
  await act(async () => all.click());
  expect(dialog()).toBeNull();
  await render();
  expect(container.querySelector('[aria-label="Clear category"]')).toBeNull();
  await open();
  expect(active()?.textContent).toBe('Self');
  expect(dialog()?.querySelector('[aria-current=page]')?.textContent).toBe('All effects100');
});

it('recovers unknown deep links and exposes unrecognized categories on both layouts', async () => {
  await render('999');
  expect(trigger().textContent).toContain('Unknown category');
  expect(container.querySelector('[aria-current=page]')).toBeNull();
  expect(container.querySelector('nav a[aria-label="New category, 7 effects"]')).toBeTruthy();
  await render('5');
  await open();
  expect(active()?.textContent).toBe('Other');
  expect(dialog()?.querySelector('[aria-current=page]')?.textContent).toBe('New category7');
});

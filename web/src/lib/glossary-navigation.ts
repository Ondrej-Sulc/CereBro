import type { GlossaryFilters } from './effect-glossary';

/** Browser-safe glossary identities and return links. Keep source projection imports out. */
export function glossaryEffectId(value: string): number | null {
  return /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null;
}

export function glossaryQuery(path: string, filters: GlossaryFilters, overrides: Record<string, string | number | null> = {}) {
  const values = { q: filters.q, exact: filters.exact ? '1' : '', category: filters.category, stars: filters.stars, class: filters.championClass,
    form: filters.form, direction: filters.direction, group: filters.group, access: filters.access,
    returnTo: path === '/glossary' ? '' : filters.returnTo, ...overrides };
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) query.set(key, String(value));
  return `${path}${query.size ? `?${query}` : ''}`;
}

export function normalizeGlossaryReturnTo(value: string): string {
  if (!value || value.length > 2048 || !/^\/glossary(?:[?#]|$)/.test(value)) return '';
  const url = new URL(value, 'https://cerebro.invalid');
  if (url.pathname !== '/glossary') return '';
  const query = new URLSearchParams();
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const category = glossaryEffectId(url.searchParams.get('category') ?? '');

  if (q) query.set('q', q);
  if (category) query.set('category', String(category));
  const anchor = /^#effect-([1-9]\d{0,9})$/.exec(url.hash)?.[1];
  return `/glossary${query.size ? `?${query}` : ''}#${anchor && glossaryEffectId(anchor) ? 'effect-' + anchor : 'effects-results'}`;
}

export const glossaryHref = (id: number, returnTo = '') => {
  const destination = normalizeGlossaryReturnTo(returnTo);
  return `/glossary/${id}${destination ? `?${new URLSearchParams({ returnTo: destination })}` : ''}`;
};

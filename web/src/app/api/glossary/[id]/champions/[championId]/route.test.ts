import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGlossaryChampion } from '@/lib/data/glossary-sources';
import { GET } from './route';

vi.mock('@/lib/data/glossary-sources', () => ({ loadGlossaryChampion: vi.fn() }));
vi.mock('@/lib/logger', () => ({ default: { error: vi.fn() } }));

const load = vi.mocked(loadGlossaryChampion);
const call = () => GET(new Request('https://cerebro.test/api/glossary/5/champions/9?group=ABILITY&stars=7&direction=INFLICT'), {
  params: Promise.resolve({ id: '5', championId: '9' }),
});

describe('public champion disclosures', () => {
  beforeEach(() => { load.mockReset(); });

  it('uses the requested view and caches only public success responses', async () => {
    const details = {
      id: 9, group: 'ABILITY' as const, effectName: 'Bleed', synergies: [], synergiesHref: '/champions/test?tab=synergies',
      applications: [{ id: 10, href: null, label: 'Ability', brief: 'While blocking', reviewed: false, resistance: undefined,
        effectForm: 'DEBUFF' as const, effectDirection: 'INFLICT' as const, unlinkedCondition: '' }],
    };
    load.mockResolvedValue(details);
    const response = await call();
    expect(load).toHaveBeenCalledWith('5', '9', { group: 'ABILITY', stars: '7', direction: 'INFLICT' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(await response.json()).toEqual(details);
  });
  it('does not cache a missing, invalid or filtered-out card', async () => {
    load.mockResolvedValue(null);
    const response = await call();
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it('keeps failures retryable without exposing internal errors', async () => {
    load.mockRejectedValue(new Error('internal database error'));
    const response = await call();
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('database error');
  });
});

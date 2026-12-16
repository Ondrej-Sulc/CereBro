import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptureResult, PostHogConfig } from 'posthog-js';

const sdk = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: sdk }));
vi.mock('posthog-js/react', () => ({ PostHogProvider: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/planning', useSearchParams: () => new URLSearchParams() }));

let beforeSend: (event: CaptureResult | null) => CaptureResult | null;
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal('window', new EventTarget());
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'unit-test-capture-key');
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://example.invalid');
  vi.stubEnv('APP_VERSION', 'test-release');
  await import('./PostHogProvider');
  const config = sdk.init.mock.calls[0][1] as PostHogConfig;
  expect(typeof config.before_send).toBe('function');
  beforeSend = config.before_send as typeof beforeSend;
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function exception(values: string[], stringify = false): CaptureResult {
  const list = values.map(value => ({ type: 'Error', value }));
  return { uuid: 'test-event', event: '$exception', properties: { $exception_list: stringify ? JSON.stringify(list) : list } };
}

describe('PostHog capture boundary', () => {
  const hydration = 'Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]=';

  it.each([false, true])('adds only bounded context to the original #418 report (serialized: %s)', stringify => {
    const getItem = vi.fn(() => '1234567890000');
    Object.assign(window, {
      performance: { timeOrigin: 1234567890500, getEntriesByType: () => [{ type: 'reload', name: '/private?token=hidden' }] },
      sessionStorage: { getItem },
      document: { documentElement: { classList: { contains: (key: string) => ['translated-rtl', 'private-class'].includes(key) } } },
    });
    const event = exception(['ResizeObserver loop limit exceeded', hydration], stringify);
    const result = beforeSend(event);
    expect(result).toEqual({
      ...event,
      properties: {
        ...event.properties,
        app_version: 'test-release',
        component: 'web-client',
        env: process.env.NODE_ENV,
        deployment_tier: process.env.NEXT_PUBLIC_DEPLOYMENT_TIER ?? process.env.NODE_ENV,
        hydration_navigation: 'reload_with_marker',
        hydration_translation_marker: true,
      },
    });
    expect(getItem).toHaveBeenCalledExactlyOnceWith('last-deployment-reload');
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('keeps #418 when the browser cannot supply navigation or translation hints', () => {
    Object.assign(window, {
      document: { documentElement: { classList: { contains: () => { throw new Error('Unavailable'); } } } },
    });
    const result = beforeSend(exception([hydration]));
    expect(result?.properties.hydration_navigation).toBe('unknown');
    expect(result?.properties.hydration_translation_marker).toBeUndefined();
  });

  it.each([
    ['reload', '1000', 'reload'],
    ['reload', '22000', 'reload'],
    ['reload', 'invalid', 'reload'],
    ['navigate', '19999', 'navigate'],
    ['back_forward', '19999', 'back_forward'],
    ['untrusted', '19999', 'unknown'],
  ])('does not infer deployment recovery from %s with marker %s', (type, marker, expected) => {
    Object.assign(window, {
      performance: { timeOrigin: 20000, getEntriesByType: () => [{ type }] },
      sessionStorage: { getItem: () => marker },
      document: { documentElement: { classList: { contains: () => false } } },
    });
    expect(beforeSend(exception([hydration]))?.properties).toMatchObject({
      hydration_navigation: expected,
      hydration_translation_marker: false,
    });
  });

  it('keeps #418 when storage is blocked and ignores similar codes and ordinary events', () => {
    const getItem = vi.fn(() => { throw new Error('Storage disabled'); });
    Object.assign(window, {
      performance: { timeOrigin: 20000, getEntriesByType: () => [{ type: 'reload' }] },
      sessionStorage: { getItem },
      document: { documentElement: { classList: { contains: (key: string) => key === 'translated-ltr' } } },
    });
    for (const event of [exception(['Minified React error #4180']), exception(['wrapped ' + hydration]),
      { ...exception([hydration]), event: '$pageview' }]) {
      expect(beforeSend(event)?.properties).not.toHaveProperty('hydration_navigation');
    }
    expect(getItem).not.toHaveBeenCalled();
    expect(beforeSend(exception([hydration]))?.properties).toMatchObject({
      hydration_navigation: 'unknown',
      hydration_translation_marker: true,
    });
  });

  it.each([false, true])('drops known ResizeObserver-only events (serialized: %s)', stringify => {
    expect(beforeSend(exception(['ResizeObserver loop completed with undelivered notifications.'], stringify))).toBeNull();
  });
  it.each(['Failed to fetch', 'Failed to save fight', 'InvalidStateError: drawImage', 'Minified React error #310', 'Script error.', 'Failed to save fight (ResizeObserver loop limit exceeded)'])(
    'keeps actionable or unattributed errors: %s', message => {
      expect(beforeSend(exception([message]))).not.toBeNull();
    },
  );
  it('keeps a genuine error when a chained error also mentions ResizeObserver noise', () => {
    expect(beforeSend(exception(['Failed to save fight', 'ResizeObserver loop limit exceeded']))).not.toBeNull();
  });
  it('refreshes release attribution even if a stored property contains an old version', () => {
    const event = exception(['Failed to save fight']);
    event.properties.app_version = 'stale-release';
    expect(beforeSend(event)?.properties.app_version).toBe('test-release');
    expect(beforeSend(event)?.properties.component).toBe('web-client');
  });
  it('separates beta activity even when the SDK has persisted a production tier', () => {
    vi.stubEnv('NEXT_PUBLIC_DEPLOYMENT_TIER', 'beta');
    const event = { uuid: 'test', event: 'roster_screenshot_limit_viewed', properties: { deployment_tier: 'production' } };
    expect(beforeSend(event)?.properties.deployment_tier).toBe('beta');
  });
  it('does not filter ordinary events or malformed exceptions', () => {
    const event = { uuid: 'test', event: 'war_fight_updated', properties: {} };
    expect(beforeSend(event)?.event).toBe('war_fight_updated');
    expect(beforeSend({ ...event, event: '$exception', properties: { $exception_list: 'invalid JSON' } })).not.toBeNull();
    expect(beforeSend(null)).toBeNull();
  });
});

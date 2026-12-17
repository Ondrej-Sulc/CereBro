import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptureResult, PostHogConfig } from 'posthog-js';

const sdk = vi.hoisted(() => ({
  init: vi.fn(), capture: vi.fn(), get_property: vi.fn(), register: vi.fn(),
  getSessionProperty: vi.fn(), register_for_session: vi.fn(),
}));
vi.mock('posthog-js', () => ({ default: sdk }));
vi.mock('posthog-js/react', () => ({ PostHogProvider: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/planning', useSearchParams: () => new URLSearchParams() }));

let beforeSend: (event: CaptureResult | null) => CaptureResult | null;
beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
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
  it('masks private planner links across navigation, initial person properties and autocapture', () => {
    const quest = '/quests/act-1?plan=1&run=private-run&fight=public';
    const tower = 'https://example.invalid/quests/towers/t1?block=6&share=private-token&plan=1';
    const saved = '/planning/quests/saved/private-snapshot';
    const timestamp = new Date();
    const event = {
      uuid: 'fixture', event: '$identify', timestamp,
      properties: {
        path: saved, $pathname: saved, $current_url: tower, $referrer: quest,
        $session_entry_url: quest, $session_entry_referrer: tower,
        $elements: [{ attr__href: '/quests/q?legacy=private-import&legacy=private-other' }],
        $set: { $initial_pathname: saved }, $set_once: { $initial_current_url: tower },
        $heatmap_data: { [quest]: [{ x: 1, y: 2 }] },
      },
      $set: { $referrer: tower }, $set_once: { $initial_current_url: quest, $initial_referrer: saved },
    };
    const filtered = beforeSend(event);
    expect(JSON.stringify(filtered)).not.toContain('private-');
    expect(filtered).toMatchObject({
      event: '$identify', timestamp,
      properties: {
        path: '/planning/quests/saved/[redacted]', $pathname: '/planning/quests/saved/[redacted]',
        $current_url: 'https://example.invalid/quests/towers/t1?block=6&share=[redacted]&plan=1',
        $referrer: '/quests/act-1?plan=1&run=[redacted]&fight=public',
        $heatmap_data: { '/quests/act-1?plan=1&run=[redacted]&fight=public': [{ x: 1, y: 2 }] },
      },
    });
    expect(event.properties.$referrer).toBe(quest);
  });

  it.each([false, true])('preserves exception detail while masking nested and encoded planner URLs (serialized: %s)', serialized => {
    const target = '/quests/towers/a?block=2&plan=1&resume=private-nonce';
    const login = '/api/auth/discord-login?callbackUrl=' + encodeURIComponent(target);
    const list = [{
      type: 'TypeError', value: 'Could not open /quests/q?%73hare=private-share at this time',
      stacktrace: { frames: [
        { filename: '/auth/signin?next=' + encodeURIComponent(login), lineno: 9 },
        { filename: '/planning/quests/saved/private-snapshot', module: 'private-snapshot', lineno: 12 },
      ] },
    }];
    const filtered = beforeSend({
      event: '$exception', uuid: 'event', properties: {
        $exception_list: serialized ? JSON.stringify(list) : list,
        $current_url: login,
        $referrer: '/auth/signin?back=' + encodeURIComponent('/planning/quests/saved/private-snapshot'),
        source: 'quest_timeline_save_pick',
      },
    });
    expect(JSON.stringify(filtered)).not.toContain('private-');
    expect(filtered?.properties.source).toBe('quest_timeline_save_pick');
    expect(decodeURIComponent(filtered?.properties.$current_url)).toContain('/quests/towers/a?block=2&plan=1&resume=[redacted]');
    const clean = filtered?.properties.$exception_list;
    expect(typeof clean === 'string').toBe(serialized);
    expect(serialized ? JSON.parse(clean) : clean).toMatchObject([{
      type: 'TypeError', value: 'Could not open /quests/q?%73hare=[redacted] at this time',
      stacktrace: { frames: [{ lineno: 9 }, { lineno: 12 }] },
    }]);
  });

  it('leaves lookalike routes, public query values and unrelated links intact', () => {
    const links = [
      '/quests-preview/q?share=ok', '/planning/quests/q?run=ok', '/profile?resume=ok',
      '/quests/q?block=1&plan=1&fight=public&shared=ok&redirect=run%3Dok',
      '/quests/q?node=public&region=one', '/planning/quests/saved-preview/ok',
      'https://example.invalid/other/quests/q?legacy=ok', '/auth/signin?next=%2Fother%3Frun%3Dok',
    ];
    const result = beforeSend({ uuid: 'fixture', event: 'quest_plan_viewed', properties: { links } });
    expect(result?.properties.links).toEqual(links);
  });

  it('masks replay links before DOM compression and metadata, network and console records before send', () => {
    const config = sdk.init.mock.calls[0][1] as PostHogConfig;
    const url = '/quests/q?plan=1&share=private-read';
    expect(config.session_recording?.maskAttributeFn?.('href', url)).toBe('/quests/q?plan=1&share=[redacted]');
    expect(config.session_recording?.maskAttributeFn?.('aria-label', 'Saved runs')).toBe('Saved runs');
    const data = [
      { type: 4, data: { href: url } },
      { type: 6, data: { payload: { requests: [{ name: url, requestHeaders: { referer: url }, duration: 42 }] } } },
      { type: 6, data: { payload: ['Request failed: ' + url] } },
    ];
    const result = beforeSend({ uuid: 'fixture', event: '$snapshot', properties: { $snapshot_data: data } });
    expect(JSON.stringify(result)).not.toContain('private-read');
    expect(result?.properties.$snapshot_data[1].data.payload.requests[0].duration).toBe(42);
    expect(config.capture_pageview).toBe(false);
    expect(config.mask_personal_data_properties).toBe(true);
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('excludes raw action bodies and saved-router state when optional replay network capture is on', () => {
    const requests = [
      { name: '/quests/q?plan=1', requestBody: '{"id":"private-run"}', responseBody: 'private-share', status: 201 },
      { name: '/quests/towers/t1?block=6&plan=1&run=private-run', responseBody: 'private-run', status: 200 },
      { name: '/profile', requestHeaders: {
        'Next-Router-State-Tree': encodeURIComponent(JSON.stringify(['planning', 'quests', 'saved', ['id', 'private-run']])),
        accept: 'text/x-component',
      }, responseBody: 'ordinary' },
      { name: '/quests/q?plan=0', responseBody: 'public' },
    ];
    const result = beforeSend({ uuid: 'fixture', event: '$snapshot', properties: {
      $snapshot_data: [{ type: 6, data: { plugin: 'rrweb/network@1', payload: { requests } } }],
    } });
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(result?.properties.$snapshot_data[0].data.payload.requests).toMatchObject([
      { name: requests[0].name, status: 201 }, { status: 200 },
      { requestHeaders: { accept: 'text/x-component' }, responseBody: 'ordinary' },
      { name: '/quests/q?plan=0', responseBody: 'public' },
    ]);
  });

  it('scrubs stored entry URLs used separately by flags at load and on the first capture after reset', () => {
    const config = sdk.init.mock.calls[0][1] as PostHogConfig;
    const state: Record<string, unknown> = {
      $initial_person_info: { u: '/quests/q?share=private-share', r: '/planning/quests/saved/private-id' },
      $client_session_props: { sessionId: 'fixture', props: { u: '/quests/q?legacy=private-import' } },
    };
    sdk.getSessionProperty.mockReturnValueOnce('/quests/q?share=private-referrer');
    sdk.get_property.mockImplementation((key: string) => state[key]);
    sdk.register.mockImplementation((values: Record<string, unknown>) => Object.assign(state, values));
    config.loaded(sdk as unknown as Parameters<typeof config.loaded>[0]);
    expect(JSON.stringify(state)).not.toContain('private-');
    expect(sdk.register_for_session).toHaveBeenCalledWith({ $referrer: '/quests/q?share=[redacted]' });
    expect(state.$client_session_props).toMatchObject({ sessionId: 'fixture' });
    state.$initial_person_info = { u: '/quests/q?run=private-run', r: '$direct' };
    beforeSend({ uuid: 'fixture', event: '$pageview', properties: { path: '/quests/q' } });
    expect(state.$initial_person_info).toEqual({ u: '/quests/q?run=[redacted]', r: '$direct' });
    sdk.register.mockClear();
    beforeSend({ uuid: 'fixture', event: '$pageview', properties: { path: '/profile' } });
    expect(sdk.register).not.toHaveBeenCalled();
    expect(sdk.capture).not.toHaveBeenCalled();
  });

  it('does not filter ordinary events or malformed exceptions', () => {
    const event = { uuid: 'test', event: 'war_fight_updated', properties: {} };
    expect(beforeSend(event)?.event).toBe('war_fight_updated');
    expect(beforeSend({ ...event, event: '$exception', properties: { $exception_list: 'invalid JSON' } })).not.toBeNull();
    expect(beforeSend(null)).toBeNull();
  });
});

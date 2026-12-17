import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants';
import config from './next.config';

const integration = vi.hoisted(() => ({ configure: vi.fn(), resolve: vi.fn() }));
vi.mock('@posthog/nextjs-config', () => ({
  withPostHogConfig: (base: NextConfig, options: unknown) => {
    integration.configure(options);
    return async (phase: string) => {
      integration.resolve(phase);
      return { ...base, env: { ...base.env, POSTHOG_RELEASE_ID: 'unit-test-release' } };
    };
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('POSTHOG_UPLOAD_SOURCEMAPS', 'true');
  vi.stubEnv('POSTHOG_PROJECT_ID', '97072');
  vi.stubEnv('POSTHOG_SOURCEMAPS_API_KEY', '');
});
afterEach(() => vi.unstubAllEnvs());

it.each([PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER])('starts without the private build key: %s', async phase => {
  const result = await config(phase, { defaultConfig: {} });
  expect(result.env?.APP_VERSION).toBeTruthy();
  expect(integration.configure).not.toHaveBeenCalled();
});

it('invokes the official phase-aware integration during an enabled production build', async () => {
  vi.stubEnv('POSTHOG_SOURCEMAPS_API_KEY', 'unit-test-upload-key');
  const result = await config(PHASE_PRODUCTION_BUILD, { defaultConfig: {} });
  expect(integration.configure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    projectId: '97072', sourcemaps: expect.objectContaining({ releaseVersion: result.env?.APP_VERSION }),
  }));
  expect(integration.resolve).toHaveBeenCalledExactlyOnceWith(PHASE_PRODUCTION_BUILD);
  expect(result.env?.POSTHOG_RELEASE_ID).toBe('unit-test-release');
});

it('builds normally with upload disabled and no private credential', async () => {
  vi.stubEnv('POSTHOG_UPLOAD_SOURCEMAPS', 'false');
  const result = await config(PHASE_PRODUCTION_BUILD, { defaultConfig: {} });
  expect(result.env?.APP_VERSION).toBeTruthy();
  expect(integration.configure).not.toHaveBeenCalled();
});

it('ships reviewed node-detail shards without bundling all of them into JavaScript', async () => {
  vi.stubEnv('POSTHOG_UPLOAD_SOURCEMAPS', 'false');
  const result = await config(PHASE_PRODUCTION_BUILD, { defaultConfig: {} });
  expect(result.outputFileTracingIncludes?.['/nodes/*']).toEqual(['../src/data/game-node-modifiers/v2/details/*.json']);
});

type WebpackContext = Parameters<NonNullable<NextConfig['webpack']>>[1];

async function addedRules(context: Pick<WebpackContext, 'dev' | 'isServer' | 'nextRuntime'>) {
  vi.stubEnv('POSTHOG_UPLOAD_SOURCEMAPS', 'false');
  const { webpack } = await config(PHASE_PRODUCTION_BUILD, { defaultConfig: {} });
  if (!webpack) throw new Error('Missing Webpack configuration');
  const existing = { test: /\.css$/, type: 'asset/resource' };
  const rules: Array<{ test: RegExp | ((resource: string) => boolean); layer?: string }> = [existing];
  const original = { module: { rules }, resolve: { plugins: [] } };
  const result = webpack(original, context as WebpackContext);
  expect(result.module.rules).toBe(rules);
  expect(rules[0]).toBe(existing);
  expect(result.resolve.extensionAlias['.js']).toContain('.ts');
  return rules.slice(1);
}

it('shares only quest JSON in the production Node compilation across both path separators', async () => {
  const rules = await addedRules({ dev: false, isServer: true, nextRuntime: 'nodejs' });
  expect(rules).toHaveLength(1);
  const [{ layer, test }] = rules;
  expect(layer).toBe('quest-data');
  if (typeof test !== 'function') throw new Error('Missing data matcher');
  const root = path.resolve(__dirname, '../src/data');
  for (const sep of ['/', '\\']) {
    const resource = (file: string) => (root + '/' + file).replaceAll(/[\\/]/g, sep);
    for (const file of ['permanent.json', 'progressed-maps/me_necropolis_quest.json', 'tower-backend/blocks/class_mutant-147.json']) {
      expect(test(resource('game-quests/' + file))).toBe(true);
    }
    for (const file of [
      'game-quests.ts', 'game-quests/index.js', 'game-quests/index.ts', 'game-quests/map.json.bak',
      'game-quests-old/map.json', 'game-quests/../other/map.json', 'other/game-quests/map.json',
    ]) expect(test(resource(file))).toBe(false);
  }
});

it.each([
  { dev: true, isServer: true, nextRuntime: 'nodejs' },
  { dev: false, isServer: true, nextRuntime: 'edge' },
  { dev: false, isServer: false, nextRuntime: undefined },
] as const)('leaves other compilation layers alone (%j)', async context => {
  expect(await addedRules(context)).toEqual([]);
});

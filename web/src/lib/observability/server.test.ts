import { gunzipSync } from 'node:zlib';
import { PostHog } from 'posthog-node';
import { afterEach, expect, it, vi } from 'vitest';
import { captureServerException, captureServerOperation } from './server';
import { requestContextStorage } from '../request-context';

const saved = '/planning/quests/saved/private-snapshot';
const target = '/quests/towers/t1?block=6&plan=1&run=private-run';
const failure = new TypeError('Open failed: /quests/q?share=private-link');
failure.stack = failure.message + '\n    at open (https://example.invalid' + target + ':12:7)';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('scrubs emitted server operation and SDK exception payloads without changing the original error', async () => {
  vi.stubGlobal('__POSTHOG_SERVER__', undefined);
  vi.stubEnv('POSTHOG_API_KEY', 'unit-test-fixture');
  vi.stubEnv('POSTHOG_HOST', 'https://example.invalid');
  const outgoing = vi.spyOn(PostHog.prototype, 'fetch').mockResolvedValue(new Response('{}'));
  requestContextStorage.run({ path: saved, correlationId: 'fixture', startTime: 0 }, () => {
    captureServerException(failure, { operation_name: target, nested: { url: saved } });
    captureServerOperation({
      kind: 'next_request', name: target, durationMs: 42, outcome: 'exception', error: failure,
    });
  });
  await globalThis.__POSTHOG_SERVER__?.shutdown();
  const batches = await Promise.all(outgoing.mock.calls.map(async ([, { body }]) =>
    body instanceof Blob ? gunzipSync(await body.arrayBuffer()).toString() : String(body),
  ));
  const sent = batches.join('\n');
  expect(sent).toContain('web_server_operation_completed');
  expect(sent).toContain('$exception_list');
  expect(sent).toContain('Open failed: /quests/q?share=[redacted]');
  expect(sent).toContain('/planning/quests/saved/[redacted]');
  expect(sent).toContain('block=6&plan=1&run=[redacted]');
  expect(sent).not.toContain('private-');
  expect(failure.message).toContain('private-link');
});

it('scrubs the same failure and nested URLs in the optional alert payload', async () => {
  vi.stubEnv('DISCORD_ERROR_WEBHOOK_URL', 'https://example.invalid/fixture');
  const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', send);
  const { sendErrorToDiscord } = await import('../discord-alert');
  sendErrorToDiscord({ error: failure, message: 'Fixture error', extra: { destination: saved } });
  const body = String(send.mock.calls[0][1].body);
  expect(body).not.toContain('private-');
  expect(JSON.parse(body).embeds[0].fields[0].value).toBe('Open failed: /quests/q?share=[redacted]');
  expect(body).toContain('block=6&plan=1&run=[redacted]:12:7)');
});

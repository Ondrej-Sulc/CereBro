// An Explorer URL may also occur inside a stack, a serialized property or a link
// on a different page. Keep the origin/delimiter separate so /other/quests cannot match.
const address = /(^|[^\w./%-]|https?:\/\/[^/?#\s"'<>\\]+)(\/(?:planning\/)?quests\/[^\s"'<>\\#]*)/gi;
const explorer = /^\/quests\/(?:towers\/)?[^/?]+\/?\?/i;
const snapshot = /^\/planning\/quests\/saved\/[^/?#&:;)]+/i;
const privateKeys = new Set(['run', 'share', 'legacy', 'resume']);

function decode(value: string) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

export function redactPlannerAddresses(text: string, depth = 0): string {
  if (!/quests|upload-session|token/i.test(text)) return text;
  text = text.replace(/(\/api\/upload-session\/)(?!my-war(?:[?#\s"'<>\\]|$))[^/?#\s"'<>\\]+/gi, '$1[token]')
    .replace(/([?&](?:amp;)?(?:session_)?token=)[^&#\s"'<>\\]+/gi, '$1[redacted]');

  // Return targets can be encoded again by the sign-in flow. Decode only nested
  // components, preserving the outer URL and unrelated values.
  if (/%(?:25)*2f(?:quests|api%2fupload-session|war-videos|api%2fform-data)/i.test(text)) {
    text = text.replace(/[\w.%~+-]+/g, part => {
      if (!/%(?:25)*2f(?:quests|api%2fupload-session|war-videos|api%2fform-data)/i.test(part)) return part;
      const decoded = decode(part);
      if (decoded === part || depth >= 3) return '[redacted]';
      const clean = redactPlannerAddresses(decoded, depth + 1);
      return clean === decoded ? part : encodeURIComponent(clean);
    });
  }

  return text.replace(address, (url, prefix: string, route: string) => {
    if (!snapshot.test(route) && !explorer.test(route)) return url;
    return prefix + route.replace(snapshot, '/planning/quests/saved/[redacted]')
      .replace(/([?&](?:amp;)?)([^=?&#]+)=([^&]*)/g, (pair, separator: string, key: string, value: string) => {
        if (!privateKeys.has(decode(key).toLowerCase())) return pair;
        const frameLocation = value.match(/:\d+:\d+\)?$/)?.[0] ?? '';
        return separator + key + '=[redacted]' + frameLocation;
      });
  });
}

// Next actions can repeat the private values without a URL in the body. A
// router-state header can also carry the previous saved ID when navigating away.
function privateReplayField(record: object, key: string, value: unknown): boolean {
  if (key.toLowerCase() === 'next-router-state-tree' && typeof value === 'string') {
    return value.includes('planning') && value.includes('quests') && value.includes('saved');
  }
  if ((key !== 'requestBody' && key !== 'responseBody') || !('name' in record) || typeof record.name !== 'string') {
    return false;
  }
  const route = record.name.replace(/^https?:\/\/[^/]+/i, '');
  if (/^\/(?:api\/(?:upload-session|form-data|war-videos)|war-videos\/upload)(?:[/?]|$)/i.test(route)) return true;
  if (snapshot.test(route)) return true;
  if (!explorer.test(route)) return false;
  const query = new URLSearchParams(route.slice(route.indexOf('?')));
  return query.get('plan') === '1' || [...privateKeys].some(key => query.has(key));
}

/** Clean nested SDK values and URL-keyed maps without mutating caller data or SDK state. */
export function redactPlannerTelemetry<T>(data: T): T {
  const replay = data && typeof data === 'object' && 'event' in data && data.event === '$snapshot';
  const visited = new WeakMap<object, unknown>();
  function visit(value: unknown): unknown {
    if (typeof value === 'string') return redactPlannerAddresses(value);
    if (!value || typeof value !== 'object') return value;
    if (visited.has(value)) return visited.get(value);
    const prototype = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return value;
    const result = Array.isArray(value) ? [] : Object.create(null) as Record<string, unknown>;
    visited.set(value, result);
    let changed = false;
    for (const [key, item] of Object.entries(value)) {
      const safeKey = redactPlannerAddresses(key);
      let safeItem = replay && privateReplayField(value, key, item) ? '[redacted]' : visit(item);
      // The SDK can derive an unqualified module name from a frame's filename,
      // including its query string or the final segment of a saved-run URL.
      if (key === 'module' && typeof item === 'string' && 'filename' in value && typeof value.filename === 'string' &&
        value.filename.includes(item) && !redactPlannerAddresses(value.filename).includes(item)) {
        safeItem = '[redacted]';
      }
      if (key !== safeKey || item !== safeItem) changed = true;
      Reflect.set(result, safeKey, safeItem);
    }
    if (!changed) visited.set(value, value);
    return changed ? result : value;
  }
  return visit(data) as T;
}

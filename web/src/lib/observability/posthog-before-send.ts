import type { CaptureResult } from 'posthog-js';
import { getAppVersion } from '@/lib/app-version';
import { isIgnoredBrowserErrorMessage } from './ignored-browser-errors';
import { redactPlannerTelemetry } from './planner-addresses';

function hydrationNavigation() {
  try {
    const [navigation] = window.performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navigation?.type === 'navigate' || navigation?.type === 'back_forward') return navigation.type;
    if (navigation?.type !== 'reload') return 'unknown';

    // Compare with the start of this navigation, even if hydration took a long time.
    const marker = Number(window.sessionStorage.getItem('last-deployment-reload'));
    const age = window.performance.timeOrigin - marker;
    return marker > 0 && age >= 0 && age <= 10_000 ? 'reload_with_marker' : 'reload';
  } catch {
    // Navigation timing or storage may be unavailable.
    return 'unknown';
  }
}

function hydrationContext() {
  const navigation = hydrationNavigation();
  try {
    const classes = window.document?.documentElement?.classList;
    return {
      hydration_navigation: navigation,
      hydration_translation_marker: classes?.contains('translated-ltr') || classes?.contains('translated-rtl'),
    };
  } catch {
    // A diagnostic must never prevent delivery of the original exception.
    return { hydration_navigation: navigation };
  }
}

/** Filter at the SDK boundary, including automatically captured exceptions. */
export function beforeSendPostHog(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  let hydration: ReturnType<typeof hydrationContext> | undefined;
  let serializedExceptions: string | undefined;
  if (event.event === '$exception') {
    let exceptions: unknown = event.properties.$exception_list;
    if (typeof exceptions === 'string') {
      try {
        const parsed: unknown = JSON.parse(exceptions);
        exceptions = redactPlannerTelemetry(parsed);
        if (exceptions !== parsed) serializedExceptions = JSON.stringify(exceptions);
      } catch { exceptions = null; }
    }
    if (Array.isArray(exceptions) && exceptions.length > 0) {
      const messages = exceptions.map((exception: unknown) =>
        typeof exception === 'object' && exception !== null && 'value' in exception ? exception.value : undefined,
      );
      if (messages.every(isIgnoredBrowserErrorMessage)) return null;
      if (typeof window !== 'undefined' && messages.some(message =>
        typeof message === 'string' && /^Minified React error #418(?:;|$)/.test(message),
      )) {
        hydration = hydrationContext();
      }
    }
  }
  // $set and $set_once can also be top-level fields on the capture envelope.
  return redactPlannerTelemetry({
    ...event,
    properties: {
      ...event.properties,
      ...(serializedExceptions && { $exception_list: serializedExceptions }),
      ...hydration,
      // Do not let a persisted super-property or an identity reset mislabel a release.
      app_version: getAppVersion(),
      component: event.properties.component ?? 'web-client',
      env: process.env.NODE_ENV,
      deployment_tier: process.env.NEXT_PUBLIC_DEPLOYMENT_TIER ?? process.env.NODE_ENV,
    },
  });
}

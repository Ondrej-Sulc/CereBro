// components/PostHogProvider.tsx
'use client'
import posthog from 'posthog-js'
import { PostHogProvider } from 'posthog-js/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
import { installIgnoredBrowserErrorFilter } from '@/lib/observability/ignored-browser-errors'
import { beforeSendPostHog } from '@/lib/observability/posthog-before-send'
import { redactPlannerAddresses, redactPlannerTelemetry } from '@/lib/observability/planner-addresses'

const posthog_key = process.env.NEXT_PUBLIC_POSTHOG_KEY
const posthog_host = process.env.NEXT_PUBLIC_POSTHOG_HOST
const isPostHogConfigured = Boolean(posthog_key && posthog_host)

// The SDK also sends stored initial properties to /flags outside before_send.
// Clean existing values at load and after capture populates them (including after reset).
function scrubPlannerAttribution() {
  for (const key of ['$initial_person_info', '$client_session_props']) {
    const stored = posthog.get_property(key)
    const clean = redactPlannerTelemetry(stored)
    if (clean !== stored) posthog.register({ [key]: clean })
  }
  const referrer = posthog.getSessionProperty('$referrer')
  if (typeof referrer === 'string') {
    const clean = redactPlannerAddresses(referrer)
    if (clean !== referrer) posthog.register_for_session({ $referrer: clean })
  }
}

if (typeof window !== 'undefined') {
  if (posthog_key && posthog_host) {
    installIgnoredBrowserErrorFilter()
    posthog.init(posthog_key, {
      api_host: posthog_host,
      capture_pageview: false, // we capture pageviews manually
      capture_exceptions: true,
      loaded: scrubPlannerAttribution,
      before_send(event) {
        scrubPlannerAttribution()
        return beforeSendPostHog(event)
      },
      session_recording: {
        // rrweb compresses DOM links before before_send. Network records still
        // reach before_send as objects, so leave the SDK's default body scrubber intact.
        maskAttributeFn: (_name, value) => redactPlannerAddresses(value),
      },
      defaults: '2025-05-24',
      mask_personal_data_properties: true,
    })
  }
}

export function PostHogPageview(): null {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    if (!isPostHogConfigured) return
    if (pathname) {
      const url = window.origin + pathname
      posthog.capture('$pageview', {
        '$current_url': url,
        path: pathname,
      })
    }
  }, [pathname, searchParams])

  return null
}

export function PHProvider({ children }: { children: React.ReactNode }) {
  return <PostHogProvider client={posthog}>{children}</PostHogProvider>
}

'use client';

import { useEffect } from 'react';
import { captureDeploymentMismatchReload } from '@/lib/observability/client';

const POLLING_INTERVAL = 2 * 60 * 1000; // 2 minutes

export function VersionChecker({ initialVersion }: { initialVersion: string }) {
  useEffect(() => {
    // 1. Listen for Server Action failures or Chunk Load errors (common Next.js deployment issues)
    const isStaleError = (msg: string, name?: string) => {
        return msg.includes("Failed to find Server Action") || 
               msg.includes("failed-to-find-server-action") ||
               msg.includes("was not found on the server") ||
               msg.includes("older or newer deployment") || 
               msg.includes("c[e] is undefined") || 
               msg.includes("property 'call' of undefined") ||
               msg.includes("ChunkLoadError") ||
               msg.includes("loading chunk") ||
               name === "ChunkLoadError";
    };

    const safeReload = (source: string, properties: Record<string, unknown> = {}) => {
        try {
            const lastReload = sessionStorage.getItem('last-deployment-reload');
            const now = Date.now();
            if (lastReload && now - Number(lastReload) <= 10000) return;
            sessionStorage.setItem('last-deployment-reload', now.toString());
        } catch {
            // Still recover when the browser blocks storage.
        }
        captureDeploymentMismatchReload({
            source,
            client_version: initialVersion,
            ...properties,
        });
        window.location.reload();
    };

    const handleGlobalError = (event: ErrorEvent) => {
      const msg = event.message || "";
      if (isStaleError(msg, event.error?.name)) {
        safeReload("version_checker_window_error", {
          error_name: event.error?.name,
          error_message: msg,
        });
      }
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
        const msg = event.reason?.message || String(event.reason || "");
        if (isStaleError(msg, event.reason?.name)) {
          safeReload("version_checker_unhandled_rejection", {
            error_name: event.reason?.name,
            error_message: msg,
          });
        }
    };

    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    // 2. Intercept fetch to check version proactively
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const serverVersion = response.headers.get('x-app-version');
      if (!document.hidden && serverVersion && initialVersion !== 'dev' && serverVersion !== initialVersion) {
        safeReload("version_checker_response_header", { server_version: serverVersion });
      }
      return response;
    };

    // 3. Helper to check version manually (polling)
    const checkVersion = async () => {
      try {
        // Check the poll once, even when both the header and body carry the new version.
        const res = await originalFetch('/api/version', {
            cache: 'no-store',
            headers: { 'Pragma': 'no-cache' }
        });
        if (!res.ok || document.hidden) return;
        const data = await res.json();

        if (!document.hidden && data.version && data.version !== initialVersion) {
            safeReload("version_checker_poll", {
              server_version: data.version,
            });
        }
      } catch {
        // Version checks are opportunistic; network failures are handled by the next poll.
      }
    };

    // Let idle tabs pick up a deployment when they return. Reloading all of them
    // during the first polling interval competes with active requests.
    let intervalId: ReturnType<typeof setInterval> | undefined;
    if (!document.hidden) intervalId = setInterval(checkVersion, POLLING_INTERVAL);
    const onVisibilityChange = () => {
      clearInterval(intervalId);
      if (document.hidden) return;
      void checkVersion();
      intervalId = setInterval(checkVersion, POLLING_INTERVAL);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.fetch = originalFetch;
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [initialVersion]);

  return null;
}

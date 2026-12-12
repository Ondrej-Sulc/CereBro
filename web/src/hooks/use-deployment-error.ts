'use client'

import { useEffect } from 'react'
import {
  captureClientException,
  captureDeploymentMismatchReload,
} from '@/lib/observability/client'

export function useDeploymentError(error: Error & { digest?: string }) {
  const msg = error.message || "";
  const isStaleAction =
    msg.includes('Failed to find Server Action') ||
    msg.includes('failed-to-find-server-action') ||
    msg.includes('was not found on the server') ||
    msg.includes('older or newer deployment');
  const isChunkError =
    error.name === 'ChunkLoadError' ||
    msg.includes('ChunkLoadError') ||
    msg.includes('loading chunk') ||
    msg.includes('c[e] is undefined') ||
    msg.includes('property \'call\' of undefined');
  const isStale = isStaleAction || isChunkError;

  useEffect(() => {
    if (isStale) {
      captureDeploymentMismatchReload({
        source: 'root_error_boundary',
        error_name: error.name,
        error_message: error.message,
        digest: error.digest,
      });
      // Add a small delay to avoid infinite reload loops
      const lastReload = sessionStorage.getItem('last-deployment-reload');
      const now = Date.now();
      if (!lastReload || (now - parseInt(lastReload)) > 10000) {
        sessionStorage.setItem('last-deployment-reload', now.toString());
        window.location.reload();
      }
    } else {
      captureClientException(error, {
        source: 'root_error_boundary',
        digest: error.digest,
      })
    }
  }, [error, isStale])

  return isStale
}

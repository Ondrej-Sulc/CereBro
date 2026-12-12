'use client'

import { useDeploymentError } from "@/hooks/use-deployment-error"

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const isStale = useDeploymentError(error)

  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center p-4 text-center">
      <h2 className="mb-4 text-2xl font-bold">Something went wrong!</h2>
      <p className="mb-4 text-slate-400">
        {isStale 
          ? "A new version has been deployed and your current session is out of date. Reloading now..."
          : "We encountered an error loading this page."
        }
      </p>
      <button
        onClick={() => isStale ? window.location.reload() : reset()}
        className="rounded-md bg-sky-600 px-4 py-2 text-white hover:bg-sky-700"
      >
        {isStale ? "Refresh Page" : "Try again"}
      </button>
    </div>
  )
}

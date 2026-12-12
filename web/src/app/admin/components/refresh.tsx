"use client"

import { useRouter } from "next/navigation"
import { useEffect, useTransition } from "react"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

export function Refresh({ live = false }: { live?: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  useEffect(() => {
    if (!live || pending) return
    const refresh = () => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh())
    }
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [live, pending, router])
  return (
    <>
      {live && <span className="mr-1 flex items-center gap-2 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-emerald-400" />Updates every minute</span>}
      <Button variant="outline" size="sm" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
        <RefreshCw className={pending ? "size-3.5 animate-spin" : "size-3.5"} />{pending ? "Refreshing…" : "Refresh"}
      </Button>
    </>
  )
}

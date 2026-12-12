"use client"

import { useSearchParams } from "next/navigation"
import { Tabs } from "@/components/ui/tabs"

export function AdminTabs({ tabs, ...props }: { tabs: string[]; children: React.ReactNode; className?: string }) {
  const params = useSearchParams()
  const current = params.get("tab")
  return (
    <Tabs {...props} value={current && tabs.includes(current) ? current : tabs[0]} onValueChange={tab => {
      const url = new URL(window.location.href)
      if (tab === tabs[0]) url.searchParams.delete("tab")
      else url.searchParams.set("tab", tab)
      window.history.replaceState(null, "", url)
    }} />
  )
}

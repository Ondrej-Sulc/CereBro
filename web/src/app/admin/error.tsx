"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"

export default function AdminError({ reset }: { reset: () => void }) {
  return (
    <section role="alert" className="space-y-4 rounded-xl border bg-card p-6">
      <h1 className="text-xl font-semibold">This admin tool couldn’t load</h1>
      <p className="text-sm text-muted-foreground">Try again or open another section from the dashboard.</p>
      <div className="flex gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button variant="outline" asChild><Link href="/admin">Dashboard</Link></Button>
      </div>
    </section>
  )
}

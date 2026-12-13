"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { euro } from "./format"

function cents(input: string) {
  const match = input.trim().match(/^(\d{1,9})(?:[.,](\d{1,2}))?$/)
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null
}

type Props = { target: number | null; gross: number; productive: number }

export function CostEstimate({ target, gross, productive }: Props) {
  const [total, setTotal] = useState("")
  const [uploads, setUploads] = useState("")
  const costs = cents(total)
  const allocation = cents(uploads)
  const invalidTotal = costs === null && !!total.trim()
  const excessive = costs !== null && allocation !== null && allocation > costs
  const invalidAllocation = (allocation === null && !!uploads.trim()) || excessive
  return (
    <Card id="costs">
      <CardHeader>
        <CardTitle>Estimated profitability</CardTitle>
        <CardDescription>
          Enter costs for the same 30 days, including hosting, processing, fees and refunds. The import allocation is part of that total.
          These figures stay in this tab and reset on reload.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">
              Total costs (€)
              <Input className="mt-1.5" inputMode="decimal" autoComplete="off" placeholder="Enter amount"
                value={total} onChange={event => setTotal(event.target.value)} aria-invalid={invalidTotal} />
            </label>
            {target !== null && (
              <Button className="h-auto whitespace-normal px-0 py-1.5 text-left text-xs" variant="link"
                onClick={() => setTotal((target / 100).toFixed(2))}>
                Use monthly funding target as estimate ({euro(target)})
              </Button>
            )}
          </div>
          <label className="block text-sm font-medium">
            Roster import costs (€)
            <Input className="mt-1.5" inputMode="decimal" autoComplete="off" placeholder="Enter allocation"
              value={uploads} onChange={event => setUploads(event.target.value)} aria-invalid={invalidAllocation} />
          </label>
        </div>
        {(invalidTotal || invalidAllocation) && <p role="alert" className="text-sm text-amber-300">
          {excessive ? "Import costs cannot exceed the total." : "Use positive amounts or zero, with up to two decimal places."}
        </p>}
        <dl aria-live="polite" className="grid gap-4 border-t pt-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Gross receipts less costs</dt>
            <dd className="text-lg font-semibold">{costs !== null && !excessive ? euro(gross - costs) : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Cost per batch with a champion</dt>
            <dd className="text-lg font-semibold">{allocation !== null && !excessive && productive ? euro(allocation / productive, 4) : "—"}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}

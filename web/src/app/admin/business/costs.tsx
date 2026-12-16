"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { euro } from "./format"
import type { ReceiptPeriod } from "./report"

const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" })
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

function cents(input: string) {
  const match = input.trim().match(/^(\d{1,9})(?:[.,](\d{1,2}))?$/)
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null
}

function Amount({ label, value, precision, missing = "Unknown" }: { label: string; value: number | null; precision?: number; missing?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-lg font-semibold tabular-nums">{value === null ? missing : euro(value, precision)}</dd>
    </div>
  )
}

function Scenario({ period, target }: { period: ReceiptPeriod; target: number | null }) {
  const [values, setValues] = useState({ fees: "", refunds: "", costs: "", allocation: "" })
  const fees = cents(values.fees)
  const refunds = cents(values.refunds)
  const costs = cents(values.costs)
  const allocation = cents(values.allocation)
  const excessive = costs !== null && allocation !== null && allocation > costs
  const invalid = (input: string) => !!input.trim() && cents(input) === null
  const net = fees !== null && refunds !== null ? period.once + period.recurring - fees - refunds : null
  const profit = net !== null && costs !== null && !excessive ? net - costs : null
  const costPerBatch = allocation !== null && !excessive && period.productive > 0 ? allocation / period.productive : null

  function field(key: keyof typeof values, label: string) {
    return (
      <label className="block text-sm font-medium">
        {label}
        <Input className="mt-1.5" inputMode="decimal" autoComplete="off" placeholder={key === "allocation" ? "Optional" : "Unknown"}
          value={values[key]} onChange={event => setValues({ ...values, [key]: event.target.value })}
          aria-invalid={invalid(values[key]) || (key === "allocation" && excessive)} />
      </label>
    )
  }

  return (
    <div className="space-y-4 border-t pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Local expense scenario · EUR</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Fees, refunds and project costs are missing from the ledger. Enter amounts for the selected period, including zeros where confirmed.
          Use only CereBro’s share of hosting, storage and APIs. Exclude the account-wide Railway bill and convert foreign costs to EUR first.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {field("fees", "Payment fees (€)")}
        {field("refunds", "Refunds and disputes (€)")}
        <div>
          {field("costs", "CereBro operating costs (€)")}
          {target !== null && period.kind !== "current" && (
            <Button type="button" className="h-auto whitespace-normal px-0 py-1.5 text-left text-xs" variant="link"
              onClick={() => setValues({ ...values, costs: (target / 100).toFixed(2) })}>
              Use current funding target as estimate ({euro(target)})
            </Button>
          )}
        </div>
        <div>
          {field("allocation", "Roster import share (€)")}
          <p className="mt-1.5 text-xs text-muted-foreground">
            Included in operating costs · {period.productive} productive {period.productive === 1 ? "batch" : "batches"}
          </p>
        </div>
      </div>
      {(excessive || Object.values(values).some(invalid)) && <p role="alert" className="text-sm text-amber-300">
        {excessive ? "Import costs cannot exceed operating costs." : "Use positive amounts or zero, with up to two decimal places."}
      </p>}
      <dl aria-live="polite" className="grid gap-4 border-t pt-4 sm:grid-cols-3">
        <Amount label="Net receipts" value={net} />
        <Amount label="Estimated profit or loss" value={profit} />
        <Amount label="Cost per batch with a champion" value={costPerBatch} precision={4} missing="—" />
      </dl>
      <p className="text-xs text-muted-foreground">
        Net receipts deduct fees and refunds from gross. Profit also deducts operating costs. Inputs stay in this tab and reset on period change or reload.
      </p>
    </div>
  )
}

export function CostEstimate({ target, periods }: { target: number | null; periods: ReceiptPeriod[] }) {
  const [index, setIndex] = useState(() => Math.max(0, periods.findIndex(period => period.kind === "month")))
  const period = periods[index]
  return (
    <Card id="costs" className="ph-no-capture ph-mask">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Monthly profitability</CardTitle>
          <select aria-label="Receipt period" value={index} onChange={event => setIndex(Number(event.target.value))}
            className="h-10 max-w-full rounded-md border bg-slate-950 px-3 text-sm text-slate-100">
            {periods.map((item, i) => <option key={i} value={i}>
              {item.kind === "rolling" ? "Last 30 complete days" : month.format(item.start) + (item.kind === "current" ? " · in progress" : "")}
            </option>)}
          </select>
        </div>
        <CardDescription>
          {period.kind === "current" ? `Partial month through ${dateTime.format(period.end)}` : date.formatRange(period.start, new Date(period.end.getTime() - 1))}
          {" UTC · "}{period.eurReceipts} EUR {period.eurReceipts === 1 ? "receipt" : "receipts"} by record date
          {period.otherReceipts > 0 && <span className="text-amber-300">
            {" · "}{period.otherReceipts} non-EUR {period.otherReceipts === 1 ? "receipt" : "receipts"} excluded
          </span>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Amount label="Gross receipts" value={period.once + period.recurring} />
          <Amount label="One-time support" value={period.once} />
          <Amount label="Subscriptions including renewals" value={period.recurring} />
        </dl>
        <Scenario key={index} period={period} target={target} />
      </CardContent>
    </Card>
  )
}

import type { Metadata } from "next"
import Link from "next/link"
import { Prisma } from "@prisma/client"
import { ALLIANCE_UNLOCK_THRESHOLD_MINOR } from "@cerebro/core/services/rosterScreenshotQuotaService"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { prisma } from "@/lib/prisma"
import { getMonthlyTargetMinor } from "@/lib/support-config"
import { ensureAdmin } from "../actions"
import { AdminHeader } from "../components/admin-header"
import { Refresh } from "../components/refresh"
import { SectionLinks } from "../components/section-links"
import { CostEstimate } from "./costs"
import { euro, percent } from "./format"
import { readBusinessReport } from "./report"

export const metadata: Metadata = { title: "Business – CereBro Admin" }
export const dynamic = "force-dynamic"

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const fullDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" })
const n = (value: number) => value.toLocaleString("en-GB")

function Metric({ name, value, detail }: { name: string; value: string; detail: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{name}</CardDescription>
        <CardTitle className="break-words text-xl text-white sm:text-2xl">{value}</CardTitle>
        <CardDescription className="text-xs">{detail}</CardDescription>
      </CardHeader>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt className="text-slate-300">{label}</dt>
      <dd className="shrink-0 font-semibold">{typeof value === "number" ? n(value) : value}</dd>
    </div>
  )
}

function Bars({ title, data, money }: { title: string; data: { start: Date; value: number }[]; money?: boolean }) {
  const high = Math.max(1, ...data.map(item => item.value))
  return (
    <div className="space-y-2.5">
      <h3 className="text-sm font-medium">{title}</h3>
      {data.map(({ start, value }) => (
        <div key={start.toISOString()} className="flex items-center gap-3 text-xs">
          <span className="w-12 shrink-0 text-muted-foreground">{date.format(start)}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-muted" aria-hidden>
            <div className={money ? "h-full bg-emerald-400" : "h-full bg-cyan-400"} style={{ width: `${100 * value / high}%` }} />
          </div>
          <span className="min-w-16 text-right">{money ? euro(value) : n(value)}</span>
        </div>
      ))}
    </div>
  )
}

export default async function BusinessPage() {
  await ensureAdmin("MANAGE_SYSTEM")
  const now = new Date()
  const [report, target] = await Promise.all([
    prisma.$transaction(tx => readBusinessReport(tx, now), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }),
    getMonthlyTargetMinor(),
  ])
  const { start, end, history, gross, recurring, once, batches, productive, subscriptions, alliances, conversion, failures } = report
  const empty = batches - productive
  return (
    <div className="ph-no-capture ph-mask space-y-6">
      <AdminHeader id="business" description={`Trends · 30 complete days · ${fullDate.formatRange(start, new Date(end.getTime() - 1))} UTC`}>
        <Link href="/admin/support" className="text-sm text-cyan-300 hover:underline">Manage support</Link>
        <Refresh />
      </AdminHeader>
      <SectionLinks sections={{ trends: "Trends", costs: "Monthly profitability", conversion: "Conversion", recognition: "Recognition" }} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric name="Active MRR now" value={euro(subscriptions.mrr)} detail={`${n(subscriptions.active)} active monthly plans`} />
        <Metric name="Gross receipts" value={euro(gross)} detail={`${euro(recurring)} from subscriptions`} />
        <Metric name="One-time support" value={euro(once)} detail="Included in gross receipts" />
        <Metric name="Productive imports" value={percent(productive, batches)} detail={`${n(productive)} of ${n(batches)} roster batches`} />
      </div>
      <Card id="trends">
        <CardHeader>
          <CardTitle>Receipts and usage</CardTitle>
          <CardDescription>Each row covers five days beginning on the date shown. The scales are independent.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-6 md:grid-cols-2">
            <Bars title="Gross receipts" money data={history.map(b => ({ start: b.start, value: b.once + b.recurring }))} />
            <Bars title="Roster batches" data={history.map(b => ({ start: b.start, value: b.batches }))} />
          </div>
          <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
            Successful EUR payments by record date, excluding anonymized, deleted or revoked records.
            Gross receipts include renewals and precede fees and refunds. MRR estimates recurring revenue from the latest paid amount per active plan.
          </p>
        </CardContent>
      </Card>
      <CostEstimate target={target} periods={report.periods} key={end.toISOString()} />
      <div id="conversion" className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Uploader to first payment</CardTitle>
            <CardDescription>Seven-day conversion estimate across web and Discord</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-2xl font-semibold text-cyan-300">{percent(conversion.paid, conversion.eligible)}</p>
            <p className="text-sm">{n(conversion.paid)} of {n(conversion.eligible)} previously unpaid accounts made a first payment within seven days.</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Uses each identified account’s first roster batch in the period with seven full days of follow-up. Matches Discord IDs to payments in any currency. Includes other support paths and does not establish checkout attribution.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Subscription status</CardTitle>
            <CardDescription>Current snapshot of previously paid EUR plans</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Row label="Active" value={subscriptions.active} />
              <Row label="Past due" value={subscriptions.pastDue} />
              <Row label="Trialing" value={subscriptions.trialing} />
              <Row label="Canceled across all recorded plans" value={subscriptions.canceled} />
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">Cancellation dates are unavailable, so monthly churn cannot be calculated.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Alliance funding</CardTitle>
            <CardDescription>Current access against the {euro(ALLIANCE_UNLOCK_THRESHOLD_MINOR)} rolling goal</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Row label="Alliances with at least two standard wars" value={alliances.repeat} />
              <Row label="Of those, fully funded" value={alliances.funded} />
              <Row label="Of those, partially funded" value={alliances.partial} />
              <Row label="Trial alliances currently funded" value={`${n(alliances.unlocked)} of ${n(alliances.trials)} all-time`} />
              <Row label="Trial alliances with a later standard war in the period" value={alliances.returned} />
              <Row label="Of those, currently locked" value={alliances.returnedLocked} />
              <Row label="Historical sponsorship attribution" value="Unknown" />
            </dl>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Wars count when created in the period with at least one defender. A trial starts on detection, before a save.
              Access follows current members and can expire. Only verified checkout events identify new alliance sponsorships.
            </p>
          </CardContent>
        </Card>
        <Card id="recognition">
          <CardHeader>
            <CardTitle>Recognition failures</CardTitle>
            <CardDescription>{n(empty)} batches with zero champions · {percent(empty, batches)} of all roster batches</CardDescription>
          </CardHeader>
          <CardContent>
            {failures.length ? (
              <dl className="divide-y">{failures.map(reason => <Row key={reason.label} label={reason.label} value={reason.batches} />)}</dl>
            ) : <p className="text-sm">{batches ? "Every batch returned a champion." : "No roster batches in the period."}</p>}
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Counts each cause once per empty batch. A batch can have several causes. Missing or older labels are uncategorized. Includes completed web and Discord champion roster attempts only.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

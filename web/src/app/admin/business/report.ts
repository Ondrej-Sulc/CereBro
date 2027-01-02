import { Prisma } from "@prisma/client"
import {
  ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES,
  ALLIANCE_UNLOCK_THRESHOLD_MINOR,
  getAllianceSupportUnlockWindowStart,
} from "@cerebro/core/services/rosterScreenshotQuotaService"

const DAY = 86_400_000
// Prisma stores UTC timestamps without a timezone. Avoid database-local casts of bound Date values.
const timestamp = (date: Date) => Prisma.sql`${date.toISOString().slice(0, -1)}::timestamp`
const validPayment = Prisma.sql`status = 'succeeded' AND "anonymizedAt" IS NULL AND "deletedAt" IS NULL AND NOT "consentRevoked"`
const roster = Prisma.sql`mode IN ('stats-view', 'bg-view', 'grid-view') AND source IN ('web', 'discord')
  AND status IN ('success', 'partial', 'failed')`

const causes = {
  unsupported_format: "Unsupported format",
  unreadable_image: "Unreadable image",
  low_resolution: "Low resolution",
  low_contrast: "Low contrast",
  no_champions: "No champions detected",
  processing_error: "Processing error",
  unknown: "Uncategorized",
}

type Totals = { recurring: number; once: number; eurReceipts: number; otherReceipts: number; batches: number; productive: number }
type Bucket = Totals & { start: Date; end: Date; monthly: boolean }
export type ReceiptPeriod = Totals & { start: Date; end: Date; kind: "month" | "current" | "rolling" }
type Subscriptions = { active: number; mrr: number; pastDue: number; canceled: number; trialing: number }
type Cohort = { eligible: number; paid: number }
type Alliances = { repeat: number; funded: number; partial: number; trials: number; unlocked: number; returned: number; returnedLocked: number }

// Only counts and amounts leave PostgreSQL. Identity joins, raw metadata and payment IDs stay inside.
export async function readBusinessReport(db: Pick<Prisma.TransactionClient, "$queryRaw">, now: Date) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const start = new Date(end.getTime() - 30 * DAY)
  const matureEnd = new Date(end.getTime() - 7 * DAY)
  const firstMonth = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1))
  // Use the same eligibility, currency and period boundaries for receipts and unit costs.
  const buckets = await db.$queryRaw<Bucket[]>`
    WITH periods AS (
      SELECT start, start + interval '5 days' AS "end", false AS monthly
      FROM generate_series(${timestamp(start)}, ${timestamp(end)} - interval '1 day', interval '5 days') days(start)
      UNION ALL
      SELECT start, LEAST(start + interval '1 month', ${timestamp(now)}), true
      FROM generate_series(${timestamp(firstMonth)}, ${timestamp(now)}, interval '1 month') months(start)
    )
    SELECT periods.*, payments.*, uploads.*
    FROM periods
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM("amountMinor") FILTER (WHERE lower(currency) = 'eur' AND "stripeSubscriptionId" IS NULL), 0)::float8 AS once,
             COALESCE(SUM("amountMinor") FILTER (WHERE lower(currency) = 'eur' AND "stripeSubscriptionId" IS NOT NULL), 0)::float8 AS recurring,
             COUNT(*) FILTER (WHERE lower(currency) = 'eur')::int AS "eurReceipts",
             COUNT(*) FILTER (WHERE lower(currency) <> 'eur')::int AS "otherReceipts"
      FROM "SupportDonation"
      WHERE ${validPayment} AND "createdAt" >= periods.start AND "createdAt" < periods."end"
    ) payments
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS batches, COUNT(*) FILTER (WHERE "processedChampionCount" > 0)::int AS productive
      FROM "RosterUploadEvent"
      WHERE ${roster} AND "createdAt" >= periods.start AND "createdAt" < periods."end"
    ) uploads
    ORDER BY periods.start`

  // Both plan queries mirror preferFundingReceipt. The local id is only a
  // final tie-breaker after equal Stripe timestamps and equal amounts.
  const [subscriptions] = await db.$queryRaw<Subscriptions[]>`
    WITH latest AS (
      SELECT DISTINCT ON ("stripeSubscriptionId") "stripeSubscriptionStatus" AS state, "amountMinor", currency
      FROM "SupportDonation"
      WHERE ${validPayment} AND "stripeSubscriptionId" IS NOT NULL AND "createdAt" < ${timestamp(now)}
      ORDER BY "stripeSubscriptionId", "createdAt" DESC, "amountMinor" ASC, id DESC
    )
    SELECT COUNT(*) FILTER (WHERE state = 'active')::int AS active,
           COALESCE(SUM("amountMinor") FILTER (WHERE state = 'active'), 0)::float8 AS mrr,
           COUNT(*) FILTER (WHERE state = 'past_due')::int AS "pastDue",
           COUNT(*) FILTER (WHERE state = 'trialing')::int AS trialing,
           COUNT(*) FILTER (WHERE state = 'canceled')::int AS canceled
    FROM latest WHERE lower(currency) = 'eur'`

  const [conversion] = await db.$queryRaw<Cohort[]>`
    WITH cohort AS (
      SELECT "discordUserId" AS actor, MIN("createdAt") AS uploaded
      FROM "RosterUploadEvent"
      WHERE ${roster} AND "createdAt" >= ${timestamp(start)} AND "createdAt" < ${timestamp(matureEnd)}
        AND NULLIF("discordUserId", '') IS NOT NULL
      GROUP BY "discordUserId"
    ), first_payment AS (
      SELECT "discordId" AS actor, MIN("createdAt") AS paid
      FROM "SupportDonation" WHERE ${validPayment} AND "discordId" IS NOT NULL
      GROUP BY "discordId"
    )
    SELECT COUNT(*)::int AS eligible, COUNT(*) FILTER (WHERE paid < uploaded + interval '7 days')::int AS paid
    FROM cohort LEFT JOIN first_payment USING (actor)
    WHERE paid IS NULL OR paid > uploaded`

  // Mirror the alliance access rule, including active plans outside the rolling window.
  const [alliances] = await db.$queryRaw<Alliances[]>`
    WITH payments AS (
      SELECT p."allianceId", "stripeSubscriptionId" AS plan, "amountMinor",
             ROW_NUMBER() OVER (PARTITION BY p."allianceId", "stripeSubscriptionId"
                                ORDER BY d."createdAt" DESC, d."amountMinor" ASC, d.id DESC) AS position
      FROM "SupportDonation" d JOIN "Player" p ON p.id = d."playerId"
      WHERE ${validPayment} AND p."allianceId" IS NOT NULL AND d."createdAt" < ${timestamp(now)}
        AND (d."createdAt" >= ${timestamp(getAllianceSupportUnlockWindowStart(now))}
          OR ("stripeSubscriptionId" IS NOT NULL AND "stripeSubscriptionStatus" IN (${Prisma.join([...ACTIVE_SUPPORT_SUBSCRIPTION_STATUSES])})))
    ), funding AS (
      SELECT "allianceId", SUM("amountMinor") AS amount
      FROM payments WHERE plan IS NULL OR position = 1
      GROUP BY "allianceId"
    ), plans AS (
      SELECT "allianceId", COUNT(*) AS wars, MAX("createdAt") AS latest
      FROM "War" w
      WHERE "mapType" = 'STANDARD' AND "createdAt" >= ${timestamp(start)} AND "createdAt" < ${timestamp(end)}
        AND EXISTS (SELECT 1 FROM "WarFight" f WHERE f."warId" = w.id AND f."defenderId" IS NOT NULL)
      GROUP BY "allianceId"
    )
    SELECT COUNT(*) FILTER (WHERE wars >= 2)::int AS repeat,
           COUNT(*) FILTER (WHERE wars >= 2 AND amount >= ${ALLIANCE_UNLOCK_THRESHOLD_MINOR})::int AS funded,
           COUNT(*) FILTER (WHERE wars >= 2 AND amount > 0 AND amount < ${ALLIANCE_UNLOCK_THRESHOLD_MINOR})::int AS partial,
           COUNT(t."warId")::int AS trials,
           COUNT(t."warId") FILTER (WHERE amount >= ${ALLIANCE_UNLOCK_THRESHOLD_MINOR})::int AS unlocked,
           COUNT(*) FILTER (WHERE latest > t."createdAt")::int AS returned,
           COUNT(*) FILTER (WHERE latest > t."createdAt" AND COALESCE(amount, 0) < ${ALLIANCE_UNLOCK_THRESHOLD_MINOR})::int AS "returnedLocked"
    FROM plans FULL JOIN "WarDefenseImportTrial" t USING ("allianceId")
    LEFT JOIN funding USING ("allianceId")`

  // Count each reason once per empty batch. Unknown values never reach the UI.
  const failures = await db.$queryRaw<{ cause: keyof typeof causes; batches: number }[]>`
    SELECT CASE WHEN code IN (${Prisma.join(Object.keys(causes))}) THEN code ELSE 'unknown' END AS cause,
           COUNT(DISTINCT id)::int AS batches
    FROM "RosterUploadEvent"
    LEFT JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(metadata->'failureReasons') = 'array' THEN metadata->'failureReasons' ELSE '[]'::jsonb END
    ) AS reasons(code) ON true
    WHERE ${roster} AND "createdAt" >= ${timestamp(start)} AND "createdAt" < ${timestamp(end)} AND "processedChampionCount" = 0
    GROUP BY 1 ORDER BY 2 DESC, 1`

  const history = buckets.filter(bucket => !bucket.monthly)
  const sum = (field: keyof Totals) => history.reduce((n, bucket) => n + bucket[field], 0)
  const rolling: ReceiptPeriod = {
    kind: "rolling", start, end, once: sum("once"), recurring: sum("recurring"),
    eurReceipts: sum("eurReceipts"), otherReceipts: sum("otherReceipts"), batches: sum("batches"), productive: sum("productive"),
  }
  const periods: ReceiptPeriod[] = buckets.filter(bucket => bucket.monthly).reverse()
    .map((bucket, index) => ({ ...bucket, kind: index === 0 ? "current" : "month" }))
  periods.push(rolling)
  return {
    start, end, history, periods, subscriptions, conversion, alliances,
    failures: failures.map(({ cause, batches }) => ({ label: causes[cause], batches })),
    gross: rolling.recurring + rolling.once, once: rolling.once, recurring: rolling.recurring,
    batches: rolling.batches, productive: rolling.productive,
  }
}

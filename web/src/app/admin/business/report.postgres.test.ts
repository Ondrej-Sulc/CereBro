import { PrismaClient } from "@prisma/client"
import { expect, it } from "vitest"
import { readBusinessReport } from "./report"

const url = process.env.SUPPORT_TEST_DATABASE_URL
const now = new Date("2026-03-31T12:00:00Z")
const day = (n: number) => new Date(Date.UTC(2026, 2, n))

it.skipIf(!url)("aggregates only eligible payments and mature cohorts without leaking identifiable data", async () => {
  const local = new URL(url!)
  if (!["127.0.0.1", "localhost", "[::1]"].includes(local.hostname) || local.pathname !== "/cerebro_test_support" || local.search) {
    throw new Error("Requires the disposable loopback cerebro_test_support database.")
  }
  const db = new PrismaClient({ datasourceUrl: url })
  const rollback = new Error("rollback fixtures")
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'Europe/Prague'`
      await tx.$executeRaw`SET LOCAL cerebro.ordered_subscription_writer = 'on'`
      const blank = await readBusinessReport(tx, now)
      expect(blank).toMatchObject({ gross: 0, batches: 0, failures: [], conversion: { paid: 0, eligible: 0 } })
      expect(blank.history).toHaveLength(6)
      const alliance = await tx.alliance.create({ data: { name: "Synthetic" } })
      const player = await tx.player.create({ data: { discordId: "private-name", ingameName: "Synthetic", allianceId: alliance.id } })
      const second = await tx.alliance.create({ data: { name: "Another" } })
      const node = await tx.warNode.create({ data: { nodeNumber: 1 } })
      const champ = await tx.champion.create({ data: {
        name: "Fixture", shortName: "Fixture", class: "SKILL", obtainable: [], fullAbilities: [], images: {},
      } })
      for (const allianceId of [alliance.id, second.id]) {
        await tx.warDefenseImportTrial.create({ data: { allianceId, warId: "trial", createdAt: day(7) } })
        for (const warNumber of [1, 2]) {
          await tx.war.create({ data: {
            allianceId, season: 1, warNumber, warTier: 1, createdAt: day(10 + warNumber),
            fights: { create: { nodeId: node.id, defenderId: champ.id, battlegroup: 1 } },
          } })
        }
      }
      const payment = { amountMinor: 500, status: "succeeded", currency: "eur", createdAt: day(10) }
      const plan = { ...payment, stripeSubscriptionId: "plan", playerId: player.id, stripeSubscriptionStatus: "active" }
      await tx.supportDonation.createMany({ data: [
        { ...plan, amountMinor: 1000, stripeCheckoutSessionId: "old", createdAt: day(0) },
        { ...plan, stripeCheckoutSessionId: "renewal", amountMinor: 2000 },
        { ...payment, stripeCheckoutSessionId: "one", playerId: player.id, discordId: "private-name" },
        { ...payment, stripeCheckoutSessionId: "two", discordId: "at-seven" },
        { ...payment, stripeCheckoutSessionId: "past", stripeSubscriptionId: "late", stripeSubscriptionStatus: "past_due" },
        { ...payment, stripeCheckoutSessionId: "ended", stripeSubscriptionId: "end", stripeSubscriptionStatus: "canceled" },
        { ...payment, stripeCheckoutSessionId: "today", createdAt: day(31) },
        { ...payment, stripeCheckoutSessionId: "excluded", currency: "usd" },
        { ...payment, stripeCheckoutSessionId: "hidden", consentRevoked: true },
        { ...payment, stripeCheckoutSessionId: "pending", status: "pending" },
      ] })
      const upload = { source: "web", status: "failed", mode: "stats-view", fileCount: 2, createdAt: day(4) }
      await tx.rosterUploadEvent.createMany({ data: [
        { ...upload, discordUserId: "private-name", metadata: { failureReasons: ["low_resolution", "low_resolution"] } },
        { ...upload, discordUserId: "private-name", status: "success", processedChampionCount: 3 },
        { ...upload, discordUserId: "at-seven", createdAt: day(3) },
        { ...upload, discordUserId: "immature", createdAt: day(24), metadata: { failureReasons: ["sensitive text"] } },
        { ...upload, discordUserId: "other", mode: "relics" },
        { ...upload, discordUserId: "unfinished", status: "processing" },
        { ...upload, createdAt: day(31) },
      ] })
      const result = await readBusinessReport(tx, now)
      expect(result).toMatchObject({
        start: day(1), end: day(31), gross: 4000, recurring: 3000, once: 1000, batches: 4, productive: 1,
        subscriptions: { active: 1, mrr: 2000, pastDue: 1, canceled: 1, trialing: 0 },
        conversion: { eligible: 2, paid: 1 },
        alliances: { repeat: 2, trials: 2, funded: 1, partial: 0, unlocked: 1, returned: 2, returnedLocked: 1 },
        failures: [{ label: "Uncategorized", batches: 2 }, { label: "Low resolution", batches: 1 }],
      })
      expect(result.history[1]).toMatchObject({ start: day(6), once: 1000, recurring: 3000 })
      expect(result.periods).toHaveLength(14)
      expect(result.periods[0]).toMatchObject({
        kind: "current", start: day(1), end: now, once: 1500, recurring: 3000,
        eurReceipts: 6, otherReceipts: 1, productive: 1, batches: 5,
      })
      expect(result.periods[1]).toMatchObject({
        kind: "month", start: new Date("2026-02-01T00:00:00Z"), end: day(1),
        once: 0, recurring: 1000, eurReceipts: 1, otherReceipts: 0, productive: 0,
      })
      expect(result.periods[12]).toMatchObject({ kind: "month", start: new Date("2025-03-01T00:00:00Z"), eurReceipts: 0 })
      expect(result.periods[13]).toMatchObject({
        kind: "rolling", start: result.start, end: result.end, once: result.once, recurring: result.recurring,
        eurReceipts: 5, otherReceipts: 1, productive: result.productive,
      })
      expect(JSON.stringify(result)).not.toMatch(/sensitive text|private-name/)

      // The tie must not be decided by the receipt id or delivery order.
      await tx.supportDonation.create({ data: {
        ...plan, id: "aa-tie", stripeCheckoutSessionId: "same-second", amountMinor: 1000,
      } })
      expect(await readBusinessReport(tx, now)).toMatchObject({
        subscriptions: { mrr: 1000 }, alliances: { funded: 0, partial: 1, unlocked: 0 },
      })

      // Local midnight differs from UTC. February also has a leap day in this fixture.
      const febStart = new Date("2024-02-01T00:00:00.000Z")
      const marchStart = new Date("2024-03-01T00:00:00.000Z")
      const feb = { ...payment, currency: "EUR", createdAt: febStart }
      const recurring = { ...feb, stripeSubscriptionId: "private-payment-plan" }
      await tx.supportDonation.createMany({ data: [
        { ...feb, stripeCheckoutSessionId: "jan-last", createdAt: new Date(febStart.getTime() - 1) },
        { ...recurring, stripeCheckoutSessionId: "feb-first" },
        { ...recurring, stripeCheckoutSessionId: "feb-last", amountMinor: 777, createdAt: new Date(marchStart.getTime() - 1) },
        { ...feb, stripeCheckoutSessionId: "feb-once", amountMinor: 1 },
        { ...feb, stripeCheckoutSessionId: "mar-first", createdAt: marchStart },
        { ...feb, stripeCheckoutSessionId: "missing", deletedAt: marchStart },
        { ...feb, stripeCheckoutSessionId: "anonymous", anonymizedAt: marchStart },
        { ...feb, stripeCheckoutSessionId: "failed", status: "failed" },
        { ...feb, stripeCheckoutSessionId: "other-currency", amountMinor: 95000, currency: "jpy" },
      ] })
      const atMidnight = await readBusinessReport(tx, marchStart)
      expect(atMidnight.periods[0]).toMatchObject({ start: marchStart, end: marchStart, eurReceipts: 0 })
      expect(atMidnight.periods[1]).toMatchObject({
        start: febStart, end: marchStart, eurReceipts: 3, otherReceipts: 1, recurring: 1277, once: 1,
      })
      expect(atMidnight.periods[2]).toMatchObject({ eurReceipts: 1, once: 500 })
      expect(JSON.stringify(atMidnight)).not.toContain("private-payment-plan")
      const afterMidnight = await readBusinessReport(tx, new Date(marchStart.getTime() + 1))
      expect(afterMidnight.periods[0]).toMatchObject({ eurReceipts: 1, once: 500 })
      throw rollback
    }, { timeout: 15_000 })
  } catch (error) {
    if (error !== rollback) throw error
  } finally {
    await db.$disconnect()
  }
}, 20_000)

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { expect, it } from "vitest";

const url = process.env.SUPPORT_TEST_DATABASE_URL;

it.skipIf(!url)("migrates existing plans and rejects unordered writes during a rolling upgrade", async () => {
  const target = new URL(url!);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      target.pathname !== "/cerebro_test_support" || target.search) {
    throw new Error("Local cerebro_test_support database required");
  }
  const migration = readFileSync("prisma/migrations/20270102100000_support_subscription_state/migration.sql", "utf8");
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const schema = sql("subscription_test_" + randomUUID().replaceAll("-", ""));
  try {
    // Use the real migration on pre-upgrade data without touching other tests' receipts.
    await sql`CREATE SCHEMA ${schema}`;
    await sql`SET search_path TO ${schema}`;
    await sql`CREATE TABLE "SupportDonation" (
      id text PRIMARY KEY, "stripeSubscriptionId" text, "stripeSubscriptionStatus" text,
      "updatedAt" timestamp NOT NULL DEFAULT now()
    )`;
    await sql`INSERT INTO "SupportDonation" VALUES
      ('one-time', NULL, NULL), ('ended', 'old', 'canceled'), ('late', 'old', 'active'),
      ('current', 'new', 'active'), ('arrears', 'overdue', 'past_due')`;
    await sql.unsafe(migration).simple();
    const status = async (id: string) => (await sql`SELECT "stripeSubscriptionStatus" AS status
      FROM "SupportDonation" WHERE id = ${id}`)[0].status;
    expect(await status("one-time")).toBeNull();
    expect(await status("current")).toBe("active");
    expect(await status("late")).toBe("canceled");

    expect(await status("arrears")).toBe("past_due");
    const states = await sql`SELECT "stripeSubscriptionId" AS id, status, "lastEventAt", "snapshotAt" FROM "SupportSubscriptionState" ORDER BY 1`;
    expect(states.map(s => [s.id, s.status])).toEqual([["new", "active"], ["old", "canceled"], ["overdue", "past_due"]]);
    for (const state of states) {
      expect(state.snapshotAt).toBeInstanceOf(Date);
      expect(state.lastEventAt).toBeNull();
    }

    // Old workers must fail for redelivery, even if a cancellation arrives before any receipt.
    await expect(sql`UPDATE "SupportDonation" SET "stripeSubscriptionStatus" = 'canceled'
      WHERE "stripeSubscriptionId" = 'no-receipt'`).rejects.toMatchObject({ code: "40001" });
    await expect(sql`INSERT INTO "SupportDonation" VALUES ('retry', 'old', 'active')`).rejects.toMatchObject({ code: "40001" });
    await expect(sql`UPDATE "SupportDonation" SET "stripeSubscriptionStatus" = 'active'
      WHERE id = 'arrears'`).rejects.toMatchObject({ code: "40001" });
    expect(await status("arrears")).toBe("past_due");

    // One-time receipts and unrelated data changes remain available.
    await sql`INSERT INTO "SupportDonation" VALUES ('another', NULL, NULL)`;
    await sql`UPDATE "SupportDonation" SET "updatedAt" = now() WHERE id = 'current'`;
    expect(await status("another")).toBeNull();

    await sql.begin(async tx => {
      await tx`SET LOCAL cerebro.ordered_subscription_writer = 'on'`;
      await tx`INSERT INTO "SupportDonation" VALUES ('verified', 'old', 'canceled')`;
      await tx`UPDATE "SupportDonation" SET "stripeSubscriptionStatus" = 'canceled' WHERE id = 'ended'`;
    });
    expect(await status("verified")).toBe("canceled");
    // The same pooled connection cannot carry the marker into its next transaction.
    await expect(sql`INSERT INTO "SupportDonation" VALUES ('stale', 'new', 'active')`).rejects.toMatchObject({ code: "40001" });
  } finally {
    await sql`ROLLBACK`;
    await sql`RESET search_path`;
    await sql`DROP SCHEMA IF EXISTS ${schema} CASCADE`;
    await sql.end();
  }
});

BEGIN;

CREATE TABLE "SupportSubscriptionState" (
    "stripeSubscriptionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastEventAt" TIMESTAMP(3),
    "snapshotAt" TIMESTAMP(3),
    CONSTRAINT "SupportSubscriptionState_pkey" PRIMARY KEY ("stripeSubscriptionId")
);

-- Keep the snapshot and receipt reconciliation atomic with respect to webhook
-- writers. Readers can continue while we copy the existing subscriptions.
LOCK TABLE "SupportDonation" IN SHARE ROW EXCLUSIVE MODE;

-- Prefer the most restrictive status on inconsistent legacy receipts. Receipt
-- dates do not timestamp status changes, so snapshot all plans at the same
-- cutoff. Keep this separate from signed events so a status change in flight
-- during the migration can be checked against the current subscription.
INSERT INTO "SupportSubscriptionState" ("stripeSubscriptionId", "status", "snapshotAt")
SELECT DISTINCT ON ("stripeSubscriptionId") "stripeSubscriptionId", "stripeSubscriptionStatus",
    date_trunc('second', statement_timestamp() AT TIME ZONE 'UTC')
FROM "SupportDonation"
WHERE "stripeSubscriptionId" IS NOT NULL AND "stripeSubscriptionStatus" IS NOT NULL
ORDER BY "stripeSubscriptionId",
    CASE "stripeSubscriptionStatus"
        WHEN 'canceled' THEN 0
        WHEN 'incomplete_expired' THEN 1
        WHEN 'unpaid' THEN 2
        WHEN 'paused' THEN 3
        WHEN 'past_due' THEN 5
        WHEN 'trialing' THEN 6
        WHEN 'active' THEN 7
        ELSE 4
    END, "updatedAt" DESC, "id";

UPDATE "SupportDonation" AS receipt
SET "stripeSubscriptionStatus" = state."status"
FROM "SupportSubscriptionState" AS state
WHERE receipt."stripeSubscriptionId" = state."stripeSubscriptionId"
  AND receipt."stripeSubscriptionStatus" IS DISTINCT FROM state."status";

-- Fail old webhook deliveries for retry during a rolling upgrade. A statement
-- trigger also covers a cancellation that arrives before the first receipt.
-- An insert trigger only applies to subscriptions so one-time payments continue.
CREATE FUNCTION require_ordered_subscription_writer() RETURNS trigger AS $$
BEGIN
    IF current_setting('cerebro.ordered_subscription_writer', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'Retry subscription delivery with the updated webhook handler' USING ERRCODE = '40001';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER require_ordered_subscription_update
BEFORE UPDATE OF "stripeSubscriptionStatus", "stripeSubscriptionId" ON "SupportDonation"
FOR EACH STATEMENT EXECUTE FUNCTION require_ordered_subscription_writer();

CREATE TRIGGER require_ordered_subscription_insert
BEFORE INSERT ON "SupportDonation"
FOR EACH ROW WHEN (NEW."stripeSubscriptionId" IS NOT NULL)
EXECUTE FUNCTION require_ordered_subscription_writer();

COMMIT;

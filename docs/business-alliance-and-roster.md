# Business, alliance funding and roster import checks

## What changed

- **Roster uploads** check images in the browser and on the server. An invalid selection fails before recognition or a quota reservation. A completed free web roster batch that returns no champions earns one screenshot back, at most once per uploader per calendar month. Files in a successful or partially successful batch still count. The credit applies to web champion rosters only. Existing personal and alliance benefits stay in place.
- **Alliance funding** is available from the alliance overview and the locked defender importer. Members can copy a link for Discord. Only an active profile in that alliance can see its funding page or use the dedicated checkout. The existing €25 monthly tier can cover the goal. The one-time option covers the shortfall subject to the configured minimum. The funding page shows when access is projected to end if membership and payment status stay the same.
- **Admin → Business** requires `MANAGE_SYSTEM`. Reports contain aggregate figures only. Costs are local estimates and reset on reload. The funding target can be used as an explicit estimate. Enter actual costs for the same 30 days, including payment fees and refunds, before drawing conclusions about profit. Roster costs are a subset of total costs.

## Interpreting results

Use the 30 complete UTC days shown on the dashboard for the financial and usage trends. MRR and subscription statuses are current snapshots of previously paid EUR plans. Canceled plans have no reliable cancellation date. The dashboard cannot calculate monthly churn. The seven-day conversion estimate links previously unpaid uploaders to their first successful support payment through any channel. A trial counted as unlocked reflects the alliance's current membership and funding.

For checkout attribution in PostHog, filter to `deployment_tier = production` and `source = alliance_support`. Follow distinct users from `alliance_checkout_clicked` through `support_checkout_started` and `support_webhook_completed`. Compare the war planner and shared page using the click's `location`. A copy event (`alliance_support_link_copied`) records a successful clipboard write. It cannot confirm delivery in Discord. Reconcile amounts against the payment processor.

The recognition panel counts completed champion roster batches across web and Discord. Preflight rejections never run recognition and are outside the denominator. Historical events without failure codes are uncategorized. For a like-for-like comparison to the web baseline, filter completed web batches to `stats-view` and `grid-view` and measure the share with zero processed champions. Aim for less than 5% while tracking repeated attempts and cost per productive batch.

## Verification and release

1. On beta with live credentials, confirm both contextual checkout screens show preview mode. The general support page still uses the configured billing account. Use Stripe test mode with a matching test webhook for hosted checkout checks.
2. Verify a nonmember sees no funding details, a member can copy the link, and an outdated quote cannot start checkout. Try the one-time minimum, monthly sponsorship, cancellation and repeated confirmation. Check access from the original tab. Separate members can complete already-open sessions even after the goal is met. Support follows each linked player if they change alliances.
3. Check invalid screenshots, a zero-result batch, and simultaneous web retries. Web roster and relic uploads reserve gross usage before processing. A hard shutdown can leave a counted `processing` row. Review those rows against application logs before correcting usage. Discord retains its existing allowance check and cannot use the web credit.
4. Verify a non-financial admin cannot access the report. Compare five-day totals to the ledger for the displayed window. Keep production credentials and real customer data out of tests.

No schema migration or new environment variables are required. The PostgreSQL suites use a disposable loopback database named `cerebro_test_support` via `SUPPORT_TEST_DATABASE_URL`, as configured in CI. Rolling back removes the new entry points and retry credit. Existing contributions remain linked under the same payment and membership rules.

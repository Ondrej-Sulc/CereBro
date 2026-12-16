# Business, alliance funding and roster import checks

## What changed

- **Roster uploads** check images in the browser and on the server. An invalid selection fails before recognition or a quota reservation. A completed free web roster batch that returns no champions earns one screenshot back, at most once per uploader per calendar month. Files in a successful or partially successful batch still count. The credit applies to web champion rosters only. Existing personal and alliance benefits stay in place.
- **Alliance funding** is available from the alliance overview and the locked defender importer. Members can copy a link for Discord. Only an active profile in that alliance can see its funding page or use the dedicated checkout. The existing €25 monthly tier can cover the goal. The one-time option covers the shortfall subject to the configured minimum. The funding page shows when access is projected to end if membership and payment status stay the same.
- **Free war follow-up** shows the actual saved count and pooled monthly shortfall to an officer in that alliance after a positive trial save. The shortfall can be below the checkout minimum. Officers can open or copy the existing member link and keep planning. Dismissal lasts across battlegroups for that planner visit. The first detected node still starts the free war.
- **Admin → Business** requires `MANAGE_SYSTEM`. Reports contain aggregate figures only. Monthly profitability uses a local expense scenario. Inputs reset when changing the period or reloading the page.

## Interpreting results

Use the 30 complete UTC days shown on the dashboard for the financial and usage trends. MRR and subscription statuses are current snapshots of previously paid EUR plans. Canceled plans have no reliable cancellation date. The dashboard cannot calculate monthly churn. The seven-day conversion estimate links previously unpaid uploaders to their first successful support payment through any channel. A trial counted as unlocked reflects the alliance's current membership and funding.

For checkout attribution in PostHog, filter to `deployment_tier = production` and `source = alliance_support`. Follow distinct users from `alliance_checkout_clicked` through `support_checkout_started` and `support_webhook_completed`. Compare the war planner and shared page using the click's `location`. A copy event (`alliance_support_link_copied`) records a successful clipboard write. It cannot confirm delivery in Discord. Reconcile amounts against the payment processor.

The recognition panel counts completed champion roster batches across web and Discord. Preflight rejections never run recognition and are outside the denominator. Historical events without failure codes are uncategorized. For a like-for-like comparison to the web baseline, filter completed web batches to `stats-view` and `grid-view` and measure the share with zero processed champions. Aim for less than 5% while tracking repeated attempts and cost per productive batch.

## Following trial alliances

Filter **all** events to `deployment_tier = production`. Apply checkout source filters only to funding steps. Use counts and denominators by week of first useful save. The trial launched 8 December 2026 and dedicated checkout launched 13 December. The new cohort fields only exist from this release. Keep earlier attribution unknown and report small, immature cohorts separately.

| Question | Count once per alliance unless specified |
| --- | --- |
| Did the trial deliver value? | Start with the first `war_defender_import_save_finished` with `outcome = success`, `access_mode = trial_active` and `changed_node_count > 0`. Use `alliance_cohort` across server events. Multiple batches and officers still represent one alliance. `trial_funding_eligible` indicates an officer was eligible for the receipt. |
| How often did officers copy? | For `location = trial_save`, divide distinct officer and alliance pairs with `alliance_support_link_copied` after `war_defender_import_trial_funding_shown` by all pairs shown the receipt. Match client identity and `alliance_id` on both events. The save carries both alliance keys. Manual copy and blocked analytics are unobserved. |
| Did they return? | Find a later `war_plan_created` with the same cohort. This measures a committed standard web plan, even if still empty. A `war_defender_import_unlock_opened` by `alliance_id` measures opening the lock. A successful changed save with `access_mode = paid` measures use of funded access, which may be on the original war. |
| Did they fund or renew? | Match later `alliance_funding_confirmed` by cohort. Split `funding_kind` into `one_time`, `sponsorship` (initial subscription) and `renewal` (paid cycle). Report repeat funding in a subsequent month separately from multiple members pooling in the same month. |

For seven- and 30-day outcomes include only alliances with that much follow-up. Count the first confirmed top-up or sponsorship after the save even if it precedes the next plan. For recurring retention, start at a confirmed sponsorship and allow a full second billing cycle. A renewal alone cannot establish a new sponsorship. Avoid attributing later payments causally to a copy.

The server derives a pseudonymous target from verified alliance membership at dedicated checkout. Signed checkout and subscription metadata carry it forward. The first active settlement emits a separate alliance event without a payer identity, amount or payment ID. Exclude these group events from user counts. Duplicate webhooks and prorations do not count again. Legacy checkouts without a target, general support and roster purchases cannot be assigned to an alliance from today's membership. The dashboard shows current eligibility separately, which can change after a profile moves or support expires. Analytics is best effort. Use the receipt ledger for money.

## Monthly reconciliation

Open **Admin → Business → Monthly profitability**. The default is the last full UTC calendar month. The selector offers 12 completed months, the current month through the report timestamp and the last 30 complete days. The last option uses exactly the six five-day trend buckets.

1. Reconcile gross to successful EUR `SupportDonation` rows by `createdAt` from the start inclusive to the next boundary exclusive. The record date may precede settlement. Exclude anonymized, deleted and consent-revoked rows. Count each recorded payment once, including each renewal. Gross equals one-time receipts plus subscription receipts. MRR and the support progress bar use different rules and cannot be added to receipts.
2. Compare the count and total to processor records privately. Check delayed settlements, missing records and refunds. Other currencies are counted separately and excluded from EUR totals. Reconcile those externally using actual exchange amounts before drawing conclusions about the whole project.
3. Enter EUR payment fees and refunds or dispute losses for that period from the processor. Account for each deduction once and avoid subtracting amounts already removed from gross. Net receipts equal gross less these two entries. There are no recorded fee, refund, payout or processor net fields here.
4. Add CereBro’s allocated hosting, storage, recognition, API and other operating charges for the same period. For Railway, isolate the CereBro project and services and use only their share after credits. Exclude unrelated projects and the account-wide USD total. Use the actual EUR charge or record the exchange rate and date privately. Enter the combined EUR operating cost once. The configured funding target is an optional budget estimate and provides no evidence of incurred costs.
5. Estimated operating profit or loss equals net receipts less operating costs. Leave unknown amounts blank and enter zero only for a confirmed zero. The optional roster import share is already part of operating costs. It only supplies the cost per productive batch for the selected period.

Keep receipts, customer details and cost worksheets outside source control. The calculator does not save inputs or send them to a server. It models the selected EUR activity and cannot establish audited profit or a bank payout.

## Verification and release

1. On beta with live credentials, confirm both contextual checkout screens show preview mode. The general support page still uses the configured billing account. Use Stripe test mode with a matching test webhook for hosted checkout checks.
2. Verify a nonmember sees no funding details, a member can copy the link, and an outdated quote cannot start checkout. Try the one-time minimum, monthly sponsorship, cancellation and repeated confirmation. Check access from the original tab. Separate members can complete already-open sessions even after the goal is met. Support follows each linked player if they change alliances.
3. Check invalid screenshots, a zero-result batch, and simultaneous web retries. Web roster and relic uploads reserve gross usage before processing. A hard shutdown can leave a counted `processing` row. Review those rows against application logs before correcting usage. Discord retains its existing allowance check and cannot use the web credit.
4. Verify a non-financial admin cannot access the report. Compare five-day totals to the ledger for the displayed window. Keep production credentials and real customer data out of tests.

No schema migration or new environment variables are required. The PostgreSQL suites use a disposable loopback database named `cerebro_test_support` via `SUPPORT_TEST_DATABASE_URL`, as configured in CI. Rolling back removes the new entry points and retry credit. Existing contributions remain linked under the same payment and membership rules.

# Roster checkout and war traffic

## What changed

Roster and relic scans share five free screenshots per uploader each calendar month across the web and Discord. Unlimited scans require an active personal subscription at any tier or €25 in eligible alliance support over a rolling 30 days. One-time gifts still count toward the alliance goal. They no longer buy personal screenshot access. Masteries imports use the same personal subscription check and have no alliance unlock or free allowance.

Existing supporters with a successful personal contribution before 15:48 on December 26, 2026 (Prague time) keep personal access to both screenshot features through March 26, 2027 (Prague time). The grace period expires automatically. Subscription and alliance eligibility are checked independently on every request.

The web roster form checks the selected batch before compressing files. When the uploader is over the limit, they can keep only the files that fit, wait for the reset, open the general support page or subscribe at €5/month through Stripe Checkout. The server verifies the active uploader and their current allowance again before creating a session. The roster checkout endpoint rejects older one-time offers.

The original tab holds the files. Keep it open. Returning to the tab or pressing **Check access** reads the uploader's private quota again. A successful return URL alone never unlocks access. Files are only submitted when the user explicitly uploads. Reloading the original tab loses its local selection.

## Measuring conversion

In PostHog, filter to `deployment_tier = production` and `source = roster_screenshots`. Both beta and production use a production Next.js build, so filtering on `env` alone mixes them. Count distinct people by web user identity. Use an ordered funnel with a seven-day conversion window, then repeat at 30 days once cohorts have had time to mature.

| Event | Meaning |
| --- | --- |
| `roster_screenshot_limit_viewed` | The upload form showed the limit panel. Changing the number of files while the panel stays open does not start another impression. |
| `roster_screenshot_checkout_clicked` | The uploader chose an inline payment option. |
| `support_checkout_started` | Stripe created a session with a checkout URL. |
| `support_webhook_completed` | A verified initial checkout succeeded and the first supporter-role job was created. Renewals and duplicate deliveries do not count as new conversions. |
| `roster_upload_completed` | The server processed the batch. Filter to `champion_count > 0` for productive imports. |

Break down checkout steps by `mode` (payment or subscription). Track `roster_screenshot_upload_resumed` separately for successful uploads from the original form after a checkout and access refresh. A new tab or later visit may complete an upload without this client event. Evaluate the free path with limit viewed → productive import, excluding intervening payments. Keep an eye on percentage of productive imports, repeat uploads and support revenue per eligible account.

The separate `roster_screenshot_quota_rejected` server event only counts requests rejected by the quota check. Most limit views happen before an upload request, so server rejections alone will undercount exposure. Permission errors are excluded. The initial impression, click and resumed events depend on browser analytics. General support page purchases and Discord uploads are outside the inline checkout funnel. Reconcile amounts, refunds, fees and renewals against Stripe independently.

## Measuring war traffic

Compare similar war days and durations for the same Railway production service. Use totals over each interval, split by status.

```text
http{service="CereBro - Website"} rollup sum(tx_bytes)
http{service="CereBro - Website" path="/api/war-planning/fights"} rollup sum(tx_bytes) by http_status
http{service="CereBro - Website" path="/api/war-planning/fights"} rollup count by http_status
```

Divide total endpoint bytes by the combined count of 200 and 304 responses. Check the 304 share and total bytes alongside active war counts. Validate savings against billed network usage. HTTP response bytes alone do not measure costs. Hidden tabs pause periodic refreshes. Visible tabs still authorize every poll and recheck current fight data, including recording access, before a matching validator can return 304.

## Release checks

- The beta roster uploader shows a preview and blocks live checkout when Stripe test credentials are absent. This safeguard only covers the roster flow. Do not use the general support page for test payments.
- Use test-mode Stripe on a non-production environment. Try cancel, retry, a delayed webhook and a repeated webhook. Confirm exactly one role job per successful payment and no automatic upload. The signed webhook integration tests use a disposable loopback PostgreSQL database and synthetic Stripe events.
- Try a free reduction, an active subscription, an existing donor during and after grace, an alliance unlock and an officer uploading to another roster. Check that the allowance belongs to the uploader.
- Open the same war in two authorized sessions. Confirm that edits and changed video visibility reach the other session, a foregrounded tab refreshes immediately and switching battlegroups never reuses another group's fights.
- No migration or new environment variables are needed. Reverting the web changes restores the previous flow without changing historical payment records.

# Daily production error triage

Run on demand in [PostHog EU project 97072](https://eu.posthog.com/project/97072/error-tracking).
Scope is `web-client`, `env=production`, exact host `cerebro-bot.com` and production
or missing deployment tier (older builds). Server, bot and beta events are excluded.

## Run once

1. Confirm the region and project. Pass [the SQL file](../scripts/posthog-daily-triage.sql)
   as `query` to the connected PostHog `execute-sql` tool with `truncate: false`,
   or run it in the SQL editor without saving.
2. Record `end_utc`, the start of the current UTC hour. Compare the preceding
   24 hours with the previous 24. The seven-day window ends at the same cutoff.
   Starts are inclusive and ends exclusive.
3. Check the row count against `total_rows`. To repeat or page, replace
   `toStartOfHour(toTimeZone(now(), 'UTC'))` with the recorded cutoff as
   `toDateTime('YYYY-MM-DD HH:00:00', 'UTC')`. Add `OFFSET 100`, then `OFFSET 200`
   after `LIMIT 100` as needed. Check for late arrivals if results change.

## Prioritize

- **All exceptions** counts distinct tracked people (distinct-ID fallback),
  nonempty sessions and unique event UUIDs. Check that issue rows including
  **Unlinked** sum to `reports_24h`. Never sum users or sessions across groups.
  Missing summaries mean no matches in seven days. Check ingestion and filters.
- **Verify write** groups actions across issue IDs. **Review write issue** links
  the groups. Use `write_users` for the affected subset of mixed groups.
  **Check flow** flags screen errors, sign-in, support and roster upload.
- Review by reach, then inspect one-session bursts, opaque scripts and network
  hints. `kinds` and `areas` show the top two labels. `groups_24h` uses merged
  issue IDs. Client reporting can throttle repeated errors per source.
- In `areas`, public `/quests` and its descendants map to **Quest Explorer**.
  `/planning/quests` and its descendants remain **Quest planner**. For example,
  `/quests?view=map` matches the explorer, while `/quests-preview` stays **Other**.
  The report omits route IDs, query strings and fragments.
- **New group** uses creation time. **First in 7d** has no earlier scoped report.
  **Returned** had an earlier report and a quiet prior day. **Spike candidate**
  requires at least twice the prior users and three additional users. Check
  issue status, build and timing before calling a regression.
- **Pageviews** gives traffic context. Some errors precede a tracked view.
  Keep **Reload signals** separate. The [version checker](website-rollout.md#background-tabs-and-deployment-latency)
  began deferring hidden tabs and counting a poll once on 13 December 2026.
  Avoid comparing raw reload counts across that change.

## Check the evidence

**Fight save** reports thrown [planner calls](../web/src/components/war-planning/hooks/use-war-planning.ts).
Returned rejections take a separate path. In a local fixture, a throw before
writing and a lost acknowledgement both roll back the optimistic edit. Compare
the edited fields in a fresh `GET /api/war-planning/fights` poll started after
settlement for the same war and battlegroup. Concurrent edits can confound a
live read. Never retry a live save as a diagnostic.

**React #418** has a family total and HTML and text variants. The [capture hook](../web/src/lib/observability/posthog-before-send.ts)
adds hints to existing reports. `instrumented` counts sessions carrying the
navigation field. `reload_marker` counts sessions with a reload starting within
ten seconds of the deployment marker. `translation_marker` counts sessions
with a translated document class. They can overlap and cannot establish cause.
Before rollout, expect zero coverage and possible unknown-property warnings for
`hydration_navigation` and `hydration_translation_marker`. [Private source maps](error-tracking-fixes.md#private-source-maps)
require a separate build decision.

## Hand off privately

Give the cutoff, reach changes, top actions with issue links, uncertainty and
next checks. Mention noise separately. Keep aggregates in the authorized thread.
Omit raw paths, messages, stacks, identifiers and replays. Do not commit results,
change issue status, publish a dashboard or schedule a run.

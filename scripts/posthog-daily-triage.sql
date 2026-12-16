-- Run manually in EU project 97072. See docs/posthog-daily-triage.md.
WITH
    toStartOfHour(toTimeZone(now(), 'UTC')) AS cutoff,
    scoped AS (
        SELECT
            timestamp, uuid, event,
            coalesce(nullIf(nullIf(toString(person_id), ''), '00000000-0000-0000-0000-000000000000'), nullIf(distinct_id, '')) AS actor,
            nullIf($session_id, '') AS sid,
            coalesce(nullIf(nullIf(toString(issue_id), ''), '00000000-0000-0000-0000-000000000000'), properties.$exception_issue_id, '') AS issue_key,
            properties.source AS src,
            properties.$exception_values[1] AS message,
            properties.$exception_types[1] AS error_type,
            concat(ifNull(properties.$pathname, ''), '/') AS route,
            properties.hydration_navigation AS navigation,
            properties.hydration_translation_marker AS translated
        FROM events
        WHERE timestamp >= cutoff - INTERVAL 168 HOUR AND timestamp < cutoff
          AND event IN ('$exception', 'web_deployment_mismatch_reloaded', '$pageview')
          AND properties.$host = 'cerebro-bot.com'
          AND properties.component = 'web-client' AND properties.env = 'production'
          AND ifNull(properties.deployment_tier, 'production') = 'production'
    ),
    classified AS (
        SELECT
            timestamp, uuid, actor, sid, event,
            timestamp >= cutoff - INTERVAL 24 HOUR AS recent,
            timestamp >= cutoff - INTERVAL 48 HOUR AND timestamp < cutoff - INTERVAL 24 HOUR AS previous,
            if(issue_key != '00000000-0000-0000-0000-000000000000'
                AND match(issue_key, '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'), issue_key, 'Unlinked') AS issue,
            multiIf(
                event != '$exception', '',
                src = 'war_planning_save_fight', 'Fight save',
                src = 'defense_planning_save_placement', 'Defense save',
                startsWith(src, 'quest_timeline_save_') OR src = 'quest_timeline_remove_team_member', 'Quest edit',
                src = 'roster_update_form_submit', 'Roster submission',
                src = 'war_video_upload_submit', 'Video submission',
                src = 'profile_roster_update_prestige', 'Roster update',
                src IN ('war_planning_create_war', 'war_planning_delete_war', 'war_planning_close_war',
                    'war_planning_update_war_details', 'war_planning_update_status', 'war_planning_add_extra_champion',
                    'war_planning_remove_extra_champion', 'war_planning_add_war_ban', 'war_planning_remove_war_ban'), 'War edit',
                ''
            ) AS mutation,
            multiIf(
                -- The appended slash also covers a bare root. Match only a full path segment.
                match(route, '^/quests[/?#]'), 'Quest Explorer',
                match(route, '^/planning/quests[/?#]'), 'Quest planner',
                startsWith(route, '/planning/defense/'), 'Defense',
                startsWith(route, '/planning/'), 'War planner',
                startsWith(route, '/auth/'), 'Sign-in',
                startsWith(route, '/support/'), 'Support',
                startsWith(route, '/profile/update/'), 'Roster upload',
                startsWith(route, '/profile/roster/') OR startsWith(route, '/champions/'), 'Champions/roster',
                startsWith(route, '/alliance/'), 'Alliance',
                startsWith(route, '/analysis/'), 'Season analysis',
                startsWith(route, '/war-videos/'), 'War videos',
                route = '//', 'Home', 'Other'
            ) AS area,
            multiIf(
                event = '$pageview', 'Pageview',
                event = 'web_deployment_mismatch_reloaded', if(src IN ('version_checker_poll', 'version_checker_response_header'), 'Proactive', 'Other recovery'),
                message LIKE 'Minified React error #418;%args[]=HTML%', 'React #418 HTML',
                message LIKE 'Minified React error #418;%args[]=text%', 'React #418 text',
                message LIKE 'Minified React error #418;%' OR message = 'Minified React error #418', 'React #418',
                message LIKE 'Minified React error #310;%', 'React #310',
                message LIKE '%Server Components render%', 'Server render',
                message LIKE '%unexpected response%', 'Unexpected response',
                message IN ('Failed to fetch', 'Load failed', 'Network request failed') OR error_type = 'NetworkError'
                    OR (error_type = 'TypeError' AND message ILIKE '%network%'), 'Network hint',
                error_type = 'RangeError' AND message ILIKE '%maximum call stack%', 'Call stack limit',
                message LIKE '%removeChild%' OR message LIKE '%insertBefore%', 'DOM change',
                message IN ('Script error.', 'Script error'), 'Opaque script',
                error_type IN ('TypeError', 'AbortError', 'RangeError', 'ChunkLoadError', 'SyntaxError', 'ReferenceError', 'DOMException'), error_type,
                'Other'
            ) AS category,
            src IN ('root_error_boundary', 'war_map_render', 'war_planning_fetch_data',
                'defense_planning_fetch_placements', 'war_video_upload_page_fetch_data') AS screen_error,
            navigation, translated
        FROM scoped
    ),
    buckets AS (
        -- Count the union in each summary. Users and sessions can overlap across issues.
        SELECT *, arrayJoin(multiIf(
            event = '$pageview', ['Pageviews'],
            event = 'web_deployment_mismatch_reloaded', ['Reload signals'], [
            'All exceptions', issue, mutation, if(mutation != '', 'All write errors', ''),
            if(startsWith(category, 'React #418'), 'React #418', ''),
            if(category IN ('React #418 HTML', 'React #418 text'), category, '')
        ])) AS bucket
        FROM classified
    ),
    impact AS (
        SELECT
            bucket,
            uniqExactIf(actor, recent) AS users_24h, uniqExactIf(actor, previous) AS prior_users,
            uniqExactIf(sid, recent) AS sessions_24h, uniqExactIf(sid, previous) AS prior_sessions,
            uniqExactIf(uuid, recent) AS reports_24h, uniqExactIf(uuid, previous) AS prior_reports,
            uniqExact(actor) AS users_7d, uniqExact(sid) AS sessions_7d,
            uniqExactIf(issue, recent AND event = '$exception' AND issue != 'Unlinked') AS groups_24h,
            min(timestamp) AS first_in_week,
            arrayStringConcat(topKIf(2)(category, recent), ', ') AS kinds,
            arrayStringConcat(topKIf(2)(area, recent), ', ') AS areas,
            arrayStringConcat(groupUniqArrayIf(mutation, recent AND mutation != ''), ', ') AS writes,
            uniqExactIf(actor, recent AND mutation != '') AS write_users,
            countIf(recent AND (screen_error OR area IN ('Sign-in', 'Support', 'Roster upload'))) AS check_flow,
            uniqExactIf(sid, recent AND startsWith(category, 'React #418') AND navigation = 'reload_with_marker') AS reload_marker,
            uniqExactIf(sid, recent AND startsWith(category, 'React #418') AND translated = true) AS translation_marker,
            uniqExactIf(sid, recent AND startsWith(category, 'React #418') AND navigation IS NOT NULL) AS instrumented
        FROM buckets
        WHERE bucket != ''
        GROUP BY bucket
        HAVING reports_24h > 0 OR bucket IN ('All exceptions', 'All write errors', 'Reload signals', 'Pageviews', 'React #418')
    )
SELECT
    multiIf(
        bucket IN ('All exceptions', 'All write errors', 'Reload signals', 'Pageviews') OR startsWith(bucket, 'React #418'), '0 Summary',
        bucket = writes, '1 Verify write',
        writes != '', '2 Review write issue',
        check_flow > 0, '3 Check flow',
        users_24h > 1, '4 Investigate', '5 Inspect'
    ) AS review,
    if(length(bucket) = 36, concat('https://eu.posthog.com/project/97072/error-tracking/', bucket), bucket) AS topic,
    users_24h, prior_users, sessions_24h, prior_sessions, reports_24h, prior_reports,
    multiIf(
        bucket IN ('Reload signals', 'Pageviews'), 'Context only',
        reports_24h = 0, 'Quiet',
        meta.created >= cutoff - INTERVAL 24 HOUR AND meta.created < cutoff, 'New group',
        first_in_week >= cutoff - INTERVAL 24 HOUR, 'First in 7d',
        prior_reports = 0, 'Returned',
        users_24h >= 2 * prior_users AND users_24h >= prior_users + 3, 'Spike candidate',
        users_24h > prior_users, 'Up', users_24h < prior_users, 'Down', 'Flat'
    ) AS change,
    kinds, writes, write_users, areas, users_7d, sessions_7d, groups_24h, meta.state,
    instrumented, reload_marker, translation_marker, cutoff AS end_utc, count() OVER () AS total_rows
FROM impact
LEFT JOIN (SELECT toString(id) AS issue_key, toString(status) AS state, created_at AS created FROM system.error_tracking_issues) AS meta
    ON impact.bucket = meta.issue_key
ORDER BY review, bucket IN ('Reload signals', 'Pageviews'), write_users DESC, users_24h DESC, sessions_24h DESC, topic
LIMIT 100

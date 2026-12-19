import { Prisma } from "@prisma/client";
import { RUN_REVIVES_MAX } from "../explorer-quest-runs/types";

// The aggregate cannot decode each run in JS without loading other people's private branches.
// Mirror the v1 decodeState schema in PostgreSQL. guides.postgres.test.ts checks both readers.
function safeKey(text: Prisma.Sql) {
  // JS length counts UTF-16 code units. Only long multibyte keys need the supplementary-plane check.
  return Prisma.sql`(
    ${text} NOT IN ('', '__proto__', 'constructor', 'prototype')
    AND ${text} !~ '[\\u0001-\\u001F\\u007F-\\u009F]'
    AND (octet_length(${text}) <= 512 OR
      length(regexp_replace(${text}, '[\\U00010000-\\U0010FFFF]', '..', 'g')) <= 512)
  )`;
}

function integer(value: Prisma.Sql, min: number, max: number) {
  return Prisma.sql`(
    jsonb_typeof(${value}) = 'number' AND (${value} #>> '{}') ~ '^[0-9]+([.]0+)?$'
    AND ${value} BETWEEN to_jsonb(${min}::int) AND to_jsonb(${max}::int)
  )`;
}

function pick(value: Prisma.Sql) {
  return Prisma.sql`CASE jsonb_typeof(${value})
    WHEN 'null' THEN true
    WHEN 'object' THEN
      (${value}) - ARRAY['championId','stars'] = '{}'::jsonb
      AND ${integer(Prisma.sql`${value}->'championId'`, 1, 2147483647)}
      AND (${value}->'stars' = 'null'::jsonb OR ${integer(Prisma.sql`${value}->'stars'`, 1, 7)})
    ELSE false END`;
}

function digest(key: "ruleDigest" | "createDigest") {
  return Prisma.sql`(NOT r.state ? ${key} OR (
    jsonb_typeof(r.state->${key}) = 'string' AND length(r.state->>${key}) = 64
    AND r.state->>${key} !~ '[^a-f0-9]'
  ))`;
}

// CASE guards object and array operations even if a damaged row reaches the query.
// A bad sibling assignment or duplicated synergy invalidates the entire saved state.
export const readableCounterState = Prisma.sql`
  CASE WHEN jsonb_typeof(r.state) = 'object' AND r.state->'version' = '1'::jsonb
    AND jsonb_typeof(r.state->'choices') = 'object'
    AND jsonb_typeof(r.state->'inactiveChoices') = 'object'
    AND jsonb_typeof(r.state->'selections') = 'object'
    AND jsonb_typeof(r.state->'synergyChampionIds') = 'array'
    AND (NOT r.state ? 'synergyStars' OR jsonb_typeof(r.state->'synergyStars') = 'object')
  THEN
    r.state - ARRAY['version','choices','inactiveChoices','selections','synergyChampionIds',
                    'synergyStars','ruleDigest','createDigest'] = '{}'::jsonb
    AND ${digest("ruleDigest")} AND ${digest("createDigest")}
    AND NOT EXISTS (
      SELECT FROM (
        SELECT * FROM jsonb_each(r.state->'choices')
        UNION ALL SELECT * FROM jsonb_each(r.state->'inactiveChoices')
      ) edge
      WHERE (${safeKey(Prisma.sql`edge.key`)} AND jsonb_typeof(edge.value) = 'string'
        AND ${safeKey(Prisma.sql`(edge.value #>> '{}')`)}) IS NOT TRUE
    )
    AND jsonb_array_length(r.state->'synergyChampionIds') <= 1000
    AND (
      SELECT count(*) = count(DISTINCT id) AND coalesce(bool_and(${integer(Prisma.sql`id`, 1, 2147483647)}), true)
      FROM jsonb_array_elements(r.state->'synergyChampionIds') AS members(id)
    )
    AND NOT EXISTS (
      SELECT FROM jsonb_each(r.state->'synergyStars') stars
      WHERE (${safeKey(Prisma.sql`stars.key`)} AND ${integer(Prisma.sql`stars.value`, 1, 7)}) IS NOT TRUE
    )
    AND NOT EXISTS (
      SELECT FROM jsonb_each(r.state->'selections') s
      WHERE (CASE WHEN jsonb_typeof(s.value) = 'object' THEN
        ${safeKey(Prisma.sql`s.key`)}
        AND s.value - ARRAY['counter','prefight','revivesUsed'] = '{}'::jsonb
        AND ${integer(Prisma.sql`s.value->'revivesUsed'`, 0, RUN_REVIVES_MAX)}
        AND ${pick(Prisma.sql`s.value->'counter'`)}
        AND ${pick(Prisma.sql`s.value->'prefight'`)}
        ELSE false END) IS NOT TRUE
    )
  ELSE false END
`;

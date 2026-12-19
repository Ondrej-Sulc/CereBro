import { Prisma } from "@prisma/client";
import { ruleDigest } from "../explorer-quest-runs/records";
import { projectPublicBaseRoute } from "../quest-plan-links";
import type { CounterStats, PlanGuide } from "./guide-types";
import type { LegacyDefinition } from "./legacy-bindings";
import { resolveRoute, RouteError } from "./route";
import type { PlanSource, RouteChoices } from "./route-types";

export type ClassicCounterGuide = {
  quest: LegacyDefinition;
  placements: Record<string, string>;
  key: string;
};

type Candidate = { scope: string; classic: string | null; choices: RouteChoices };
type Approved = Candidate & { fights: Record<string, string> | string[]; digest?: string; variant?: string };
type Total = {
  scope: string;
  fight: string;
  champion: number | null;
  users: number | null;
  featured: string[];
};

// Bound route validation work independently of the number of users. Never publish percentages
// from a truncated sample. The limit applies to distinct walks, not runs or profiles.
const maxRoutes = 256;
const minimumUsers = 3;

function approveRoute(
  source: PlanSource, guides: PlanGuide[], definitions: ClassicCounterGuide[], candidate: Candidate,
): Approved | null {
  const { scope, classic, choices } = candidate;
  if (classic !== null) {
    const binding = definitions.find(entry => entry.quest.id === classic);
    if (!binding || scope !== "base") return null;
    const { quest, placements, key } = binding;
    // Unspecified choices use the first path in authored order, not database result order.
    const routeSections = quest.routeSections.map(section => ({
      ...section, paths: [...section.paths].sort((a, b) => a.order - b.order),
    }));
    const route = projectPublicBaseRoute({ routeSections, encounters: quest.encounters },
      Object.entries(choices).map(([questRouteSectionId, questRoutePathId]) => ({ questRouteSectionId, questRoutePathId })));
    if (!route) return null;
    const fights = Object.fromEntries(Object.entries(placements).filter(([id]) => route.activeEncounterIds.has(id)));
    return { ...candidate, fights, variant: key };
  }

  const guide = guides.find(option => option.scopeKey === scope);
  if (!guide) return null;
  try {
    const route = resolveRoute(source, { choices, rules: guide.rules, strict: true });
    const fights = route.encounters.map(fight => fight.id);
    return { ...candidate, fights, digest: ruleDigest(source, guide, route) };
  } catch (error) {
    if (error instanceof RouteError) return null;
    throw error;
  }
}

// Eligibility is rechecked in the aggregate itself. A link revoked between reads must not
// contribute. Direct shares have no Classic import or opt-in to a particular advice variant.
function sharedRuns(source: PlanSource, guides: PlanGuide[]) {
  return Prisma.sql`
    SELECT r."playerId", r."scopeKey" AS scope, r.state->'choices' AS choices,
           r.state->>'ruleDigest' AS digest, r.state->'selections' AS picks
    FROM "ExplorerQuestRun" r
    WHERE r."sourceKey" = ${source.key} AND r."sourceVersion" = ${source.version}
      AND r."sourceRef" = ${JSON.stringify(source.ref)}::jsonb
      AND r."scopeKey" IN (${Prisma.join(guides.map(guide => guide.scopeKey))})
      AND r."importedFromId" IS NULL AND r."shareToken" ~ '^dr1[A-Za-z0-9_-]{40}$'
      AND r.state->'version' = '1'::jsonb AND jsonb_typeof(r.state->'choices') = 'object'
      AND jsonb_typeof(r.state->'inactiveChoices') = 'object' AND jsonb_typeof(r.state->'synergyChampionIds') = 'array'
      AND r.state->>'ruleDigest' ~ '^[0-9a-f]{64}$'
      AND jsonb_typeof(r.state->'selections') = 'object' AND r.state->'selections' <> '{}'::jsonb
  `;
}

function publicPlans(definitions: ClassicCounterGuide[]) {
  return Prisma.sql`
    SELECT p.id, p."playerId", p."isFeatured", p."questPlanId" AS classic,
           COALESCE(jsonb_object_agg(c."questRouteSectionId", c."questRoutePathId")
             FILTER (WHERE c.id IS NOT NULL), '{}'::jsonb) AS choices
    FROM "PlayerQuestPlan" p
    JOIN "QuestPlan" q ON q.id = p."questPlanId" AND q.status = 'VISIBLE'
    LEFT JOIN "PlayerQuestRouteChoice" c ON c."playerQuestPlanId" = p.id
    WHERE p."questPlanId" IN (${Prisma.join(definitions.map(entry => entry.quest.id))})
      AND p."scopeKey" = 'base' AND p."questObjectiveId" IS NULL
      AND NOT EXISTS (SELECT FROM "ExplorerQuestRun" r WHERE r."importedFromId" = p.id)
      AND EXISTS (SELECT FROM "PlayerQuestEncounter" e
                  WHERE e."playerQuestPlanId" = p.id AND e."selectedChampionId" IS NOT NULL)
    GROUP BY p.id
  `;
}

type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

async function counterTotals(
  db: Db, source: PlanSource, guides: PlanGuide[], definitions: ClassicCounterGuide[],
): Promise<Total[]> {
  const runs = sharedRuns(source, guides);
  const plans = definitions.length ? publicPlans(definitions) : null;
  // Only distinct junction decisions leave PostgreSQL. No player identities, share addresses,
  // run blobs or individual counters are needed to verify which placements are active.
  const routes = await db.$queryRaw<Candidate[]>(Prisma.sql`
    SELECT DISTINCT scope, NULL::text AS classic, choices FROM (${runs}) r
    ${plans ? Prisma.sql`UNION SELECT 'base', classic, choices FROM (${plans}) p` : Prisma.empty}
    LIMIT ${maxRoutes + 1}
  `);
  if (!routes.length || routes.length > maxRoutes) return [];
  const approved = routes.map(row => approveRoute(source, guides, definitions, row))
    .filter((row): row is Approved => row !== null);
  if (!approved.length) return [];

  const picks: Prisma.Sql[] = [];
  if (approved.some(row => row.classic === null)) picks.push(Prisma.sql`
    SELECT r.scope, s.key AS fight, s.value->'counter'->>'championId' AS champion,
           r."playerId", NULL::text AS variant
    FROM (${runs}) r
    JOIN approved a ON a.classic IS NULL AND a.scope = r.scope AND a.choices = r.choices AND a.digest = r.digest
    CROSS JOIN LATERAL jsonb_each(r.picks) s
    WHERE a.fights ? s.key AND jsonb_typeof(s.value->'prefight') IN ('object', 'null')
      AND jsonb_typeof(s.value->'revivesUsed') = 'number' AND s.value->>'revivesUsed' ~ '^[0-9]{1,2}$'
      AND jsonb_typeof(s.value->'counter'->'championId') = 'number'
      AND jsonb_typeof(s.value->'counter'->'stars') = 'number' AND s.value->'counter'->>'stars' ~ '^[1-7]$'
  `);
  if (plans && approved.some(row => row.classic !== null)) picks.push(Prisma.sql`
    SELECT a.scope, a.fights->>e."questEncounterId" AS fight, e."selectedChampionId"::text AS champion,
           p."playerId", CASE WHEN p."isFeatured" THEN a.variant END AS variant
    FROM (${plans}) p
    JOIN approved a ON a.classic = p.classic AND a.choices = p.choices
    JOIN "PlayerQuestEncounter" e ON e."playerQuestPlanId" = p.id AND e."questPlanId" = p.classic
    WHERE a.fights ? e."questEncounterId" AND e."selectedChampionId" IS NOT NULL
  `);

  // The account identity spans profiles and both planners. One user can have tried more
  // than one counter. Count them once per placement, and once per placement/champion pair.
  return db.$queryRaw<Total[]>(Prisma.sql`
    WITH approved AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(approved)}::jsonb)
        AS a(scope text, classic text, choices jsonb, fights jsonb, digest text, variant text)
    ), picks AS (${Prisma.join(picks, ' UNION ALL ')}), totals AS (
      SELECT s.scope, s.fight, c.id AS champion, COUNT(DISTINCT p."discordId")::int AS users,
             array_remove(array_agg(DISTINCT s.variant), NULL) AS featured
      FROM picks s
      JOIN "Champion" c ON c.id::text = s.champion AND c."isPlayable"
      JOIN "Player" p ON p.id = s."playerId" AND p."discordId" <> ''
      GROUP BY GROUPING SETS ((s.scope, s.fight, c.id), (s.scope, s.fight))
    )
    SELECT scope, fight, champion, CASE WHEN users >= ${minimumUsers} THEN users END AS users, featured
    FROM totals WHERE users >= ${minimumUsers} OR (champion IS NOT NULL AND cardinality(featured) > 0)
    ORDER BY users DESC NULLS LAST, champion
  `);
}

function statsFor(rows: Total[], variant?: string) {
  const fights = new Map<string, CounterStats>();
  for (const { fight, champion, users, featured } of rows) {
    const entry: CounterStats = fights.get(fight) ?? { playerCount: null, picks: [], featuredIds: [] };
    if (champion === null) entry.playerCount = users;
    else {
      if (users !== null) entry.picks.push({ championId: champion, playerCount: users });
      if (variant && featured.includes(variant)) entry.featuredIds.push(champion);
    }
    fights.set(fight, entry);
  }
  for (const [id, stats] of fights) {
    if (!stats.picks.length) stats.playerCount = null;
    if (!stats.picks.length && !stats.featuredIds.length) fights.delete(id);
  }
  return fights.size ? { counterStats: Object.fromEntries(fights) } : {};
}

export async function withCounterStats(
  db: Db, source: PlanSource, guides: PlanGuide[], definitions: ClassicCounterGuide[],
): Promise<PlanGuide[]> {
  if (!guides.length) return guides;
  const totals = await counterTotals(db, source, guides, definitions);
  if (!totals.length) return guides;
  return guides.map(guide => {
    const rows = totals.filter(row => row.scope === guide.scopeKey);
    if (!rows.length) return guide;
    if (!guide.advice?.length) return { ...guide, ...statsFor(rows) };
    return { ...guide, advice: guide.advice.map(variant => ({ ...variant, ...statsFor(rows, variant.key) })) };
  });
}

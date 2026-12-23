import type { z } from "zod";
import { getUserPlayerWithAlliance } from "../auth-helpers";
import { getChampionImageUrl } from "../championHelper";
import { planSourceKey } from "../explorer-planning/graph";
import { findPlanGuide } from "../explorer-planning/guide-rules";
import { loadPlanGuides } from "../explorer-planning/guides";
import { loadPlanSource } from "../explorer-planning/source";
import { prisma } from "../prisma";
import { verifyPinnedRoute } from "./records";
import { previewSchema, runIdSchema } from "./state";
import type { RunPortrait, RunPreview, RunSummary } from "./types";

export function runPortraitUrl(images: unknown): string | null {
  const url = getChampionImageUrl(images, "64");
  return /^(?:https:\/\/|\/(?![\\/]))/.test(url) ? url : null;
}

type PreviewState = z.infer<typeof previewSchema>;
type Projection = Pick<RunSummary, "id" | "revision"> & PreviewState;

function previewTeam({ assignments, synergies }: PreviewState, encounters: { id: string }[]) {
  const counters: number[] = [], prefights: number[] = [];
  for (const { id } of encounters) {
    const [counter, prefight] = assignments[id] ?? [];
    if (counter) counters.push(counter);
    if (prefight) prefights.push(prefight);
  }
  const active = new Set([...counters, ...prefights, ...synergies]);
  const other = new Set<number>();
  for (const pair of Object.values(assignments)) {
    for (const id of pair) if (id && !active.has(id)) other.add(id);
  }
  return {
    active: [...active], other: [...other].sort((a, b) => a - b),
    progress: { picked: counters.length, total: encounters.length },
  };
}

/** Owner-only decoration of already visible summaries. Never interpret a stale
 * route's inactive picks as the current team. */
export async function getMyRunPreviews(runs: readonly RunSummary[]): Promise<Map<string, RunPreview>> {
  if (!runs.length) return new Map();
  try {
    const player = await getUserPlayerWithAlliance();
    if (!player) return new Map();
    const requested = new Map<string, RunSummary>();
    for (const run of runs) {
      if (runIdSchema.safeParse(run.id).success && Number.isInteger(run.revision) &&
          run.revision > 0 && run.revision <= 2147483647) requested.set(run.id, run);
    }
    if (!requested.size) return new Map();

    // Project only route choices, their digest and champion IDs. In each
    // [counter, pre-fight] pair null means unassigned, false fails validation.
    // Imports need a full original-plan check, reserved for the details page.
    const wanted = [...requested.values()].map(({ id, revision, ref, scopeKey, sourceVersion }) =>
      ({ id, revision, ref, scopeKey, sourceVersion, sourceKey: planSourceKey(ref) }));
    const rows = await prisma.$queryRaw<Projection[]>`
      SELECT r.id, r.revision, r.state->'choices' AS choices, r.state->>'ruleDigest' AS "ruleDigest",
        r.state->'synergyChampionIds' AS synergies,
        COALESCE((SELECT jsonb_object_agg(key, jsonb_build_array(
          CASE WHEN value->'counter' = 'null'::jsonb THEN NULL
            WHEN jsonb_typeof(value#>'{counter,championId}') = 'number' THEN value#>'{counter,championId}'
            ELSE 'false'::jsonb END,
          CASE WHEN value->'prefight' = 'null'::jsonb THEN NULL
            WHEN jsonb_typeof(value#>'{prefight,championId}') = 'number' THEN value#>'{prefight,championId}'
            ELSE 'false'::jsonb END
        )) FROM jsonb_each(r.state->'selections')), '{}'::jsonb) AS assignments
      FROM jsonb_to_recordset(${JSON.stringify(wanted)}::jsonb) AS w(
        id text, revision integer, ref jsonb, "scopeKey" text, "sourceVersion" text, "sourceKey" text)
      JOIN "ExplorerQuestRun" r ON r.id = w.id AND r.revision = w.revision
        AND r."sourceRef" = w.ref AND r."sourceKey" = w."sourceKey"
        AND r."scopeKey" = w."scopeKey" AND r."sourceVersion" = w."sourceVersion"
      WHERE r."playerId" = ${player.id} AND r."importedFromId" IS NULL
        AND r.state->'version' = '1'::jsonb
        AND jsonb_typeof(r.state->'selections') = 'object'
    `;

    const teams = new Map<string, ReturnType<typeof previewTeam>>();
    const valid = rows.flatMap(row => {
      const run = requested.get(row.id);
      if (!run || run.revision !== row.revision) return [];
      const state = previewSchema.safeParse(row);
      return state.success ? [{ run, state: state.data }] : [];
    });
    // Keep only one map in memory, even with many runs on many maps.
    for (const [key, group] of Map.groupBy(valid, ({ run }) => planSourceKey(run.ref))) {
      const { ref } = group[0].run;
      const source = await loadPlanSource(ref, { portraits: false }).catch(() => null);
      if (!source || source.key !== key) continue;
      const guides = await loadPlanGuides(source, { db: prisma }).catch(() => []);
      const known = new Set(source.encounters.map(e => e.id));
      for (const { run, state } of group) {
        const guide = findPlanGuide(guides, run.scopeKey);
        if (!guide || source.version !== run.sourceVersion) continue;
        if (Object.keys(state.assignments).some(id => !known.has(id))) continue;
        try {
          const route = verifyPinnedRoute(source, guide, state, { state: { ruleDigest: state.ruleDigest } });
          teams.set(run.id, previewTeam(state, route.encounters));
        } catch {
          // A changed rule or invalid branch affects only this saved revision.
        }
      }
    }

    const ids = new Set([...teams.values()].flatMap(team => [...team.active, ...team.other]));
    const champions = ids.size ? await prisma.champion.findMany({
      where: { id: { in: [...ids] }, isPlayable: true },
      select: { id: true, name: true, images: true },
    }).catch(() => []) : [];
    const portraits = new Map<number, RunPortrait>();
    for (const { id, name, images } of champions) {
      portraits.set(id, { id, name, imageUrl: runPortraitUrl(images) });
    }
    const picks = (team: number[]) => team.flatMap(id => portraits.get(id) ?? []);
    return new Map([...teams].map(([id, team]) => [
      id, { picks: picks(team.active), otherPicks: picks(team.other), progress: team.progress },
    ]));
  } catch {
    // Saved run links and private recovery remain usable if this optional read fails.
    return new Map();
  }
}

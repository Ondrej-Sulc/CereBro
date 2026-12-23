import { getUserPlayerWithAlliance } from "../auth-helpers";
import { getChampionImageUrl } from "../championHelper";
import { prisma } from "../prisma";
import { runIdSchema } from "./state";
import type { RunPortrait, RunSummary } from "./types";

export function runPortraitUrl(images: unknown): string | null {
  const url = getChampionImageUrl(images, "64");
  return /^(?:https:\/\/|\/(?![\\/]))/.test(url) ? url : null;
}

type Projection = Pick<RunSummary, "id" | "revision"> & {
  counters: unknown;
  prefights: unknown;
  synergies: unknown;
};

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

function ids(value: unknown): number[] {
  return Array.isArray(value) ? value.filter(isId) : [];
}

/** Owner-only decoration for already visible summaries. A stale run or a missing
 * portrait must never block the list or expose a different revision's team. */
export async function getMyRunPortraits(runs: readonly RunSummary[]): Promise<Map<string, RunPortrait[]>> {
  if (!runs.length) return new Map();
  try {
    const player = await getUserPlayerWithAlliance();
    if (!player) return new Map();
    const revisions = new Map<string, number>();
    for (const { id, revision } of runs) {
      if (runIdSchema.safeParse(id).success && isId(revision)) revisions.set(id, revision);
    }
    if (!revisions.size) return new Map();

    // One bound parameter for all (id, revision) pairs. Project only numbers
    // across every saved branch, without transferring picks or route state.
    const requested = [...revisions].map(([id, revision]) => ({ id, revision }));
    const rows = await prisma.$queryRaw<Projection[]>`
      SELECT r.id, r.revision,
        jsonb_path_query_array(r.state,
          'strict $.selections.* ? (exists(@.counter.championId)).counter.championId ? (@.type() == "number")') AS counters,
        jsonb_path_query_array(r.state,
          'strict $.selections.* ? (exists(@.prefight.championId)).prefight.championId ? (@.type() == "number")') AS prefights,
        jsonb_path_query_array(r.state, 'strict $.synergyChampionIds[*] ? (@.type() == "number")') AS synergies
      FROM jsonb_to_recordset(${JSON.stringify(requested)}::jsonb) AS wanted(id text, revision integer)
      JOIN "ExplorerQuestRun" r ON r.id = wanted.id AND r.revision = wanted.revision
      WHERE r."playerId" = ${player.id}
        AND r.state->'version' = '1'::jsonb
        AND jsonb_typeof(r.state->'selections') = 'object'
        AND jsonb_typeof(r.state->'synergyChampionIds') = 'array'
    `;

    const teams = new Map<string, number[]>();
    const allIds = new Set<number>();
    for (const row of rows) {
      if (revisions.get(row.id) !== row.revision) continue;
      // Encounter keys have no route order without a map. Break ties by
      // champion ID and keep the player's explicit synergy ordering.
      const team = new Set([
        ...ids(row.counters).sort((a, b) => a - b),
        ...ids(row.prefights).sort((a, b) => a - b),
        ...ids(row.synergies),
      ]);
      for (const id of team) allIds.add(id);
      if (team.size) teams.set(row.id, [...team]);
    }
    if (!allIds.size) return new Map();

    const champions = await prisma.champion.findMany({
      where: { id: { in: [...allIds] }, isPlayable: true },
      select: { id: true, name: true, images: true },
    });
    const portraits = new Map<number, RunPortrait>();
    for (const { id, name, images } of champions) {
      portraits.set(id, { id, name, imageUrl: runPortraitUrl(images) });
    }
    return new Map([...teams].map(([id, team]) => [
      id, team.flatMap(championId => portraits.get(championId) ?? []),
    ]));
  } catch {
    // Saved run links and private recovery remain usable if this optional read fails.
    return new Map();
  }
}

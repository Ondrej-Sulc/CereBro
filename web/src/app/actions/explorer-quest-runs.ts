"use server";

import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { parseInput, revokeSchema, RunError } from "@/lib/explorer-quest-runs/state";
import { saveRun, setRunShared } from "@/lib/explorer-quest-runs/store";
import type {
  ExplorerRun, RevokeRunInput, RevokeRunResult, RunResult, SaveRunInput, SetRunSharedInput,
} from "@/lib/explorer-quest-runs/types";
import { prisma } from "@/lib/prisma";
import { withActionContext } from "@/lib/with-request-context";

async function asActiveProfile(write: (playerId: string) => Promise<ExplorerRun>): Promise<RunResult> {
  const player = await getUserPlayerWithAlliance();
  if (!player) return { ok: false, code: "auth", error: "Sign in and select a profile to save a plan." };
  try {
    // The dynamic planner library reads the database on navigation. Invalidating
    // paths here also refreshes this map and discards other unsaved local drafts.
    return { ok: true, run: await write(player.id) };
  } catch (error) {
    if (error instanceof RunError) return { ok: false, code: error.code, error: error.message };
    throw error;
  }
}

export const saveExplorerRun = withActionContext("saveExplorerRun",
  async (input: SaveRunInput) => asActiveProfile(playerId => saveRun(prisma, playerId, input)),
);

export const setExplorerRunShared = withActionContext("setExplorerRunShared",
  async (input: SetRunSharedInput) => asActiveProfile(playerId => setRunShared(prisma, playerId, input)),
);

/** Recovery pages can only revoke. Do not send plan data or a token back from this action. */
export const revokeExplorerRunShare = withActionContext("revokeExplorerRunShare",
  async (input: RevokeRunInput): Promise<RevokeRunResult> => {
    const result = await asActiveProfile(playerId => setRunShared(prisma, playerId, {
      ...parseInput(revokeSchema, input), shared: false,
    }));
    return result.ok ? { ok: true, revision: result.run.revision } : result;
  },
);

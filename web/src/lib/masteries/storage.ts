import type { PlayerMasteryPreset } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { MasteryPreset } from "./types";

// Keep old versions readable if the active catalog later changes its nodes or caps.
const storedRanks = z.record(z.string(), z.int().nonnegative());

export function toMasteryPreset(row: PlayerMasteryPreset): MasteryPreset {
  return {
    id: row.id,
    name: row.name,
    ranks: storedRanks.parse(row.ranks),
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
    catalogVersion: row.catalogVersion,
  };
}

export async function listMasteryPresets(playerId: string): Promise<MasteryPreset[]> {
  const rows = await prisma.playerMasteryPreset.findMany({
    where: { playerId },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  });
  return rows.map(toMasteryPreset);
}

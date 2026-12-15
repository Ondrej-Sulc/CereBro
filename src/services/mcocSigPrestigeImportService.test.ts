import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { capturedPrestigeRatingSum, importMcocSigPrestige } from "./mcocSigPrestigeImportService";

describe("signature prestige imports", () => {
  it("reports conflicting captures for the same database key before writing", async () => {
    const transaction = vi.fn();
    const prisma = {
      champion: { findMany: async () => [{ id: 1, name: "Thor (Ragnarok)", shortName: "Thor Rag", gameId: "thor_ragnarok" }] },
      championStats: { findMany: async () => [] },
      $transaction: transaction,
    } as unknown as PrismaClient;
    const ranks = [13530, 13540].map(prestige => ({ rank: 2, sigLevel: 1, prestige }));
    const data = { champions: [{ gameId: "thor_ragnarok", tiers: [{
      tierId: "thor_ragnarok_t7", rarity: 7, sigLevels: [{ sigLevel: 1, ranks }],
    }] }] };
    expect(await importMcocSigPrestige(prisma, data)).toMatchObject({
      canWrite: false, conflicts: ["thor_ragnarok 7* R2 sig 1: 13530 vs 13540"],
    });
    await expect(importMcocSigPrestige(prisma, data, { write: true })).rejects.toThrow("conflicting prestige");
    expect(transaction).not.toHaveBeenCalled();
    ranks[1].rank = 1;
    expect((await importMcocSigPrestige(prisma, data)).canWrite).toBe(true);
  });
});

it("retains rating precision only for consistent captures", () => {
  const rank = { rank: 4, sigLevel: 200, prestige: 32330, healthRating: 13246, attackRating: 19089 };
  expect(capturedPrestigeRatingSum(rank)).toBe(32335);
  expect(capturedPrestigeRatingSum({ ...rank, healthRating: null })).toBeNull();
  expect(capturedPrestigeRatingSum({ ...rank, attackRating: 19090 })).toBeNull();
  expect(capturedPrestigeRatingSum({ ...rank, attackRating: 19088.5 })).toBeNull();
});

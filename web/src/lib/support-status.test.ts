import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALLIANCE_UNLOCK_THRESHOLD_MINOR } from "@cerebro/core/services/rosterScreenshotQuotaService";

const prismaFake = vi.hoisted(() => ({
  supportDonation: {
    findMany: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaFake }));

import { getAllianceScreenshotUnlockStatus } from "./support-status";

describe("support status", () => {
  const asOf = new Date("2026-12-13T10:00:00Z");
  function contribution(amountMinor: number, daysAgo: number, plan?: string, status?: string) {
    return {
      amountMinor, createdAt: new Date(asOf.getTime() - daysAgo * 86_400_000),
      stripeSubscriptionId: plan ?? null, stripeSubscriptionStatus: status ?? null,
    };
  }
  it("reports the threshold crossing, skipping older surplus and deduplicating paid plans", async () => {
    prismaFake.supportDonation.findMany.mockResolvedValueOnce([
      contribution(1000, 9), contribution(500, 25), contribution(1500, 6, "plan", "active"),
      contribution(1000, 35, "plan", "active"),
    ]);
    expect(await getAllianceScreenshotUnlockStatus("a", { now: asOf })).toMatchObject({
      currentMonthMinor: 3000, unlocked: true, oneTimeMinor: null, monthlyMinor: null,
      projectedLockAt: "2027-01-03T10:00:00.000Z",
    });
  });
  it("does not invent an expiry for active plans but expires a cancelled plan after the paid window", async () => {
    prismaFake.supportDonation.findMany.mockResolvedValueOnce([contribution(2500, 60, "sub", "active")])
      .mockResolvedValueOnce([contribution(2500, 26, "sub", "canceled")]);
    expect(await getAllianceScreenshotUnlockStatus("a", { now: asOf })).toMatchObject({ unlocked: true, projectedLockAt: null });
    expect(await getAllianceScreenshotUnlockStatus("a", { now: asOf })).toMatchObject({
      unlocked: true, projectedLockAt: "2026-12-17T10:00:00.000Z",
    });
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("counts alliance screenshot support from the last 30 days across a month boundary", async () => {
    const now = new Date(2026, 5, 2, 12);
    const windowStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    prismaFake.supportDonation.findMany.mockResolvedValueOnce([
      {
        amountMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
        stripeSubscriptionId: null,
        createdAt: new Date(2026, 4, 31, 12),
      },
    ]);

    await expect(getAllianceScreenshotUnlockStatus("alliance-1", { now })).resolves.toMatchObject({
      currentMonthMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
      thresholdMinor: ALLIANCE_UNLOCK_THRESHOLD_MINOR,
      windowDays: 30,
      unlocked: true,
    });

    expect(prismaFake.supportDonation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          player: { allianceId: "alliance-1" },
          OR: expect.arrayContaining([
            { createdAt: { gte: windowStart, lt: now } },
          ]),
        }),
      }),
    );
  });
});

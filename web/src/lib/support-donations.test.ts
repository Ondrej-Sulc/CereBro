import { describe, expect, it, vi } from "vitest";

const prismaFake = vi.hoisted(() => ({
  $transaction: vi.fn(),
  supportDonation: {
    findMany: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/lib/logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth-helpers", () => ({ requireBotAdmin: vi.fn() }));

import { listTopSupporters, upsertSupportDonation } from "./support-donations";

describe("support donations", () => {
  it.each([
    ["pending", 1, true],
    ["pending", 0, false],
    ["succeeded", 0, false],
  ] as const)("deduplicates confirmed payments with prior status %s and %i new role jobs", async (status, count, first) => {
    const data = {
      amountMinor: 500, currency: "eur", status: "succeeded", stripeCheckoutSessionId: "cs_test",
      stripePaymentIntentId: null, stripeCustomerId: null, stripeSubscriptionId: null,
      supporterName: null, supporterEmail: null, playerId: "player", botUserId: "bot-user", discordId: "discord",
    };
    const tx = {
      supportDonation: {
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({ ...data, id: "donation" }),
        updateMany: vi.fn().mockResolvedValue({ count: status === "pending" ? 1 : 0 }),
      },
      botJob: { createMany: vi.fn().mockResolvedValue({ count }) },
    };
    prismaFake.$transaction.mockImplementationOnce(run => run(tx));
    expect((await upsertSupportDonation(data)).firstSupporterPaymentEvent).toBe(first);
    if (status === "pending") {
      expect(tx.botJob.createMany).toHaveBeenCalledExactlyOnceWith({
        data: [{ type: "ASSIGN_SUPPORTER_ROLE", referenceId: "donation", payload: { donationId: "donation", discordId: "discord" } }],
        skipDuplicates: true,
      });
    } else {
      expect(tx.botJob.createMany).not.toHaveBeenCalled();
    }
  });

  it("merges top supporter totals across player, discord, Stripe customer, subscription, email, and name aliases", async () => {
    prismaFake.supportDonation.findMany.mockResolvedValueOnce([
      {
        amountMinor: 500,
        supporterName: "Alex Example",
        supporterEmail: "alex@example.com",
        playerId: null,
        botUserId: null,
        discordId: null,
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
        createdAt: new Date(2026, 2, 10, 12),
        player: null,
      },
      {
        amountMinor: 1000,
        supporterName: "Alex Example",
        supporterEmail: "alex@example.com",
        playerId: "player_1",
        botUserId: "bot_1",
        discordId: "discord_1",
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
        createdAt: new Date(2026, 3, 10, 12),
        player: { ingameName: "AlexMC" },
      },
      {
        amountMinor: 2500,
        supporterName: "Blair",
        supporterEmail: "blair@example.com",
        playerId: "player_2",
        botUserId: null,
        discordId: "discord_2",
        stripeCustomerId: "cus_2",
        stripeSubscriptionId: null,
        createdAt: new Date(2026, 4, 10, 12),
        player: { ingameName: "BlairMC" },
      },
    ]);

    await expect(listTopSupporters(3)).resolves.toEqual([
      { rank: 1, name: "BlairMC", totalMinor: 2500 },
      { rank: 2, name: "AlexMC", totalMinor: 1500 },
    ]);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, WarMapType, WarResult, WarStatus } from "@prisma/client";
import { allianceFundingCohort } from "@/lib/alliance-funding-metrics";

const txFake = vi.hoisted(() => ({
  war: {
    create: vi.fn(),
  },
  warFight: {
    createMany: vi.fn(),
  },
  warNode: {
    findMany: vi.fn(),
  },
}));

const prismaFake = vi.hoisted(() => ({
  $transaction: vi.fn(),
  warFight: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  warNode: { findUnique: vi.fn() },
  war: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  warBan: {
    deleteMany: vi.fn(),
  },
  warExtraChampion: {
    deleteMany: vi.fn(),
  },
}));

const authHelpersFake = vi.hoisted(() => ({
  getUserPlayerWithAlliance: vi.fn(),
}));

const permissionsFake = vi.hoisted(() => ({
  canPlanAllianceWar: vi.fn(),
}));

const cacheFake = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
}));
const capture = vi.hoisted(() => vi.fn());
vi.mock("@/lib/observability/server", () => ({ captureServerEvent: capture }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: prismaFake,
  WarStatus: { PLANNING: "PLANNING", FINISHED: "FINISHED" },
}));
vi.mock("@/lib/auth-helpers", () => authHelpersFake);
vi.mock("@/lib/alliance-permissions", () => permissionsFake);
vi.mock("@/lib/logger", () => ({ default: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/with-request-context", () => ({
  withActionContext: (_name: string, fn: unknown) => fn,
}));
vi.mock("@/lib/discord-config-validation", () => ({
  createMissingDiscordChannelMessage: vi.fn(),
  findMissingBattlegroupChannels: vi.fn(),
}));
vi.mock("@/lib/championHelper", () => ({ getChampionImageUrl: vi.fn() }));
vi.mock("@cerebro/core/config", () => ({ config: { BOT_TOKEN: "test-token" } }));
vi.mock("@cerebro/core/services/mapImageService", () => ({ MapImageService: vi.fn() }));
vi.mock("next/cache", () => cacheFake);

import { createWar, removeExtraChampion, removeWarBan, updateWarFight, updateWarStatus } from "./actions";

describe("war fight saves", () => {
  const war = { id: "w", allianceId: "a", alliance: { id: "a" }, warNumber: 1 };
  const fight = { id: "f", war, node: { nodeNumber: 1 }, attemptCount: 1 };
  const masteryRequirements = [
    { id: "willpower", mode: "required", rank: 2 },
    { id: "recoil", mode: "disabled", rank: 0 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    prismaFake.$transaction.mockImplementation(async callback => callback(prismaFake));
    prismaFake.warFight.create.mockResolvedValue({ ...fight, id: "created", warId: war.id, battlegroup: 1 });
    prismaFake.warFight.update.mockResolvedValue({ ...fight, warId: war.id, battlegroup: 1 });
    authHelpersFake.getUserPlayerWithAlliance.mockResolvedValue({ allianceId: "a" });
    permissionsFake.canPlanAllianceWar.mockReturnValue(true);
    prismaFake.warFight.findUnique.mockResolvedValue(fight);
    prismaFake.warFight.findFirst.mockResolvedValue(null);
    prismaFake.warNode.findUnique.mockResolvedValue(fight.node);
    prismaFake.war.findUnique.mockResolvedValue(war);
  });

  it("distinguishes replacing rules, editing only notes and explicitly clearing", async () => {
    await updateWarFight({ id: "f", masteryRequirements });
    await updateWarFight({ id: "f", notes: "Wait" });
    await updateWarFight({ id: "f", masteryRequirements: [] });
    expect(prismaFake.warFight.update.mock.calls.map(([args]) => args.data.masteryRequirements))
      .toEqual([masteryRequirements, undefined, []]);
  });

  it.each([null, 1])("saves rules on a newly assigned node in war %s", async warNumber => {
    prismaFake.war.findUnique.mockResolvedValue({ ...war, warNumber });
    const result = await updateWarFight({ warId: war.id, nodeId: 7, battlegroup: 1, masteryRequirements });
    expect(result).toMatchObject({ success: true, fightId: "created" });
    expect(prismaFake.warFight.create.mock.calls[0][0].data.masteryRequirements).toEqual(masteryRequirements);
  });

  it("uses the saved fight's actual team for atomic attacker and prefight conversions", async () => {
    const attacker = { playerId: "p", championId: 7 };
    const prefight = { playerId: "q", championId: 8 };
    const tx = {
      warFight: { update: vi.fn().mockResolvedValue({ id: "f", warId: war.id, battlegroup: 2, playerId: "p", attackerId: 7 }) },
      warExtraChampion: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
    };
    prismaFake.$transaction.mockImplementationOnce(async callback => callback(tx));
    const result = await updateWarFight({
      id: "f", warId: "ignored", battlegroup: 3, attackerId: 7, prefightUpdates: [prefight, { championId: 9, playerId: null }],
    });
    expect(tx.warFight.update).toHaveBeenCalledOnce();
    expect(tx.warExtraChampion.deleteMany).toHaveBeenCalledWith({
      where: { warId: war.id, battlegroup: 2, OR: [attacker, prefight] },
    });
    expect(result).toMatchObject({ success: true, fightId: "f", convertedExtras: [attacker, prefight] });
  });

  it("does not convert extras if the fight write fails", async () => {
    prismaFake.warFight.update.mockRejectedValueOnce(new Error("conflict"));
    await expect(updateWarFight({ id: "f", prefightUpdates: [{ championId: 7, playerId: "p" }] })).rejects.toThrow("conflict");
    expect(prismaFake.warExtraChampion.deleteMany).not.toHaveBeenCalled();
  });

  it("converts the attacker when a player completes the pair, leaving it alone for unrelated saves", async () => {
    prismaFake.warFight.update.mockResolvedValue({ id: "f", warId: war.id, battlegroup: 1, playerId: "p", attackerId: 7 });
    await updateWarFight({ id: "f", playerId: "p" });
    await updateWarFight({ id: "f", notes: "Later" });
    await updateWarFight({ id: "f", prefightUpdates: [] });
    expect(prismaFake.warExtraChampion.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { warId: war.id, battlegroup: 1, OR: [{ playerId: "p", championId: 7 }] },
    });
  });

  it("returns the existing numbered-war fight ID when an empty node was filled by another planner", async () => {
    prismaFake.warFight.findFirst.mockResolvedValueOnce({ id: "f" });
    const result = await updateWarFight({ warId: war.id, battlegroup: 1, nodeId: 7, defenderId: 3 });
    expect(result).toMatchObject({ success: true, fightId: "f" });
    expect(prismaFake.warFight.create).not.toHaveBeenCalled();
    expect(prismaFake.warFight.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "f", attemptOfId: null, attemptCount: 1 },
    }));
  });

  it("allows separate explicit offseason creates and returns each ID", async () => {
    prismaFake.war.findUnique.mockResolvedValue({ ...war, warNumber: null });
    for (const id of ["one", "two"]) {
      prismaFake.warFight.create.mockResolvedValueOnce({ id, warId: war.id, battlegroup: 1 });
      expect(await updateWarFight({ warId: war.id, battlegroup: 1, nodeId: 7, defenderId: 3 }))
        .toMatchObject({ success: true, fightId: id });
    }
    expect(prismaFake.warFight.findFirst).not.toHaveBeenCalled();
    expect(prismaFake.warFight.create).toHaveBeenCalledTimes(2);
  });

  const keyed = { warId: "w", nodeId: 7, battlegroup: 1, createKey: "e917301d-a1fa-4c99-b6d6-973bc0c6c041" };

  it("derives distinct server IDs for independent keys, wars, BGs and nodes", async () => {
    prismaFake.war.findUnique.mockImplementation(async ({ where }) => ({ ...war, id: where.id, warNumber: null }));
    prismaFake.warFight.findUnique.mockResolvedValue(null);
    prismaFake.warFight.create.mockImplementation(async ({ data }) => data);
    const ids = new Set<string>();
    for (const change of [{}, { createKey: crypto.randomUUID() }, { warId: "other" }, { battlegroup: 2 }, { nodeId: 8 }]) {
      const input = { ...keyed, ...change };
      const result = await updateWarFight(input);
      if (!result.success) throw new Error(result.error);
      expect(result.fightId).toBeTruthy();
      expect(result.fightId).not.toBe(input.createKey);
      ids.add(result.fightId);
    }
    expect(ids.size).toBe(5);
  });

  it("resolves concurrent key collisions without replaying edits or removing extras again", async () => {
    prismaFake.war.findUnique.mockResolvedValue({ ...war, warNumber: null });
    const rows = new Map<string, typeof keyed & { id: string; defenderId: number }>();
    prismaFake.warFight.findUnique.mockImplementation(async ({ where }) => {
      const current = rows.get(where.id);
      return current ? { ...current, prefightChampions: [{ id: "prefight", championId: 7, playerId: "p" }] } : null;
    });
    prismaFake.warFight.create.mockImplementation(async ({ data }) => {
      if (rows.has(data.id)) throw new Prisma.PrismaClientKnownRequestError("Duplicate", {
        code: "P2002", clientVersion: "test", meta: { target: ["id"] },
      });
      rows.set(data.id, data);
      return data;
    });
    const edit = { ...keyed, defenderId: 12, prefightUpdates: [{ championId: 7, playerId: "p" }] };
    const [first, concurrent] = await Promise.all([updateWarFight(edit), updateWarFight(edit)]);
    if (!first.success) throw new Error(first.error);
    const replay = { success: true, fightId: first.fightId, convertedExtras: [], replayed: true };
    expect(concurrent).toMatchObject({ ...replay, committed: { defenderId: 12 } });
    const row = rows.get(first.fightId)!;
    row.defenderId = 14;
    expect(await updateWarFight({ ...edit, createKey: keyed.createKey.toUpperCase() })).toMatchObject({
      ...replay, committed: { defenderId: 14, prefightChampions: [{ championId: 7, playerId: "p" }] },
    });
    expect(row.defenderId).toBe(14);
    expect(prismaFake.warFight.update).not.toHaveBeenCalled();
    expect(prismaFake.warExtraChampion.deleteMany).toHaveBeenCalledOnce();
    expect(prismaFake.warFight.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: first.fightId, warId: "w", battlegroup: 1, nodeId: 7, attemptOfId: null },
    }));
  });

  it("rejects malformed or mixed create keys and checks permissions before looking up a replay", async () => {
    prismaFake.war.findUnique.mockResolvedValue({ ...war, warNumber: null });
    for (const change of [{ createKey: "foreign-id" }, { createKey: "" }, { id: "foreign-id" }, { battlegroup: 4 }]) {
      expect((await updateWarFight({ ...keyed, ...change })).success).toBe(false);
    }
    authHelpersFake.getUserPlayerWithAlliance.mockResolvedValueOnce({ allianceId: "other" });
    expect((await updateWarFight(keyed)).success).toBe(false);
    permissionsFake.canPlanAllianceWar.mockReturnValueOnce(false);
    expect((await updateWarFight(keyed)).success).toBe(false);
    expect(prismaFake.warFight.findUnique).not.toHaveBeenCalled();
    expect(prismaFake.warFight.create).not.toHaveBeenCalled();
    expect(prismaFake.warFight.update).not.toHaveBeenCalled();
  });

  it("propagates a unique conflict without a committed row matching the authorized slot", async () => {
    prismaFake.war.findUnique.mockResolvedValue({ ...war, warNumber: null });
    prismaFake.warFight.findUnique.mockResolvedValue(null);
    const conflict = p2002Error();
    prismaFake.warFight.create.mockRejectedValueOnce(conflict);
    await expect(updateWarFight(keyed)).rejects.toBe(conflict);
    expect(prismaFake.warFight.update).not.toHaveBeenCalled();
  });

  it("rejects malformed or out-of-range rules before writing any changes", async () => {
    for (const invalid of [null, 1, [{ id: "recoil", mode: "required", rank: 4 }]]) {
      expect(await updateWarFight({ id: "f", masteryRequirements: invalid, notes: "Wait" }))
        .toEqual({ success: false, error: "Invalid mastery requirements." });
    }
    expect(prismaFake.warFight.update).not.toHaveBeenCalled();
  });

  it("does not allow unrelated alliances, non-planners or secondary attempts", async () => {
    permissionsFake.canPlanAllianceWar.mockReturnValueOnce(false);
    expect((await updateWarFight({ id: "f", masteryRequirements })).success).toBe(false);
    authHelpersFake.getUserPlayerWithAlliance.mockResolvedValueOnce({ allianceId: "other" });
    expect((await updateWarFight({ id: "f", masteryRequirements })).success).toBe(false);
    prismaFake.warFight.findUnique.mockResolvedValueOnce({ ...fight, attemptOfId: "main" });
    expect((await updateWarFight({ id: "f", masteryRequirements })).success).toBe(false);
    expect(prismaFake.warFight.update).not.toHaveBeenCalled();
  });
});

function buildCreateWarForm(overrides: {
  season?: string;
  warNumber?: string;
  tier?: string;
  opponent?: string;
  mapType?: string;
  isOffSeason?: string;
} = {}) {
  const formData = new FormData();
  formData.set("season", overrides.season ?? "55");
  formData.set("tier", overrides.tier ?? "3");
  formData.set("opponent", overrides.opponent ?? "[TAG] Existing Alliance");
  formData.set("mapType", overrides.mapType ?? WarMapType.STANDARD);
  formData.set("isOffSeason", overrides.isOffSeason ?? "false");

  if (overrides.warNumber !== undefined) {
    formData.set("warNumber", overrides.warNumber);
  } else if (overrides.isOffSeason !== "true") {
    formData.set("warNumber", "3");
  }

  return formData;
}

function p2002Error() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
    meta: { target: ["allianceId", "season", "warNumber"] },
  });
}

describe("planning actions createWar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authHelpersFake.getUserPlayerWithAlliance.mockResolvedValue({
      id: "player_1",
      allianceId: "alliance_1",
      isBotAdmin: false,
      isOfficer: true,
      isPlanner: false,
    });
    permissionsFake.canPlanAllianceWar.mockReturnValue(true);
    prismaFake.$transaction.mockImplementation(async (callback) => callback(txFake));
    prismaFake.war.findUnique.mockResolvedValue(null);
    txFake.war.create.mockResolvedValue({ id: "war_1" });
    txFake.warNode.findMany.mockResolvedValue([{ id: "node_1", nodeNumber: 1 }]);
    txFake.warFight.createMany.mockResolvedValue({ count: 3 });
    prismaFake.war.update.mockResolvedValue({ id: "war_1" });
    prismaFake.warBan.deleteMany.mockResolvedValue({ count: 1 });
    prismaFake.warExtraChampion.deleteMany.mockResolvedValue({ count: 1 });
  });

  it("returns validation failure when a numbered war already exists", async () => {
    prismaFake.war.findUnique.mockResolvedValueOnce({ id: "existing_war" });

    const result = await createWar(buildCreateWarForm({ season: "55", warNumber: "3" }));

    expect(result).toEqual({
      success: false,
      error: "Season 55, War 3 already exists. Open the existing war plan or choose a different war number.",
      fieldErrors: {
        warNumber: "A war plan already exists for this Season and War #.",
      },
    });
    expect(prismaFake.war.findUnique).toHaveBeenCalledWith({
      where: {
        allianceId_season_warNumber: {
          allianceId: "alliance_1",
          season: 55,
          warNumber: 3,
        },
      },
      select: { id: true },
    });
    expect(prismaFake.$transaction).not.toHaveBeenCalled();
  });

  it("returns validation failure when a numbered-war create hits a P2002 race", async () => {
    prismaFake.$transaction.mockRejectedValueOnce(p2002Error());

    await expect(createWar(buildCreateWarForm({ season: "55", warNumber: "3" }))).resolves.toEqual({
      success: false,
      error: "Season 55, War 3 already exists. Open the existing war plan or choose a different war number.",
      fieldErrors: {
        warNumber: "A war plan already exists for this Season and War #.",
      },
    });
    expect(capture).not.toHaveBeenCalled();
  });

  it("creates a numbered war and returns the new war id", async () => {
    const result = await createWar(buildCreateWarForm({ season: "55", warNumber: "4" }));

    expect(result).toEqual({ success: true, warId: "war_1" });
    expect(txFake.war.create).toHaveBeenCalledWith({
      data: {
        season: 55,
        warNumber: 4,
        warTier: 3,
        enemyAlliance: "[TAG] Existing Alliance",
        allianceId: "alliance_1",
        status: "PLANNING",
        mapType: WarMapType.STANDARD,
      },
    });
    expect(txFake.warFight.createMany).toHaveBeenCalledWith({
      data: [
        { warId: "war_1", battlegroup: 1, nodeId: "node_1", death: 0 },
        { warId: "war_1", battlegroup: 2, nodeId: "node_1", death: 0 },
        { warId: "war_1", battlegroup: 3, nodeId: "node_1", death: 0 },
      ],
    });
    expect(cacheFake.revalidatePath).toHaveBeenCalledWith("/planning");
    expect(capture).toHaveBeenCalledExactlyOnceWith("war_plan_created", {
      map_type: "STANDARD", alliance_cohort: allianceFundingCohort("alliance_1"),
    });
  });

  it("only measures standard war creation and keeps a committed war when analytics fails", async () => {
    await expect(createWar(buildCreateWarForm({ mapType: "BIG_THING" }))).resolves.toMatchObject({ success: true });
    expect(capture).not.toHaveBeenCalled();
    capture.mockImplementationOnce(() => { throw new Error("offline"); });
    await expect(createWar(buildCreateWarForm())).resolves.toEqual({ success: true, warId: "war_1" });
    expect(capture).toHaveBeenCalledOnce();
  });

  it("requires a war number for regular season wars", async () => {
    const result = await createWar(buildCreateWarForm({ warNumber: "", isOffSeason: "false" }));

    expect(result).toEqual({
      success: false,
      error: "Check the war details and try again.",
      fieldErrors: {
        warNumber: "War # is required for season wars.",
      },
    });
    expect(prismaFake.war.findUnique).not.toHaveBeenCalled();
    expect(prismaFake.$transaction).not.toHaveBeenCalled();
  });

  it("allows offseason wars without duplicate lookup", async () => {
    const result = await createWar(buildCreateWarForm({ isOffSeason: "true", warNumber: undefined }));

    expect(result).toEqual({ success: true, warId: "war_1" });
    expect(prismaFake.war.findUnique).not.toHaveBeenCalled();
    expect(txFake.war.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        season: 55,
        warNumber: null,
        allianceId: "alliance_1",
      }),
    });
  });

  it("returns validation failure for unauthorized planners", async () => {
    permissionsFake.canPlanAllianceWar.mockReturnValueOnce(false);

    const result = await createWar(buildCreateWarForm());

    expect(result).toEqual({
      success: false,
      error: "You must be an Alliance Planner, Officer, or Bot Admin to plan a war.",
    });
    expect(prismaFake.war.findUnique).not.toHaveBeenCalled();
    expect(prismaFake.$transaction).not.toHaveBeenCalled();
  });
});

describe("planning action error handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authHelpersFake.getUserPlayerWithAlliance.mockResolvedValue({
      id: "player_1",
      allianceId: "alliance_1",
      isBotAdmin: false,
      isOfficer: true,
      isPlanner: false,
    });
    permissionsFake.canPlanAllianceWar.mockReturnValue(true);
    prismaFake.warBan.deleteMany.mockResolvedValue({ count: 0 });
    prismaFake.warExtraChampion.deleteMany.mockResolvedValue({ count: 0 });
  });

  it("treats removing an already-absent war ban as success", async () => {
    await expect(removeWarBan("missing_ban")).resolves.toEqual({ success: true });
    expect(prismaFake.warBan.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "missing_ban",
        war: { allianceId: "alliance_1" },
      },
    });
  });

  it("treats removing an already-absent extra champion as success", async () => {
    await expect(removeExtraChampion("missing_extra")).resolves.toEqual({ success: true });
    expect(prismaFake.warExtraChampion.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "missing_extra",
        war: { allianceId: "alliance_1" },
      },
    });
  });

  it("returns a controlled permission failure without attempting a removal", async () => {
    permissionsFake.canPlanAllianceWar.mockReturnValue(false);

    await expect(removeWarBan("ban_1")).resolves.toEqual({
      success: false,
      error: "You must be an Alliance Planner, Officer, or Bot Admin to manage war bans.",
    });
    expect(prismaFake.warBan.deleteMany).not.toHaveBeenCalled();
  });

  it("returns useful validation when a war is missing its result", async () => {
    prismaFake.war.findUnique.mockResolvedValue({
      id: "war_1",
      allianceId: "alliance_1",
      result: WarResult.UNKNOWN,
      enemyDeaths: null,
    });

    await expect(updateWarStatus("war_1", WarStatus.FINISHED)).resolves.toEqual({
      success: false,
      error: "Set the war result and enemy deaths before finishing the war.",
    });
    expect(prismaFake.war.update).not.toHaveBeenCalled();
  });

  it("updates a finished war when the result and deaths are supplied", async () => {
    prismaFake.war.findUnique.mockResolvedValue({
      id: "war_1",
      allianceId: "alliance_1",
      result: WarResult.UNKNOWN,
      enemyDeaths: null,
    });
    prismaFake.war.update.mockResolvedValue({ id: "war_1" });

    await expect(updateWarStatus("war_1", WarStatus.FINISHED, {
      result: WarResult.WIN,
      enemyDeaths: 4,
    })).resolves.toEqual({ success: true });
    expect(prismaFake.war.update).toHaveBeenCalledWith({
      where: { id: "war_1" },
      data: {
        status: WarStatus.FINISHED,
        result: WarResult.WIN,
        enemyDeaths: 4,
      },
    });
  });
});

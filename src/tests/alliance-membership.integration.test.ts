import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction, Guild } from "discord.js";

const boundaries = vi.hoisted(() => ({
  prisma: {},
  alliance: { findMany: vi.fn() },
}));
vi.mock("../services/prismaService", () => ({ prisma: boundaries.prisma }));
vi.mock("../services/loggerService", () => ({ default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

import { handleAllianceManageRemove } from "../commands/alliance/manage/remove";
import { syncRolesForGuild } from "../commands/alliance/sync-roles";
import { createMembershipDatabase } from "./fixtures/alliance-membership";

const db = createMembershipDatabase();
Object.assign(boundaries.prisma, db.prisma, { alliance: boundaries.alliance });

const alliance = {
  id: "alliance-1", guildId: "guild-1", name: "Alliance", syncRolesFromDiscord: true,
  removeMissingMembers: true, officerRole: "officer-role", plannerRole: null,
  battlegroup1Role: "bg-role", battlegroup2Role: null, battlegroup3Role: null,
};

function guildWithDepartingMember(roles: string[] | null) {
  const member = (id: string, roleIds: string[]) => ({
    id,
    roles: { cache: new Set(roleIds) },
    user: { tag: id },
  });
  const members = [member("officer-discord", ["officer-role", "bg-role"])];
  if (roles) members.push(member("departing-discord", roles));
  return { id: "guild-1", members: { list: vi.fn(async () => new Map(members.map((entry) => [entry.id, entry]))) } } as unknown as Guild;
}

function interaction() {
  return {
    guildId: "guild-1", user: { tag: "Officer" },
    options: { getUser: () => ({ id: "departing-discord", tag: "Departing" }) },
    editReply: vi.fn(),
  };
}

describe("Discord alliance membership changes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.reset();
    boundaries.alliance.findMany.mockResolvedValue([alliance]);
    db.prisma.botUser.upsert.mockResolvedValue({ id: "bot-user", activeProfileId: "departing" });
  });

  it("rejects ambiguous removals instead of guessing a profile", async () => {
    const command = interaction();
    const before = structuredClone(db.read().members);
    db.prisma.player.findMany.mockResolvedValueOnce([before[1], { ...before[1], id: "another" }]);
    await handleAllianceManageRemove(command as unknown as ChatInputCommandInteraction, alliance as never);
    expect(db.prisma.player.findMany).toHaveBeenCalledWith({
      where: { discordId: "departing-discord", allianceId: alliance.id }, take: 2,
    });
    expect(db.read().members).toEqual(before);
  });

  it("releases defense slots through the actual Discord remove handler", async () => {
    const command = interaction();
    await handleAllianceManageRemove(command as unknown as ChatInputCommandInteraction, alliance as never);
    expect(db.read().members[1].allianceId).toBeNull();
    expect(db.read().placements.find((row) => row.id === "assigned")).toMatchObject({ playerId: null, defenderId: null, starLevel: null });
    expect(command.editReply).toHaveBeenCalledWith({ embeds: expect.any(Array) });
  });

  it.each(["lost-roles", "left-server"])("releases slots when role synchronization detects %s", async (reason) => {
    const result = await syncRolesForGuild(guildWithDepartingMember(reason === "lost-roles" ? [] : null));
    expect(result.removed).toBe(1);
    expect(db.read().members[1].allianceId).toBeNull();
    expect(db.read().placements.find((row) => row.id === "assigned")).toMatchObject({ playerId: null, defenderId: null, starLevel: null });
  });

  it("assigns and then revokes mapped permissions without removing the retained player or their defenses", async () => {
    boundaries.alliance.findMany.mockResolvedValue([{ ...alliance, removeMissingMembers: false, plannerRole: "planner" }]);
    const player = db.read().members[1];
    player.isPlanner = false;
    const placements = structuredClone(db.read().placements);

    await syncRolesForGuild(guildWithDepartingMember(["officer-role", "planner", "bg-role"]));
    expect(player).toMatchObject({ isOfficer: true, isPlanner: true });
    await syncRolesForGuild(guildWithDepartingMember(["officer-role", "bg-role"]));
    expect(player).toMatchObject({ isOfficer: true, isPlanner: false });
    await syncRolesForGuild(guildWithDepartingMember([]));
    expect(player).toMatchObject({ allianceId: alliance.id, isOfficer: false, isPlanner: false });
    expect(await syncRolesForGuild(guildWithDepartingMember([]))).toEqual({ updated: 0, removed: 0, created: 0 });
    expect(db.read().placements).toEqual(placements);
  });

  it.each(["lost-roles", "left-server", "kept-bg"])("revokes mapped privileges across retained profiles after %s", async (reason) => {
    boundaries.alliance.findMany.mockResolvedValue([{ ...alliance, removeMissingMembers: false, plannerRole: "planner" }]);
    const { members, placements } = db.read();
    const before = structuredClone(placements);
    members[1].isOfficer = true;
    members.push({ ...members[1], id: "alt", ingameName: "Alt" });
    members.push({ ...members[1], id: "other", ingameName: "Other", allianceId: "alliance-2" });
    const guild = guildWithDepartingMember(reason === "left-server" ? null : reason === "kept-bg" ? ["bg-role"] : []);
    expect(await syncRolesForGuild(guild)).toEqual({ updated: 2, removed: 0, created: 0 });
    for (const profile of members.slice(1, 3)) {
      expect(profile).toMatchObject({ isOfficer: false, isPlanner: false, allianceId: alliance.id });
    }
    expect(members[3]).toMatchObject({ isOfficer: true, isPlanner: true, allianceId: "alliance-2" });
    expect(db.read().placements).toEqual(before);
  });

  it("clears only the former alliance's slots on an explicit manual transfer", async () => {
    db.read().members[1].allianceId = "alliance-2";
    const result = await syncRolesForGuild(guildWithDepartingMember(["bg-role"]), "alliance-1", true);
    expect(result.updated).toBeGreaterThanOrEqual(1);
    expect(db.read().members[1]).toMatchObject({ allianceId: "alliance-1", battlegroup: 1, isOfficer: false, isPlanner: false });
    expect(db.read().placements.find((row) => row.id === "foreign")).toMatchObject({ playerId: null, defenderId: null, starLevel: null });
    expect(db.read().placements.find((row) => row.id === "assigned")?.defenderId).toBe(101);
  });

  it("keeps automatic role sync from transferring a player out of another alliance", async () => {
    db.read().members[1].allianceId = "alliance-2";
    const before = structuredClone(db.read());
    await syncRolesForGuild(guildWithDepartingMember(["bg-role"]), "alliance-1");
    expect(db.read()).toEqual(before);
  });

  it("rolls back membership and defense cleanup if repairing the active profile fails", async () => {
    const departing = db.read().members[1];
    departing.allianceId = "alliance-2";
    db.prisma.botUser.upsert.mockResolvedValueOnce({ id: "bot-user", activeProfileId: "stale" });
    db.prisma.player.findMany.mockResolvedValueOnce([db.read().members[0]]).mockResolvedValueOnce([departing]);
    db.prisma.botUser.update.mockRejectedValueOnce(new Error("profile unavailable"));
    const before = structuredClone(db.read());
    const result = await syncRolesForGuild(guildWithDepartingMember(["bg-role"]), "alliance-1", true);
    expect(db.prisma.botUser.update).toHaveBeenCalledOnce();
    expect(db.read()).toEqual(before);
    expect(result.updated).toBe(0);
  });

  it("rolls back a Discord removal if placement cleanup fails", async () => {
    const before = structuredClone(db.read());
    const command = interaction();
    db.prisma.warDefensePlacement.updateMany.mockRejectedValueOnce(new Error("cleanup unavailable"));
    await handleAllianceManageRemove(command as unknown as ChatInputCommandInteraction, alliance as never);
    expect(db.read()).toEqual(before);
    expect(command.editReply).toHaveBeenCalledWith("An error occurred while removing the player.");
  });

  it.each(["lost-roles", "left-server", "manual-transfer"])("rolls back failed %s cleanup during role sync", async (reason) => {
    if (reason === "manual-transfer") db.read().members[1].allianceId = "alliance-2";
    const before = structuredClone(db.read());
    db.prisma.warDefensePlacement.updateMany.mockRejectedValueOnce(new Error("cleanup unavailable"));
    const roles = reason === "lost-roles" ? [] : reason === "left-server" ? null : ["bg-role"];
    const result = await syncRolesForGuild(guildWithDepartingMember(roles), "alliance-1", reason === "manual-transfer");
    expect(result).toEqual({ updated: 0, created: 0, removed: 0 });
    expect(db.read()).toEqual(before);
  });
});

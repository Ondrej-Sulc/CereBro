import type { Client } from "discord.js";
import { setTimeout as delay } from "node:timers/promises";
import { Settings } from "luxon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AQState } from "../commands/aq/state";
import { initializeAqReminders } from "./aqReminderService";

const { schedule, db } = vi.hoisted(() => ({
  schedule: vi.fn(),
  db: {
    aQState: { findMany: vi.fn(), upsert: vi.fn() },
    aQSchedule: { findFirst: vi.fn() },
    aQReminderSettings: { findMany: vi.fn() },
  },
}));

vi.mock("node-cron", () => ({ default: { schedule } }));
vi.mock("../config", () => ({ config: { TIMEZONE: "UTC" } }));
vi.mock("./prismaService", () => ({ prisma: db }));
vi.mock("./loggerService", () => ({ default: { info: vi.fn(), error: vi.fn() } }));

function active(channelId: string, allianceId: string): AQState {
  return {
    channelId,
    allianceId,
    messageId: "msg",
    roleId: null,
    day: 1,
    status: "active",
    mapStatus: "in progress",
    startTimeIso: "2026-03-01T08:00:00Z",
    endTimeIso: "2026-03-02T08:00:00Z",
    players: { s1: { [channelId]: { done: false } }, s2: {}, s3: {} },
  };
}

function settings(allianceId: string) {
  return {
    allianceId,
    section1ReminderEnabled: true,
    section1PingTime: "11:00",
    section2ReminderEnabled: true,
    section2PingTime: "15:00",
    finalReminderEnabled: true,
    finalPingTime: "19:00",
  };
}

const send = vi.fn();
const fetch = vi.fn(async (channelId: string) => ({
  isTextBased: () => true,
  send: (message: string) => send(channelId, message),
}));
let tick: () => Promise<void>;

beforeEach(() => {
  vi.resetAllMocks();
  Settings.defaultZone = "utc";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
  initializeAqReminders({ channels: { fetch } } as unknown as Client);
  tick = schedule.mock.calls[0][1];
});

afterEach(() => {
  Settings.defaultZone = "system";
  vi.useRealTimers();
});

describe("AQ reminder ticks", () => {
  it("skips inactive channels before looking up schedules or settings", async () => {
    db.aQState.findMany.mockResolvedValue([
      { state: { ...active("one", "a"), status: "completed" } },
      { state: { ...active("two", ""), status: "ended" } },
      { state: { ...active("three", "b"), status: "ended_manual" } },
    ]);

    await tick();

    expect(db.aQSchedule.findFirst).not.toHaveBeenCalled();
    expect(db.aQReminderSettings.findMany).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(db.aQState.upsert).not.toHaveBeenCalled();
  });

  it("reads settings once for 90 channels across 30 alliances with nothing due", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => String(i));
    const records = ids.flatMap((id) =>
      [1, 2, 3].map((bg) => ({ state: active(`${id}-${bg}`, id) }))
    );
    vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
    db.aQState.findMany.mockImplementation(async () => {
      await delay(5);
      return records;
    });
    db.aQReminderSettings.findMany.mockImplementation(async () => {
      await delay(5);
      return ids.map(settings);
    });

    await tick();

    expect(schedule).toHaveBeenCalledExactlyOnceWith("*/5 * * * *", tick, {
      timezone: "UTC",
      noOverlap: true,
    });
    expect(db.aQState.findMany).toHaveBeenCalledTimes(1);
    expect(db.aQSchedule.findFirst).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(db.aQState.upsert).not.toHaveBeenCalled();
    expect(db.aQReminderSettings.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { allianceId: { in: ids } },
    });
  });

  it("uses each alliance's settings and persists every due flag once per channel", async () => {
    const one = active("one", "a");
    one.players.s2 = { one: { done: false }, other: { done: false } };
    one.players.s3 = { last: { done: false }, cleared: { done: true } };
    const states = [
      one,
      active("two", "b"),
      { ...active("three", "a"), slackerPingSent: true },
      active("missing", "c"),
    ];
    vi.setSystemTime(new Date("2026-03-01T19:00:00Z"));
    db.aQState.findMany.mockImplementation(async () =>
      states.map((state) => ({ state: structuredClone(state) }))
    );
    db.aQState.upsert.mockImplementation(async ({ where, update }) => {
      const index = states.findIndex((s) => s.channelId === where.channelId);
      states[index] = update.state;
    });
    db.aQReminderSettings.findMany.mockResolvedValue([
      {
        ...settings("b"),
        section1ReminderEnabled: false,
        finalReminderEnabled: false,
      },
      settings("a"),
    ]);

    await tick();
    await tick();

    expect(send.mock.calls).toEqual([
      ["one", "Friendly reminder to move in AQ: <@one>"],
      ["one", "Reminder to clear section 2 in AQ: <@one> <@other>"],
      ["one", expect.stringMatching(/Final push!.*<@one> <@other> <@last>$/)],
      ["two", "Reminder to clear section 2 in AQ: <@two>"],
      ["three", "Reminder to clear section 2 in AQ: <@three>"],
      ["three", expect.stringMatching(/Final push!.*<@three>$/)],
    ]);
    expect(db.aQState.upsert).toHaveBeenCalledTimes(3);
    expect(states[0]).toMatchObject({
      slackerPingSent: true,
      section2PingSent: true,
      finalPingSent: true,
    });
    expect(states[1]).toEqual({ ...active("two", "b"), section2PingSent: true });
  });

  it("batches legacy schedule matches with explicit IDs and skips unmatched channels", async () => {
    const { allianceId: _, ...legacy } = active("legacy", "a");
    db.aQState.findMany.mockResolvedValue([
      { state: legacy },
      { state: active("current", "a") },
      { state: active("unmatched", "") },
      { state: active("different", "") },
    ]);
    db.aQSchedule.findFirst
      .mockResolvedValueOnce({ allianceId: "a" })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ allianceId: "b" });
    db.aQReminderSettings.findMany.mockResolvedValue([settings("a")]);

    await tick();

    expect(
      db.aQSchedule.findFirst.mock.calls.map(([q]) => q.where.channelId)
    ).toEqual(["legacy", "unmatched", "different"]);
    expect(db.aQReminderSettings.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { allianceId: { in: ["a", "b"] } },
    });
    expect(send.mock.calls.map(([channel]) => channel)).toEqual([
      "legacy",
      "current",
    ]);
    expect(legacy).not.toHaveProperty("allianceId");
  });

  it("reloads changed settings after a failed read without sending or saving stale data", async () => {
    const state = active("one", "a");
    db.aQState.findMany.mockResolvedValue([{ state }]);
    db.aQReminderSettings.findMany
      .mockResolvedValueOnce([{ ...settings("a"), section1ReminderEnabled: false }])
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([settings("a")]);

    await tick();
    await expect(tick()).rejects.toThrow("offline");
    expect(fetch).not.toHaveBeenCalled();
    expect(db.aQState.upsert).not.toHaveBeenCalled();

    await tick();
    expect(send).toHaveBeenCalledExactlyOnceWith(
      "one",
      "Friendly reminder to move in AQ: <@one>"
    );
    expect(db.aQState.upsert).toHaveBeenCalledTimes(1);
  });

  it("handles 10,000 distinct alliances with sparse settings", async () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => String(i));
    db.aQState.findMany.mockResolvedValue(
      ids.map((id) => ({ state: active(`channel-${id}`, id) }))
    );
    db.aQReminderSettings.findMany.mockResolvedValue([
      settings("9999"),
      settings("0"),
    ]);

    await tick();

    expect(db.aQReminderSettings.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { allianceId: { in: ids } },
    });
    expect(send.mock.calls.map(([channel]) => channel)).toEqual([
      "channel-0",
      "channel-9999",
    ]);
    expect(db.aQState.upsert).toHaveBeenCalledTimes(2);
  });
});

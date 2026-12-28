import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import logger from "../../../services/loggerService";
import { applyAwakenedStatus, isChampionAwakened } from "./championIdentifier";
import type { ChampionGridCell } from "./types";

function card(x: number, y: number, w = 36, h = 50): ChampionGridCell {
  return {
    championName: "Hulk",
    bounds: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
  };
}

afterEach(() => vi.restoreAllMocks());

describe("My Champions awakened checks", () => {
  it.each(["rgb", "rgba", "jpeg", "webp"])("matches individual %s crops and debug colors", async format => {
    const raw = { width: 96, height: 72, channels: format === "rgba" ? 4 : 3 } as const;
    const bytes = Buffer.alloc(raw.width * raw.height * raw.channels);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + (i >> 7)) % 256;
    const source = sharp(bytes, { raw });
    const encoder = format === "jpeg" || format === "webp" ? format : "png";
    const image = await source[encoder]().toBuffer();
    const cells = [
      card(12.6, 8.2), card(-15, -32), card(80, 40), card(-200, -200),
      card(120, 80), card(20, 10, 1, 1), card(12, 4, -10, -5),
    ];
    const log = vi.spyOn(logger, "debug").mockImplementation(() => {});
    const expected = [];
    for (const cell of cells) {
      expected.push({ ...cell, ...await isChampionAwakened(image, cell.bounds, true) });
    }
    const debug = log.mock.calls.slice();
    log.mockClear();
    const decode = vi.spyOn(sharp.prototype, "toBuffer");
    await applyAwakenedStatus([cells], image, true);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(cells).toEqual(expected);
    expect(log.mock.calls).toEqual(debug);
  });

  it("preserves the six complete My Champions cards in the Discord upload example", async () => {
    const image = readFileSync("web/public/discord-roster-2.png");
    const cells = [[165, 165], [259, 165], [165, 257], [259, 257], [477, 179], [573, 179]]
      .map(([x, y]) => card(x, y, 76, 86));
    await applyAwakenedStatus([cells], image, false);
    expect(cells.map(cell => cell.isAwakened)).toEqual([true, true, true, true, true, true]);
  });

  it("skips unnamed cells and only extracts the strip for a single champion", async () => {
    const image = await sharp({ create: { width: 100, height: 60, channels: 3, background: "gold" } }).png().toBuffer();
    const extract = vi.spyOn(sharp.prototype, "extract");
    const empty = { bounds: [] };
    const champion = card(0, 0);
    await applyAwakenedStatus([[empty]], Buffer.alloc(0), false);
    await applyAwakenedStatus([[empty, champion]], image, false);
    expect(extract).toHaveBeenCalledExactlyOnceWith({ left: 11, top: 30, width: 14, height: 5 });
    expect(empty).toEqual({ bounds: [] });
    expect(champion.isAwakened).toBe(false);
  });

  it("avoids a full decode above the raw byte budget even when the PNG is small", async () => {
    const image = await sharp({ create: { width: 2048, height: 1345, channels: 4, background: "white" } }).png().toBuffer();
    const decode = vi.spyOn(sharp.prototype, "toBuffer");
    const cells = [card(0, 0), card(100, 0)];
    await applyAwakenedStatus([cells], image, false);
    expect(decode.mock.calls).toEqual([[], []]);
    expect(cells.map(cell => cell.isAwakened)).toEqual([true, true]);
  });

  it("keeps Sharp's rejection of non-finite coordinates", async () => {
    const image = await sharp({ create: { width: 100, height: 60, channels: 3, background: "gold" } }).png().toBuffer();
    const cells = [card(0, 0), card(NaN, 0)];
    await expect(applyAwakenedStatus([cells], image, false)).rejects.toThrow();
  });

  it("retries individual strips after a failed full decode and propagates unreadable input", async () => {
    const image = await sharp({ create: { width: 100, height: 60, channels: 3, background: "gold" } }).png().toBuffer();
    const decode = vi.spyOn(sharp.prototype, "toBuffer").mockRejectedValueOnce(new Error("decode failed"));
    const cells = [card(0, 0), card(50, 0)];
    await applyAwakenedStatus([cells], image, false);
    expect(decode).toHaveBeenCalledTimes(3);
    expect(cells.map(cell => cell.isAwakened)).toEqual([false, false]);
    await expect(applyAwakenedStatus([cells], Buffer.from("bad"), false)).rejects.toThrow();
  });
});

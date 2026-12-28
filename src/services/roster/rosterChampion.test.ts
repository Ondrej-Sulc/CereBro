import sharp from "sharp";
import fs from "fs/promises";
import { expect, it, vi } from "vitest";
import type { Champion } from "@prisma/client";
import { RosterChampionService } from "./rosterChampion.js";
import type { GridCell } from "./types.js";
import { getAssetsPath } from "../../utils/assets.js";

vi.mock("fs/promises", () => ({ default: { mkdir: vi.fn(), readFile: vi.fn() } }));
vi.mock("../googleVisionService.js", () => ({}));
vi.mock("../championService.js", () => ({
  getMinPrestigeThresholds: async () => new Map([["2-1", 194], ["2-2", 253]]),
}));
vi.mock("../prismaService.js", () => ({
  prisma: {
    champion: {
      findMany: ({ where }: { where: { class: string; isPlayable: boolean } }) => {
        expect(where.isPlayable).toBe(true);
        return [{
          gameId: "doombot_" + where.class.toLowerCase(),
          name: "Doombot (" + where.class + ")",
          images: { p_128: "same-portrait" },
        }];
      },
    },
  },
}));

it("packs portrait samples from the high bit of the first byte to the low bit of the last", () => {
  const service = new RosterChampionService();
  const raw = Buffer.alloc(16 * 16 * 4);
  for (const i of [0, 7, 8, 255]) raw[i * 4] = 255;
  const hash = service["computePortraitHashJS"](raw, 16, 16, 0, 0, 16, 16);
  expect([...hash]).toEqual([0x81, 0x80, ...Array(29).fill(0), 0x01]);
});

it("counts differing bits for every possible XOR byte across the full portrait", () => {
  const service = new RosterChampionService();
  const left = new Uint8Array(32).fill(0xa5);
  for (let mask = 0; mask <= 255; mask++) {
    const right = new Uint8Array(32).fill(0xa5 ^ mask);
    const ones = mask.toString(2).replaceAll("0", "").length;
    expect(service["compareHashes"](left, right)).toBe(32 * ones);
  }
});

it("preserves inclusive shape and color cutoffs, ambiguity handling and stable ties", async () => {
  const service = new RosterChampionService();
  const candidates = vi.spyOn(service, "getChampionsByClass");
  const bounds = { x: 0, y: 0, width: 128, height: 128 };
  // Uniform black samples equal their mean, so every hash bit is set.
  const raw = Buffer.alloc(128 * 128 * 4);
  function portrait(name: string, distance: number, color: number) {
    const hash = new Uint8Array(32).fill(255);
    for (let i = 0; i < distance; i++) hash[Math.floor(i / 8)] >>= 1;
    return { champion: { name } as Champion, hash, colors: new Uint8Array(256 * 3).fill(color) };
  }
  async function match(...entries: ReturnType<typeof portrait>[]) {
    candidates.mockResolvedValue(entries);
    const cell: GridCell = { bounds, class: "TECH" };
    const name = await service.identifyChampion(raw, { raw: bounds }, cell);
    return [name, cell.debugInfo?.championMatch];
  }

  expect(await match(portrait("A", 90, 255))).toEqual(["A", { bestMatch: "A", minDistance: 90 }]);
  expect(await match(portrait("A", 91, 0))).toEqual([undefined, { bestMatch: "A", minDistance: 91 }]);
  expect(await match(portrait("A", 75, 255), portrait("B", 80, 90))).toEqual([
    "A", { bestMatch: "A", minDistance: 75 },
  ]);
  expect(await match(portrait("A", 76, 255), portrait("B", 80, 90))).toEqual([
    "B", { bestMatch: "B", minDistance: 80, colorDistance: 90 },
  ]);
  expect(await match(portrait("B", 76, 91), portrait("A", 76, 91))).toEqual([
    undefined, { bestMatch: "B", minDistance: 76, colorDistance: 91 },
  ]);
});

it("keeps identical recruit portraits scoped to the detected class and 2-star cards, including cache hits", async () => {
  const image = sharp({ create: { width: 128, height: 128, channels: 4, background: "#123" } });
  vi.mocked(fs.readFile).mockClear().mockResolvedValue(await image.clone().png().toBuffer());
  const raw = await image.raw().toBuffer();
  const service = new RosterChampionService();
  const bounds = { x: 0, y: 0, width: 128, height: 128 };
  for (const cls of ["COSMIC", "TECH"] as const) {
    const identify = (stars: number) => service.identifyChampion(raw, { raw: bounds }, { bounds, class: cls, stars });
    expect(await identify(7)).toBeUndefined();
    expect(await identify(2)).toBe("Doombot (" + cls + ")");
    expect(await identify(3)).toBeUndefined();
  }
  expect(fs.readFile).toHaveBeenCalledTimes(2);
});

it("keeps freshly acquired low-PI recruits through Battle Deck recognition and prestige checks", async () => {
  const { readFile } = await vi.importActual<typeof import("fs/promises")>("fs/promises");
  const portrait = await sharp({ create: { width: 128, height: 128, channels: 4, background: "#282828" } }).png().toBuffer();
  vi.mocked(fs.readFile).mockImplementation(async path => String(path).endsWith("_raw") ? portrait : readFile(path));
  const { rosterImageService } = await import("../rosterImageService.js");
  const overlays = await Promise.all(["Cosmic", "Tech"].map(async (label, i) => [
    { left: 164 + i * 160, top: 275, input: await sharp(getAssetsPath("icons", label + ".png")).resize(22, 22).png().toBuffer() },
    { left: 214 + i * 160, top: 242, input: { create: { width: 36, height: 8, channels: 4 as const, background: "#fff" } } },
  ]));
  const image = await sharp({ create: { width: 1120, height: 400, channels: 4, background: "#282828" } })
    .composite(overlays.flat()).png().toBuffer();
  function detection(description: string, x: number, y: number) {
    return { description, boundingPoly: { vertices: [{ x, y }, { x: x + 44, y }, { x: x + 44, y: y + 16 }, { x, y: y + 16 }] } };
  }
  const detections = [
    detection("Combined OCR", 0, 0), detection("Rank 1", 167, 260), detection("161", 190, 280),
    detection("Rank 2", 327, 260), detection("210", 350, 280),
  ];
  const { grid } = await rosterImageService.processBGView(image, { detections });
  expect(grid.map(cell => [cell.championName, cell.rank, cell.stars, cell.powerRating])).toEqual([
    ["Doombot (COSMIC)", 1, 2, 161], ["Doombot (TECH)", 2, 2, 210],
  ]);
});

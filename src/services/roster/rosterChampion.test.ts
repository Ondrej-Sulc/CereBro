import sharp from "sharp";
import fs from "fs/promises";
import { expect, it, vi } from "vitest";
import { RosterChampionService } from "./rosterChampion.js";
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

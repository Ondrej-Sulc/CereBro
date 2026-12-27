import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { recruitFamilies } from "../../../domain/champion-recruits.js";
import { getAssetsPath } from "../../../utils/assets.js";
import { estimateGrid } from "./gridEstimator.js";
import { matchRosterNames } from "./rosterNames.js";
import type { ChampionGridCell } from "./types.js";

const classes = ["Cosmic", "Tech", "Science", "Skill", "Mystic", "Mutant"] as const;
const recruits = recruitFamilies.flatMap(({ name, gameIds }) => classes.map(label => {
  const cls = label.toUpperCase() as keyof typeof gameIds;
  const fullName = name + " (" + label + ")";
  return { class: cls, gameId: gameIds[cls], name: fullName, shortName: fullName };
}));
const champions = [
  ...recruits,
  { class: "TECH" as const, gameId: "sentinel", name: "Sentinel", shortName: "Sentinel" },
  { class: "SCIENCE" as const, gameId: "antivenom", name: "Anti-Venom", shortName: "Anti-Venom" },
];

function box(x: number, y: number, w: number, h: number) {
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
}

describe("My Champions recruit names", () => {
  it("uses the icon beside PI for each family and class even with identical names", async () => {
    const icons = await Promise.all(classes.map(async (label, i) => ({
      input: await sharp(getAssetsPath("icons", label + ".png")).resize(24, 24).png().toBuffer(),
      left: 90 + i * 240, top: 222,
    })));
    const image = await sharp({ create: { width: 1440, height: 280, channels: 4, background: "#282828" } })
      .composite(icons).png().toBuffer();
    for (const { name } of recruitFamilies) {
      const detections = classes.flatMap((_, i) => [
        { text: name.toUpperCase().replace("-", " "), bounds: box(20 + i * 240, 198, 155, 18) },
        { text: "205", bounds: box(20 + i * 240, 224, 64, 20) },
      ]);
      const { grid } = await estimateGrid(detections, image, false);
      await matchRosterNames(grid, champions, 2, image);
      expect(grid.flat().map(cell => cell.championName)).toEqual(classes.map(label => name + " (" + label + ")"));
    }
  });

  it("skips unreadable recruit icons and accepts explicit class labels", async () => {
    const image = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#222" } }).png().toBuffer();
    const row: ChampionGridCell[] = [
      { bounds: [], championName: "SENTINELBOT", ratingBounds: box(20, 54, 60, 20) },
      { bounds: [], championName: "HENCHPOOL" },
      { bounds: [], championName: "DOOMBOT ( TECH )" },
      { bounds: [], championName: "ANTI-VENOMOID COSMIC" },
    ];
    await matchRosterNames([row], champions, 2, image);
    expect(row.map(cell => cell.championName)).toEqual([undefined, undefined, "Doombot (Tech)", "Anti-Venomoid (Cosmic)"]);
  });

  it.each([2, 7])("keeps ordinary champions distinct at %i stars", async stars => {
    const row: ChampionGridCell[] = ["SENTINEL", "ANTI-VENOM", "DOOMBOT (TECH)", "SYMBIOID"].map(championName => ({ bounds: [], championName }));
    await matchRosterNames([row], champions, stars, Buffer.alloc(0));
    expect(row.map(cell => cell.championName)).toEqual(["Sentinel", "Anti-Venom", stars === 2 ? "Doombot (Tech)" : undefined, undefined]);
  });
});

import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { analyzeWarDefenseScreenshots, prepareWarDefensePortrait } from "../services/warDefenseScreenshotService";

it("reads tightly framed mobile node numbers, including a faint silver boss badge", async () => {
  // Keep the JPEG badge regions at their original coordinates in a small, lossless fixture.
  const fixture = join(__dirname, "fixtures/war-defense-screenshots/mobile-jpeg-badges.png");
  const references = await Promise.all(["black", "white"].map(async color => {
    const image = await sharp({ create: { width: 48, height: 48, channels: 3, background: color } }).png().toBuffer();
    return prepareWarDefensePortrait(color, image);
  }));
  const result = await analyzeWarDefenseScreenshots([fixture], references);
  expect(result.nodes.filter(row => row.status !== "missing").map(row => row.node)).toEqual([1, 11, 28, 46, 49, 50]);
}, 20_000);

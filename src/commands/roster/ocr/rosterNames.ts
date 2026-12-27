import type { Champion } from "@prisma/client";
import Fuse from "fuse.js";
import sharp from "sharp";
import { RosterFeatureService } from "../../../services/roster/rosterFeatures.js";
import { isClassRecruit } from "../../../domain/champion-recruits.js";
import type { ChampionGridCell } from "./types.js";

type RosterName = Pick<Champion, "name" | "shortName" | "gameId" | "class">;
const normalize = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
let features: RosterFeatureService | undefined;

export async function matchRosterNames(
  grid: ChampionGridCell[][],
  champions: RosterName[],
  stars: number,
  image: Buffer
) {
  // My Champions prints the family name on each card. Only the class
  // icon to the right of PI distinguishes otherwise identical recruits.
  const candidates = champions.map(champion => ({
    ...champion,
    family: isClassRecruit(champion) ? normalize(champion.shortName.split("(")[0]) : undefined,
  }));
  const fuse = new Fuse(stars === 2 ? candidates : candidates.filter(c => !c.family), {
    keys: ["name", "shortName", "family"],
    threshold: 0.4,
  });
  let decoded: Awaited<ReturnType<typeof decode>> | undefined;
  for (const cell of grid.flat()) {
    if (!cell.championName) continue;
    const text = normalize(cell.championName);
    const match = candidates.find(c => c.family && (c.family === text || c.family + c.class === text))
      ?? fuse.search(cell.championName, { limit: 1 })[0]?.item;
    if (!match) continue;
    if (!match.family) {
      cell.championName = match.shortName;
      continue;
    }

    // Never use the first fuzzy hit for a class or allow an impossible rarity.
    cell.championName = undefined;
    if (stars !== 2) continue;
    if (text === match.family + match.class) {
      cell.championName = match.shortName;
      continue;
    }
    if (!cell.ratingBounds || cell.ratingBounds.length !== 4) continue;
    const [, topRight, bottomRight] = cell.ratingBounds;
    const height = bottomRight.y - topRight.y;
    if (height <= 0) continue;
    decoded ??= await decode(image);
    features ??= new RosterFeatureService();
    const iconClass = await features.identifyClassInRegion(decoded.data, { raw: decoded.info }, {
      x: Math.round(topRight.x),
      y: Math.round(topRight.y),
      width: Math.round(height * 1.5),
      height: Math.round(height),
    });
    cell.championName = candidates.find(c => c.family === match.family && c.class === iconClass)?.shortName;
  }
}

function decode(image: Buffer) {
  return sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

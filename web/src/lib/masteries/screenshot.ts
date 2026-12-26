import sharp from "sharp";
import { MASTERIES, type Mastery } from "./catalog";

// The game draws small single-digit fractions with a slashed zero. Use the
// denominator as a second check on both the tree position and the numerator.
// Strokes in a 10 by 13 pixel box, measured at 720px screen height.
const strokes = [
  "2,0 7,0 9,2 9,10 7,12 2,12 0,10 0,2 2,0|0,10 9,2",
  "2,3 5,0 5,12",
  "0,3 0,1 2,0 7,0 9,1 9,5 7,6 1,7 0,8 0,11.5 9,11.5",
  "0,3 0,1 2,0 7,0 9,2 9,4 7,6 4,6|7,6 9,8 9,10 7,12 2,12 0,11 0,9",
  "7,12 7,0 6,0 0,8 0,9 9,9",
  "9,0 0,0 0,6 1,4 7,4 9,5 9,10 7,12 2,12 0,11 0,9",
  "9,2 7,0 2,0 0,2 0,10 2,12 7,12 9,10 9,7 7,6 2,6 0,7",
  "0,0 9,0 9,1 3,12",
  "2,0 7,0 9,2 9,4 7,6 2,6 0,4 0,2 2,0|2,6 0,8 0,10 2,12 7,12 9,10 9,8 7,6",
  "0,10 2,12 7,12 9,10 9,2 7,0 2,0 0,2 0,5 2,6 7,6 9,5",
  "0,13 8,-1",
];

function template(stroke: string) {
  const values = new Float32Array(14 * 17);
  for (const path of stroke.split("|")) {
    const points = path.split(" ").map(p => p.split(",").map(Number));
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1], [endX, endY] = points[i];
      for (let step = 0; step <= 32; step++) {
        const px = x + (endX - x) * step / 32, py = y + (endY - y) * step / 32;
        for (let v = -2; v <= 14; v++) for (let u = -2; u <= 11; u++) {
          const index = (v + 2) * 14 + u + 2;
          values[index] = Math.max(values[index], 1.4 - Math.hypot(u - px, v - py));
        }
      }
    }
  }
  const mean = values.reduce((a, b) => a + b) / values.length;
  const norm = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0));
  return values.map(v => (v - mean) / norm);
}
const digits = strokes.map(template);
const slashIndex = 10;

type Frame = { rgb: Buffer; data: Buffer; width: number };

// Normalized correlation tolerates yellow, green, grey and red rank labels.
function match(frame: Frame, x: number, y: number, digit: number, radius: number, horizontal = radius) {
  let score = 0, dx = 0, dy = 0;
  const mask = digits[digit];
  const left = Math.max(-horizontal, 2 - x);
  const right = Math.min(horizontal, frame.width - 12 - x);
  for (let j = -radius; j <= radius; j++) for (let i = left; i <= right; i++) {
    let sum = 0, squares = 0, dot = 0, k = 0;
    for (let row = y + j - 2; row <= y + j + 14; row++) {
      let index = row * frame.width + x + i - 2;
      for (let col = 0; col < 14; col++) {
        const value = frame.data[index++];
        sum += value;
        squares += value * value;
        dot += mask[k++] * value;
      }
    }
    const variance = squares - sum * sum / mask.length;
    if (variance < mask.length * 10 ** 2) continue;
    const similarity = dot / Math.sqrt(variance);
    if (similarity > score) { score = similarity; dx = i; dy = j; }
  }
  return { score, dx, dy };
}

function badgePosition(frame: Frame, node: Mastery, centerY: number) {
  // Builder grid spacing and the rank badge offset relative to each icon.
  const x = Math.round(frame.width / 2 + (node.x - 8) * 63.25 + 25);
  const y = Math.round(360 + (node.y - centerY) * 46.5 + 24);
  return { x, y };
}

// On some phones the tree moves horizontally while the tabs stay centered.
// Use the shared fraction slash to align the entire grid. Searching each node
// independently over this distance could read a neighboring or locked node.
function treeOffset(frame: Frame, nodes: readonly Mastery[], centerY: number) {
  const offsets: number[] = [];
  for (const node of nodes) {
    const { x, y } = badgePosition(frame, node, centerY);
    // Same-row badges are at least 126px apart. Keep each search in its own half.
    const slash = match(frame, x - 5, y, slashIndex, 6, 63);
    if (slash.score >= 0.55) offsets.push(slash.dx);
  }
  // Keep the centered layout unless multiple labels agree on a shift.
  if (offsets.length < 2) return 0;
  offsets.sort((a, b) => a - b);
  const median = offsets[Math.floor(offsets.length / 2)];
  const aligned = offsets.filter(dx => Math.abs(dx - median) <= 6);
  return aligned.length > offsets.length / 2 ? median : 0;
}

function readFraction(frame: Frame, node: Mastery, centerY: number, offset: number) {
  const { x: center, y } = badgePosition(frame, node, centerY);
  const x = center + offset;
  if (x < 30 || x + 30 >= frame.width) return;
  const cap = match(frame, x + 7, y, node.maxRank, 10);
  if (cap.score < 0.53) return;
  const slash = match(frame, x - 5 + cap.dx, y + cap.dy, slashIndex, 2);
  if (slash.score < 0.48) return;
  const candidates = Array.from({ length: node.maxRank + 1 }, (_, rank) => ({
    rank, ...match(frame, x - 16 + cap.dx, y + cap.dy, rank, 2),
  })).sort((a, b) => b.score - a.score);
  const [best, second] = candidates;
  // Fully invested nodes display both digits in green. This also separates
  // a maxed 9 from an 8 when compression closes the lower-left gap.
  let green = 0;
  for (let v = y + cap.dy; v < y + cap.dy + 13; v++) {
    for (let u = x + cap.dx + 7; u < x + cap.dx + 17; u++) {
      const offset = (v * frame.width + u) * 3;
      const value = frame.rgb[offset + 1];
      if (value > 80 && value > frame.rgb[offset] + 30 && value > frame.rgb[offset + 2] + 25) green++;
    }
  }
  if (green >= 12 && candidates.find(candidate => candidate.rank === node.maxRank)!.score > 0.53) return node.maxRank;
  if (best.score >= 0.56 && best.score - second.score > 0.045) return best.rank;
}

const tabs = [
  { tree: "Offense", centerY: 3 },
  { tree: "Defense", centerY: 2.5 },
  { tree: "Proficiencies", centerY: 4 },
] as const;

export async function readMasteryScreenshot(input: Buffer) {
  const source = sharp(input, { limitInputPixels: 24_000_000 });
  const { width, height } = (await source.metadata()).autoOrient;
  if (width / height < 1.6 || width / height > 2.6) return null;
  const { data, info } = await source.autoOrient().resize({ height: 720 }).removeAlpha()
    .toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  // A single blue tab identifies the tree. Never guess based on rank totals.
  const active = tabs.filter((_, i) => {
    const center = Math.round(info.width / 2) + (i - 1) * 269;
    let blue = 0;
    for (let y = 100; y <= 136; y += 6) for (let x = center - 110; x <= center + 110; x += 10) {
      const offset = (y * info.width + x) * 3;
      const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]];
      if (b > 115 && b > r + 65 && g > r + 32 && b > g + 15) blue++;
    }
    return blue >= 105;
  });
  if (active.length !== 1) return null;
  const { tree, centerY } = active[0];
  const green = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < green.length; i++) green[i] = data[3 * i + 1];
  const ranks: Record<string, number> = {};
  const frame = { rgb: data, data: green, width: info.width };
  const nodes = MASTERIES.filter(node => node.tree === tree);
  const offset = treeOffset(frame, nodes, centerY);
  for (const node of nodes) {
    const rank = readFraction(frame, node, centerY, offset);
    if (rank != null) ranks[node.id] = rank;
  }
  // Ignore isolated incidental matches and leave every uncertain rank untouched.
  return Object.keys(ranks).length >= 2 ? { tree, ranks } : null;
}

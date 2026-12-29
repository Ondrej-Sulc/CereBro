import sharp from "sharp";
import { MASTERIES, type Mastery } from "./catalog";
import { DEFAULT_MASTERY_BUDGET } from "./validation";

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
  "9.4,2 8.8,1 7,0.3 2.7,0.3 0.6,1.8 0.6,10 2.4,11.5 7.7,11.5 9.4,10.4 9.4,6.6 8,5.3 2,5.3 0.6,6",
  "0,0 9,0 9,1 3,12",
  "2,0 7,0 8.5,1 9,3 8.5,5 7,6 2,6 0.5,5 0,3 0.5,1 2,0|2,6 0.5,7 0,9 0.5,11 2,12 7,12 8.5,11 9,9 8.5,7 7,6",
  "0,10 2,12 7,12 9,10 9,2 7,0 2,0 0,2 0,5 2,6 7,6 9,5",
];

function template(stroke: string, scale = 1) {
  const values = new Float32Array(14 * 17);
  for (const path of stroke.split("|")) {
    const points = path.split(" ").map(p => {
      const [x, y] = p.split(",").map(Number);
      return [(x - 4.5) * scale + 4.5, (y - 6) * scale + 6];
    });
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
const digits = strokes.map(stroke => template(stroke));
const fractionSlash = template("0,13 8,-1");
const tabDigits = strokes.map(stroke => template(stroke, 1.13));
// Put each parenthesis against the edge of its mask to exclude the number.
const opening = template("11,-2 9,-1 8.5,1 8.5,12 9,13 11,14");
const closing = template("-2,-2 0,-1 0.5,1 0.5,12 0,13 -2,14");

type Frame = { rgb: Buffer; data: Buffer; width: number };

// Normalized correlation tolerates yellow, green, grey and red rank labels.
function match(frame: Frame, x: number, y: number, mask: Float32Array, radius: number, horizontal = radius) {
  let score = 0, dx = 0, dy = 0;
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
    const slash = match(frame, x - 5, y, fractionSlash, 6, 63);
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
  const cap = match(frame, x + 7, y, digits[node.maxRank], 10);
  if (cap.score < 0.53) return;
  const slash = match(frame, x - 5 + cap.dx, y + cap.dy, fractionSlash, 2);
  if (slash.score < 0.48) return;
  const candidates = Array.from({ length: node.maxRank + 1 }, (_, rank) => ({
    rank, ...match(frame, x - 16 + cap.dx, y + cap.dy, digits[rank], 2),
  }));
  // A 6 has an opening in the upper right where an 8 has a continuous stroke.
  // Compare it to the lower stroke in the same glyph to tolerate dim labels.
  if (candidates[6]?.score >= 0.5) {
    const six = candidates[6];
    const start = (y + cap.dy + six.dy) * frame.width + x - 16 + cap.dx + six.dx;
    const rightEdge = (row: number) => {
      const i = start + row * frame.width + 8;
      return Math.max(frame.data[i], frame.data[i + 1], frame.data[i + 2]);
    };
    const upper = Math.min(rightEdge(3), rightEdge(4));
    const lower = Math.max(rightEdge(8), rightEdge(9));
    if (upper > lower * 0.7) six.score = 0;
  }
  const [best, second] = candidates.sort((a, b) => b.score - a.score);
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

// At 720p the setup controls stay on this row even when the skill tree shifts.
const expectedControlsY = 568;

function selectedBlue(r: number, g: number, b: number) {
  return b > 115 && b > r + 65 && g > r + 32 && b > g + 15;
}

function readSlot(frame: Frame, tolerance: number) {
  const search = Math.round(frame.width / 6);
  const first = match(frame, search - 5, expectedControlsY - 6, digits[1], tolerance, search - 16);
  if (first.score < 0.65) return;
  const controlsY = expectedControlsY + first.dy;
  const x = search + first.dx;
  // The compact layout adds a fourth (+) button. Verify the three numbers
  // before reading the blue fill below them, away from the gold corner.
  const pitch = [56, 66].find(step => [2, 3].every(n =>
    match(frame, x + step * (n - 1) - 5, controlsY - 6, digits[n], 3).score >= 0.48));
  if (!pitch) return;
  let slot: 1 | 2 | 3 | undefined;
  for (const n of [1, 2, 3] as const) {
    let blue = 0, grey = 0;
    for (let dx = -12; dx <= 12; dx++) {
      const i = ((controlsY + 14) * frame.width + x + (n - 1) * pitch + dx) * 3;
      const r = frame.rgb[i], g = frame.rgb[i + 1], b = frame.rgb[i + 2];
      if (selectedBlue(r, g, b)) blue++;
      if (g > 40 && g < 95 && Math.abs(r - g) < 15 && Math.abs(b - g) < 15) grey++;
    }
    if (blue >= 20) {
      if (slot) return;
      slot = n;
    } else if (grey < 20) return;
  }
  if (slot) return { slot, controlsY };
}

function readDefense(frame: Frame, controlsY: number) {
  // Find the 40px square next to the AW label. A dark background alone
  // cannot establish that the checkbox is present and unchecked.
  const at = (x: number, y: number) => frame.data[(controlsY + y) * frame.width + x];
  for (let x = Math.ceil(frame.width / 2); x < frame.width - 330; x++) {
    let border = 0;
    for (const side of [-1, 1]) for (let i = -12; i <= 12; i += 3) {
      const edge = x + side * 20;
      if (Math.max(at(edge - 1, i), at(edge, i), at(edge + 1, i)) > 35 && at(x + side * 24, i) < 30) border++;
      if (Math.max(at(x + i, side * 20), at(x + i, side * 21)) > 35 && at(x + i, side * 24) < 38) border++;
    }
    if (border < 32) continue;
    let text = 0;
    for (let dx = 28; dx < 64; dx++) for (let y = -10; y <= 10; y++) {
      if (at(x + dx, y) > 160) text++;
    }
    if (text < 40) continue;
    // A check descends from the left to a low joint and rises to the right.
    // Reject X marks and solid fills which also light up those three regions.
    let bright = 0, dark = 0, left = 0, bottom = 0, right = 0, opposite = 0;
    for (let dx = -15; dx <= 15; dx++) for (let y = -15; y <= 15; y++) {
      const g = at(x + dx, y);
      if (g >= 8 && g < 55) dark++;
      if (g < 115) continue;
      bright++;
      if (dx <= -7 && Math.abs(y) < 7) left++;
      if (dx > -9 && dx < 3 && y >= 5) bottom++;
      if (dx >= 5 && y <= -4) right++;
      if ((dx < -6 && y < -7) || (dx > 6 && y > 7)) opposite++;
    }
    if (!bright && dark > 930) return false;
    if (bright < 360 && opposite < 12 && left >= 12 && bottom >= 12 && right >= 12) return true;
  }
}

// The tab caption varies in length. Anchor on the closing parenthesis and
// require a unique opening parenthesis one or two digit cells to its left.
function readTabPoints(frame: Frame, center: number) {
  const end = match(frame, center + 67, 113, closing, 2, 53);
  if (end.score < 0.8) return;
  const right = center + 67 + end.dx, y = 113 + end.dy;
  const pitch = 13;
  const lengths = [1, 2].filter(n => match(frame, right - 16 - n * pitch, y, opening, 1, 2).score >= 0.6);
  if (lengths.length !== 1) return;
  let total = 0;
  for (let i = lengths[0]; i > 0; i--) {
    const x = right - 2 - i * pitch;
    const [best, second] = tabDigits.map((mask, digit) => ({
      digit, score: match(frame, x, y - 1, mask, 2).score,
    })).sort((a, b) => b.score - a.score);
    if (best.score < 0.68 || best.score - second.score < 0.045 || (i === 2 && !best.digit)) return;
    total = total * 10 + best.digit;
  }
  if (total <= DEFAULT_MASTERY_BUDGET) return total;
}

const tabs = [
  { tree: "Offense", centerY: 3 },
  { tree: "Defense", centerY: 2.5 },
  { tree: "Proficiencies", centerY: 4 },
] as const;

function activeTab(data: Buffer, width: number) {
  // A single blue tab identifies the tree. Never guess based on rank totals.
  const active = tabs.map((tab, i) => ({
    ...tab, center: Math.round(width / 2) + (i - 1) * 269,
  })).filter(({ center }) => {
    let blue = 0;
    for (let y = 100; y <= 136; y += 6) for (let x = center - 110; x <= center + 110; x += 10) {
      const offset = (y * width + x) * 3;
      const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]];
      if (selectedBlue(r, g, b)) blue++;
    }
    return blue >= 105;
  });
  return active.length === 1 ? active[0] : null;
}

// Some phones extend the background below the loadout bar. The game UI is
// anchored to the top, with the selected tab spanning rows 92..142 at 720p.
function contentScale(data: Buffer, width: number, center: number) {
  const rows: number[] = [];
  for (let y = 76; y <= 150; y++) {
    let blue = 0;
    for (let dx = -110; dx <= 110; dx += 5) {
      const i = (width * y + center + dx) * 3;
      if (selectedBlue(data[i], data[i + 1], data[i + 2])) blue++;
    }
    if (blue >= 30) rows.push(y);
  }
  if (rows.length < 39) return 1;
  const top = rows[0], bottom = rows[rows.length - 1] + 1;
  const scale = (top + bottom) / (92 + 143);
  if (scale < 0.9 || scale > 0.98 || Math.abs(bottom - top - 51 * scale) > 2) return 1;
  return scale;
}

export async function readMasteryScreenshot(input: Buffer) {
  const source = sharp(input, { limitInputPixels: 24_000_000 });
  const { width, height } = (await source.metadata()).autoOrient;
  if (width / height < 1.6 || width / height > 2.6) return null;
  const normalize = (image: sharp.Sharp) => image.resize({ height: 720 }).removeAlpha()
    .toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  let { data, info } = await normalize(source.clone().autoOrient());
  let tab = activeTab(data, info.width);
  if (!tab) return null;
  const scale = contentScale(data, info.width, tab.center);
  if (scale !== 1) {
    const crop = { left: 0, top: 0, width, height: Math.round(height * scale) };
    ({ data, info } = await normalize(source.autoOrient().extract(crop)));
    const aligned = activeTab(data, info.width);
    if (!aligned || aligned.tree !== tab.tree) return null;
    tab = aligned;
  }
  const { tree, centerY, center } = tab;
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
  if (Object.keys(ranks).length < 2) return null;
  const controls = readSlot(frame, scale === 1 ? 3 : 6);
  const slot = controls?.slot;
  const isDefense = readDefense(frame, expectedControlsY) ??
    (controls && controls.controlsY !== expectedControlsY ? readDefense(frame, controls.controlsY) : undefined);
  const tabPoints = readTabPoints(frame, center);
  return {
    tree, ranks,
    ...(tabPoints != null && { tabPoints }),
    ...(slot && { slot }),
    ...(isDefense != null && { isDefense }),
  };
}

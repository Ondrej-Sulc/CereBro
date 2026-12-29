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

type Frame = { rgb: Buffer; data: Buffer; width: number; originY: number };

// Normalized correlation tolerates yellow, green, grey and red rank labels.
function match(frame: Frame, x: number, y: number, mask: Float32Array, radius: number, horizontal = radius) {
  let score = 0, dx = 0, dy = 0;
  const left = Math.max(-horizontal, 2 - x);
  const top = Math.max(-radius, 2 - y);
  const bottom = Math.min(radius, frame.data.length / frame.width - 15 - y);
  const right = Math.min(horizontal, frame.width - 12 - x);
  for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) {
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
  const y = Math.round(frame.originY + 360 + (node.y - centerY) * 46.5 + 24);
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

// A tablet may give the tree its own scale and move it independently
// of the tabs. Recover the transform from the fraction slashes themselves.
function findSlashes(frame: Frame) {
  const { data, width } = frame;
  const hits: { x: number; y: number; score: number }[] = [];
  // Bound work on noisy images with thousands of high-contrast edges.
  let attempts = 0;
  for (let y = Math.max(2, frame.originY + 150); y < data.length / width - 15; y++) {
    for (let x = 2; x < width - 12; x++) {
      // Three bright samples along a diagonal with a darker flank.
      const i = y * width + x;
      if (data[i + width + 7] < 38 || data[i + width + 7] < data[i + width + 4] + 24 ||
        data[i + 6 * width + 4] < data[i + 6 * width + 1] + 24 ||
        data[i + 11 * width + 1] < data[i + 11 * width + 4] + 24) continue;
      if (++attempts > 12000) return;
      const { score } = match(frame, x, y, fractionSlash, 0);
      if (score < 0.57) continue;
      const hit = { x: x + 5, y, score };
      const near = hits.find(h => Math.abs(h.x - hit.x) < 7 && Math.abs(h.y - y) < 7);
      if (!near) hits.push(hit);
      else if (score > near.score) Object.assign(near, hit);
      if (hits.length > 40) return;
    }
  }

  return hits;
}

function locateGrid(frame: Frame, nodes: readonly Mastery[], centerY: number) {
  const hits = findSlashes(frame);
  if (!hits || hits.length < 4) return;
  // Fit a uniform scale and translation. Only accept a unique consensus
  // across multiple rows and columns. Two stray fractions cannot set a grid.
  const points = nodes.map(node => ({ x: (node.x - 8) * 63.25, y: (node.y - centerY) * 46.5 }));
  type Fit = { x: number; y: number; scale: number; count: number; error: number };
  let best: Fit | undefined, ambiguous = false;
  for (const a of hits) for (const b of hits) {
    if (b.x - a.x < 160) continue;
    for (const p of points) for (const q of points) {
      if (q.x <= p.x) continue;
      const scale = (b.x - a.x) / (q.x - p.x);
      if (scale < 0.8 || scale > 1.2 || Math.abs(b.y - a.y - (q.y - p.y) * scale) > 6) continue;
      const x = a.x - p.x * scale, y = a.y - p.y * scale;
      if (Math.abs(x - frame.width / 2 - 25 * scale) > 90) continue;
      let count = 0, error = 0, multiRow = false;
      for (const point of points) {
        const px = x + point.x * scale, py = y + point.y * scale;
        const hit = hits.find(h => Math.abs(h.x - px) <= 6 && Math.abs(h.y - py) <= 6);
        if (!hit) continue;
        count++;
        error += (hit.x - px) ** 2 + (hit.y - py) ** 2;
        if (point.y !== p.y) multiRow = true;
      }
      if (count < 4 || !multiRow || count <= hits.length / 2) continue;
      if (!best || count > best.count) {
        best = { x, y, scale, count, error };
        ambiguous = false;
      } else if (count === best.count) {
        if (Math.abs(best.x - x) > 15 || Math.abs(best.y - y) > 15 || Math.abs(best.scale - scale) > 0.04) {
          ambiguous = true;
        } else if (error < best.error) best = { x, y, scale, count, error };
      }
    }
  }
  if (!ambiguous) return best;
}

function makeFrame(rgb: Buffer, width: number, originY: number): Frame {
  const data = Buffer.alloc(rgb.length / 3);
  for (let i = 0; i < data.length; i++) data[i] = rgb[3 * i + 1];
  return { rgb, data, width, originY };
}

async function readGrid(frame: Frame, nodes: readonly Mastery[], centerY: number, controlsY?: number) {
  const decode = (grid: Frame, offset = treeOffset(grid, nodes, centerY)) => {
    const ranks: Record<string, number> = {};
    for (const node of nodes) {
      const rank = readFraction(grid, node, centerY, offset);
      if (rank != null) ranks[node.id] = rank;
    }
    return ranks;
  };
  const fit = locateGrid(frame, nodes, centerY);
  if (fit) {
    // Stay on the original sampling grid for subpixel differences.
    const width = Math.abs(fit.scale - 1) < 0.01 ? frame.width : Math.round(frame.width / fit.scale);
    const scale = width / frame.width;
    const height = frame.data.length / frame.width;
    if (width > 4096 || height * scale > 2048) return;
    const originY = Math.round(fit.y * scale - 384);
    const grid = width === frame.width ? { ...frame, originY } : makeFrame(
      await sharp(frame.rgb, { raw: { width: frame.width, height, channels: 3 } }).resize(width).raw().toBuffer(),
      width, originY,
    );
    const ranks = decode(grid, Math.round(fit.x * scale - width / 2 - 25));
    if (Object.keys(ranks).length >= 4) return ranks;
  }

  // Trees with too few visible labels to fit a scale use the tab scale.
  // Never combine ranks from different candidate alignments.
  const ranks = decode(frame);
  const gap = controlsY == null ? 0 : controlsY - frame.originY - 568;
  if (Math.abs(gap) > 20) {
    const centered = decode({ ...frame, originY: frame.originY + Math.round(gap / 2) });
    if (Object.keys(centered).length === Object.keys(ranks).length) return;
    if (Object.keys(centered).length > Object.keys(ranks).length) return centered;
  }
  return ranks;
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

function selectedBlue(r: number, g: number, b: number) {
  return b > 115 && b > r + 65 && g > r + 32 && b > g + 15;
}

function readSlot(frame: Frame, expectedControlsY: number, tolerance: number) {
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

// The setup row can move down independently of the tabs on taller screens.
// Look for the blue square first, then verify all three numbered buttons.
// Limit expensive template matching even on noisy or unrelated images.
function locateControls(frame: Frame, expectedY: number) {
  const near = readSlot(frame, expectedY, 7);
  if (near) return near;
  const height = frame.data.length / frame.width;
  const blue = (x: number, y: number) => {
    const i = (y * frame.width + x) * 3;
    return selectedBlue(frame.rgb[i], frame.rgb[i + 1], frame.rgb[i + 2]);
  };
  let attempts = 0;
  for (let y = Math.max(26, expectedY - 100); y < height - 26; y += 3) {
    for (let x = 20; x < frame.width / 3 + 132; x += 5) {
      if (!blue(x, y - 15) || !blue(x, y + 15)) continue;
      if (!blue(x - 15, y + 15) || !blue(x + 15, y + 15)) continue;
      if (blue(x, y - 27) || blue(x, y + 27)) continue;
      const row = readSlot(frame, y, 7);
      if (row) return row;
      if (++attempts >= 3) return;
      y += 12;
      break;
    }
  }
}

function readDefense(frame: Frame, controlsY: number) {
  // Find the 40px square next to the AW label. A dark background alone
  // cannot establish that the checkbox is present and unchecked.
  if (controlsY < 24 || controlsY + 24 >= frame.data.length / frame.width) return;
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
  const end = match(frame, center + 67, frame.originY + 113, closing, 2, 53);
  if (end.score < 0.8) return;
  const right = center + 67 + end.dx, y = frame.originY + 113 + end.dy;
  const pitch = 13;
  const lengths = [1, 2].filter(n => match(frame, right - 16 - n * pitch, y, opening, 1, 2).score >= 0.6);
  if (lengths.length !== 1) return;
  let total = 0;
  for (let i = lengths[0]; i > 0; i--) {
    const x = right - 2 - i * pitch;
    const candidates = tabDigits.map((mask, digit) => ({
      digit, ...match(frame, x, y - 1, mask, 2),
    })).sort((a, b) => b.score - a.score);
    // Resampling can close the gap in a 6 or 9. Compare the open side
    // with the continuous stroke on the same edge of the digit.
    const [a, b] = candidates;
    const curved = a.digit === 8 ? b : b.digit === 8 ? a : undefined;
    if (b.score >= 0.68 && curved && (curved.digit === 6 || (curved.digit === 9 && a.score - b.score < 0.045))) {
      const isSix = curved.digit === 6;
      const edge = (row: number) => {
        const i = (y - 1 + curved.dy + row) * frame.width + x + curved.dx + (isSix ? 8 : -1);
        return Math.max(...frame.data.subarray(i, i + 4));
      };
      const upper = Math.min(edge(3), edge(4));
      const lower = Math.max(edge(8), edge(9));
      const gap = isSix ? upper : lower, stroke = isSix ? lower : upper;
      if (gap < stroke * 0.72) candidates.splice(a.digit === 8 ? 0 : 1, 1);
      else if (gap > stroke * 0.88) candidates.splice(candidates.indexOf(curved), 1);
      else return;
    }
    const [best, second] = candidates;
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

// A selected tab is a blue rectangle about five times as wide as it is
// tall. Its top and bottom have solid runs even when the caption varies.
// The tabs are one pitch apart. A crop on one edge can shift the group
// by up to a quarter pitch while leaving the entire tree visible. Leave
// the middle half between each pair of candidate positions ambiguous.
function locateTab(rgb: Buffer, width: number, height: number) {
  type Band = { left: number; right: number; top: number; bottom: number; rows: number; index: number };
  const bands: Band[] = [];
  for (let y = 0; y < height / 2; y++) {
    let start = 0;
    for (let x = 0; x <= width; x++) {
      const i = (y * width + x) * 3;
      if (x < width && selectedBlue(rgb[i], rgb[i + 1], rgb[i + 2])) continue;
      const left = start, span = x - left;
      start = x + 1;
      if (span < 72 || span * 3 > width) continue;
      const position = ((left + x - width) / 2) / (span * 1.065);
      const index = Math.round(position) + 1;
      if (!tabs[index] || Math.abs(position - (index - 1)) > 0.25) continue;
      const band = bands.find(b => b.index === index && y - b.top <= span * .24 &&
        Math.abs(b.left - left) <= 4 && Math.abs(b.right - x) <= 4);
      if (band) {
        band.bottom = y + 1;
        band.rows++;
        if (span > band.right - band.left) { band.left = left; band.right = x; }
      } else {
        if (bands.length >= 100) return null;
        bands.push({ left, right: x, top: y, bottom: y + 1, rows: 1, index });
      }
    }
  }
  const found = bands.filter(b => {
    const h = b.bottom - b.top, w = b.right - b.left;
    return h >= w * .17 && h <= w * .23 && b.rows >= h * .38;
  });
  // A solid strip beside the text can itself resemble a smaller tab.
  const distinct = found.filter(b => !found.some(other => other !== b &&
    other.top <= b.top && other.bottom >= b.bottom && other.left <= b.left && other.right >= b.right));
  return distinct.length === 1 ? distinct[0] : null;
}

export async function readMasteryScreenshot(input: Buffer) {
  const source = sharp(input, { limitInputPixels: 24_000_000 });
  const { width, height } = (await source.metadata()).autoOrient;
  if (width <= height) return null;
  // Measure on a bounded preview, then sample the original once at the
  // scale of the glyph templates. Padding may be above or below the UI.
  const preview = await source.clone().autoOrient()
    .resize({ width: 2048, height: 1536, fit: "inside", withoutEnlargement: true })
    .removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const tab = locateTab(preview.data, preview.info.width, preview.info.height);
  if (!tab) return null;
  const { tree, centerY } = tabs[tab.index];
  // Rounded tab edges can move by a pixel after compression. Prefer the
  // exact full-height scale only when both the tab size and position agree.
  const measured = 253 / (tab.right - tab.left);
  const midY = (tab.top + tab.bottom) / 2;
  const full = 720 / preview.info.height;
  const fillsHeight = Math.abs(measured / full - 1) < .016 && Math.abs(midY * full - 117) <= 2;
  const scale = fillsHeight ? full : measured;
  const targetWidth = Math.round(preview.info.width * scale);
  // Bound memory when a small blue element appears in a very large image.
  if (targetWidth > 4096 || targetWidth * height / width > 2048) return null;
  const { data, info } = await source.autoOrient().resize(fillsHeight ? { height: 720 } : { width: targetWidth })
    .removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const center = Math.round((tab.left + tab.right) * scale / 2);
  const originY = fillsHeight ? 0 : Math.round(midY * scale) - 117;
  const frame = makeFrame(data, info.width, originY);
  const expectedControlsY = originY + 568;
  const controls = locateControls(frame, expectedControlsY);
  const nodes = MASTERIES.filter(node => node.tree === tree);
  const ranks = await readGrid(frame, nodes, centerY, controls?.controlsY);
  if (!ranks || Object.keys(ranks).length < 2) return null;
  const slot = controls?.slot;
  let isDefense: boolean | undefined;
  for (const dy of [0, -1, 1, -2, 2]) {
    isDefense = readDefense(frame, (controls?.controlsY ?? expectedControlsY) + dy);
    if (isDefense != null) break;
  }
  const tabPoints = readTabPoints(frame, center);
  return {
    tree, ranks,
    ...(tabPoints != null && { tabPoints }),
    ...(slot && { slot }),
    ...(isDefense != null && { isDefense }),
  };
}

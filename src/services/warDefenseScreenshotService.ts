import { dirname, join } from "node:path";
import sharp from "sharp";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { getWarMapNodeNumbers } from "../domain/war-map.js";
import { classFromPixel } from "./screenshotClassColor.js";

type Pixels = { data: Buffer; width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };
type Badge = Box & { bossOnly: boolean };
type OcrVote = { text: string; confidence: number };
type Match = { reference: string; error: number };
type Reading = {
  screenshot: number;
  badge: Box;
  node: number | null;
  ocr: OcrVote[];
  nodeReliable: boolean;
  candidates: Match[];
  reviewSuggestion?: Match;
  portrait: Box | null;
  evidence?: string;
  badgeEvidence?: string;
};

export class WarDefenseScreenshotReadError extends Error {}

const SCREEN_WIDTH = 1536;
const MAX_OCR_WIDTH = 2560;
const allowedNodes = new Set(getWarMapNodeNumbers("STANDARD"));
const bossNode = Math.max(...allowedNodes);
const badgeOcrModes = [PSM.SINGLE_WORD, PSM.SINGLE_LINE] as const;
const RELIABLE_OCR_CONFIDENCE = 55;
const MAX_PORTRAIT_MATCH_ERROR = 38;
const MIN_PORTRAIT_MATCH_LEAD = 6;
// Allow extra candidate shapes in each view and overlapping views in a batch.
const MAX_BADGES_PER_SCREENSHOT = allowedNodes.size * 2;
const MAX_OCR_CALLS_PER_BATCH = allowedNodes.size * 6 * badgeOcrModes.length;
const roundScore = (score: number) => Number(score.toFixed(2));

async function loadRgb(input: string | Buffer, width?: number, flatten = false): Promise<Pixels> {
  const image = sharp(input, { limitInputPixels: 24_000_000 }).autoOrient().toColourspace("srgb");
  if (width) image.resize({ width, kernel: "cubic" });
  if (flatten) image.flatten({ background: "black" });
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function findBadges(image: Pixels): Badge[] {
  const { data, width, height } = image;
  const dark = new Uint8Array(width * height);
  for (let pixel = 0; pixel < dark.length; pixel++) {
    const offset = pixel * 3;
    dark[pixel] = Number(Math.max(data[offset], data[offset + 1], data[offset + 2]) < 48);
  }

  const queue = new Int32Array(dark.length);
  const badges: Badge[] = [];
  for (let seed = 0; seed < dark.length; seed++) {
    if (!dark[seed]) continue;
    let tail = 0;
    const enqueue = (pixel: number) => {
      if (!dark[pixel]) return;
      dark[pixel] = 0;
      queue[tail++] = pixel;
    };
    enqueue(seed);
    let left = width, right = 0, top = height, bottom = 0;
    for (let head = 0; head < tail; head++) {
      const pixel = queue[head];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x > 0) enqueue(pixel - 1);
      if (x < width - 1) enqueue(pixel + 1);
      if (y > 0) enqueue(pixel - width);
      if (y < height - 1) enqueue(pixel + width);
    }

    const w = right - left + 1;
    const h = bottom - top + 1;
    // At full phone zoom the boss marker can be 82 by 48 after resizing.
    if (w < 20 || w > 90 || h < 12 || h > 52 || w / h < 1.47 || w / h > 2) continue;
    if (tail < w * h * 0.49 || left < 4 || top < 4 || right + 4 >= width || bottom + 4 >= height) continue;

    let ink = 0;
    for (let y = top + 2; y <= bottom - 2; y++) {
      for (let x = left + 4; x <= right - 4; x++) {
        const offset = (y * width + x) * 3;
        if (data[offset] + data[offset + 1] + data[offset + 2] > 330) ink++;
      }
    }
    if (ink < 4 || ink > w * h * 0.32) continue;

    const box = { x: left, y: top, width: w, height: h };
    const rim = classifyBadgeRim(image, box);
    if (rim && (ink >= 6 || rim === "faintSilver")) badges.push({ ...box, bossOnly: rim === "faintSilver" });
  }
  return badges.sort((a, b) => a.y - b.y || a.x - b.x);
}

function classifyBadgeRim(image: Pixels, { x, y, width: w, height: h }: Box) {
  const centerX = x + Math.round(w * 0.32);
  const centerWidth = x + Math.round(w * 0.68) - centerX;
  const centerY = y + Math.round(h * 0.25);
  const centerHeight = y + Math.round(h * 0.75) - centerY;
  const strips = [
    { x: centerX, y: y - 4, width: centerWidth, height: 6 },
    { x: centerX, y: y + h - 2, width: centerWidth, height: 6 },
    { x: x - 4, y: centerY, width: 6, height: centerHeight },
    { x: x + w - 2, y: centerY, width: 6, height: centerHeight },
  ];
  const colors = strips.map(strip => {
    let orange = 0, silver = 0, blueSilver = 0;
    for (let sy = strip.y; sy < strip.y + strip.height; sy++) {
      for (let sx = strip.x; sx < strip.x + strip.width; sx++) {
        const offset = (sy * image.width + sx) * 3;
        const r = image.data[offset], g = image.data[offset + 1], b = image.data[offset + 2];
        if (r > 128 && g > 59 && r > g * 1.17 && g > b * 1.19 && r - b > 40) orange++;
        if (r > 115 && Math.abs(r - g) < 26 && Math.abs(r - b) < 28) silver++;
        // The boss outline can be cool silver (e.g. #9396b9) even after resizing.
        else if (r > 115 && Math.abs(r - g) < 10 && b > r && b - r <= 48) blueSilver++;
      }
    }
    const pixels = strip.width * strip.height;
    return { orange: orange / pixels, silver: silver / pixels, bossSilver: (silver + blueSilver) / pixels };
  });
  const [upper, lower, left, right] = colors;
  const orange = upper.orange + lower.orange + left.orange + right.orange;
  const silver = upper.silver + lower.silver + left.silver + right.silver;
  // Ordinary badges can lose a rim edge in bright lava.
  if ((Math.min(upper.orange, lower.orange) >= 0.02 && Math.min(left.orange, right.orange) >= 0.06 && orange >= 0.5)
    || (Math.min(left.orange, right.orange) >= 0.35 && orange >= 0.9)
    || (Math.min(upper.silver, lower.silver) >= 0.13 && Math.min(left.silver, right.silver) >= 0.08 && silver >= 0.8)) {
    return "standard";
  }
  // Only accept faint or blue-tinted rims with a confident OCR reading of the boss number.
  const vertical = upper.bossSilver + lower.bossSilver;
  if (Math.min(left.bossSilver, right.bossSilver) >= 0.06 && vertical >= 0.06
    && vertical + left.bossSilver + right.bossSilver >= 0.24) {
    return "faintSilver";
  }
  return null;
}

async function badgeForOcr(image: Pixels, box: Box, wider: boolean): Promise<Buffer> {
  const scale = image.width / SCREEN_WIDTH;
  const insetX = box.width * (wider ? 0.065 : 0.132);
  const insetY = box.height * (wider ? 0.075 : 0.15);
  const left = Math.round((box.x + insetX) * scale), top = Math.round((box.y + insetY) * scale);
  const right = Math.round((box.x + box.width - insetX) * scale);
  const bottom = Math.round((box.y + box.height - insetY) * scale);
  const width = right - left, height = bottom - top;
  const ink = [];
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const offset = (y * image.width + x) * 3;
      const { data } = image;
      ink.push(Math.min(data[offset], data[offset + 1], data[offset + 2]));
    }
  }
  const sorted = ink.slice().sort((a, b) => a - b);
  const peak = Math.max(70, sorted[Math.round((sorted.length - 1) * 0.98)]);
  const gray = Buffer.from(ink.map(value => {
    const light = (value - peak * 0.28) / (peak * 0.68);
    return Math.round(255 * (1 - Math.max(0, Math.min(1, light))));
  }));
  const border = { top: 22, bottom: 22, left: 22, right: 22, background: "white" };
  return sharp(gray, { raw: { width, height, channels: 1 } })
    .resize({ height: 95, kernel: "cubic" })
    .extend(border)
    .png()
    .toBuffer();
}

async function recognizeBadge(worker: Worker, image: Pixels, box: Box, wider: boolean) {
  const crop = await badgeForOcr(image, box, wider);
  const ocr: OcrVote[] = [];
  for (const mode of badgeOcrModes) {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(crop);
    ocr.push({ text: data.text.trim(), confidence: data.confidence });
  }
  return ocr;
}

function chooseNode(ocr: OcrVote[], bossOnly: boolean) {
  const votes = new Map<number, { confidence: number; count: number }>();
  for (const { text, confidence } of ocr) {
    if (!/^\d{1,2}$/.test(text)) continue;
    const node = Number(text);
    if (!allowedNodes.has(node) || (bossOnly && node !== bossNode)) continue;
    const previous = votes.get(node);
    votes.set(node, { confidence: Math.max(previous?.confidence ?? 0, confidence), count: (previous?.count ?? 0) + 1 });
  }
  const candidates = Array.from(votes, ([node, { confidence, count }]) => ({
    node, confidence, count, score: confidence + Math.min(20, (count - 1) * 10),
  })).filter(candidate => bossOnly ? candidate.confidence >= RELIABLE_OCR_CONFIDENCE : candidate.confidence >= 12 || candidate.count >= 2)
    .sort((a, b) => b.score - a.score);
  const [best, ...alternatives] = candidates;
  const runnerUp = alternatives[0];
  if (!best || (runnerUp && best.score - runnerUp.score < 12)) return { node: null, nodeReliable: false };
  const confidentAlternative = alternatives.some(candidate => candidate.confidence >= RELIABLE_OCR_CONFIDENCE);
  return { node: best.node, nodeReliable: best.confidence >= RELIABLE_OCR_CONFIDENCE && !confidentAlternative };
}

async function readBadge(worker: Worker, image: Pixels, ocrImage: Pixels, badge: Badge, reserveRetry: () => boolean) {
  const ocr = await recognizeBadge(worker, ocrImage, badge, false);
  let choice = chooseNode(ocr, badge.bossOnly);
  // A single digit can be the visible part of a two-digit badge.
  if ((!choice.nodeReliable || (choice.node !== null && choice.node < 10)) && reserveRetry()) {
    ocr.push(...await recognizeBadge(worker, ocrImage, badge, true));
    choice = chooseNode(ocr, badge.bossOnly);
  }
  if (choice.node === null && image !== ocrImage && reserveRetry()) {
    ocr.push(...await recognizeBadge(worker, image, badge, false));
    choice = chooseNode(ocr, badge.bossOnly);
  }
  return { ...choice, ocr };
}

// Take samples from the interior of the art to reduce interference from the
// frame, rating, stars, and overlays in the corners of the card.
const samplePoints = Array.from({ length: 225 }, (_, index) => ({
  x: 0.18 + (index % 15) * 0.64 / 14,
  y: 0.16 + Math.floor(index / 15) * 0.73 / 14,
}));

function sampleArt(image: Pixels, box: Box): Float32Array {
  const colors = new Float32Array(samplePoints.length * 3);
  samplePoints.forEach((point, index) => {
    const x = box.x + point.x * box.width, y = box.y + point.y * box.height;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const a = (y0 * image.width + x0) * 3, b = a + image.width * 3;
    for (let channel = 0; channel < 3; channel++) {
      const c0 = image.data[a + channel] * (1 - fx) + image.data[a + 3 + channel] * fx;
      const c1 = image.data[b + channel] * (1 - fx) + image.data[b + 3 + channel] * fx;
      colors[index * 3 + channel] = c0 * (1 - fy) + c1 * fy;
    }
  });
  return colors;
}

function mapScale(badges: Badge[]) {
  // All nodes in a screenshot share one zoom. Combine the two dimensions
  // and use the median so a clipped rim doesn't move an individual crop.
  const scales = badges.map(badge => (badge.width + badge.height * 1.75) / (2 * 24)).sort((a, b) => a - b);
  const middle = Math.floor(scales.length / 2);
  const scale = (scales[middle] + scales[scales.length - 1 - middle]) / 2;
  // At minimum zoom JPEG compression can shrink a 24px badge by a pixel.
  return Math.max(1, scale);
}

function portraitForBadge(image: Pixels, badge: Box, scale: number): { bounds: Box; variations: Box[] } | null {
  const centerX = badge.x + badge.width / 2, centerY = badge.y + badge.height / 2;
  const bounds = {
    x: centerX - 9 * scale,
    y: centerY - 106.5 * scale,
    width: 40.5 * scale,
    height: 40.5 * scale,
  };
  if (bounds.x < 0 || bounds.x + bounds.width >= image.width || bounds.y < 0
    || bounds.y + bounds.height >= image.height) return null;

  // Fixed HUD regions on the sample layout can cover some or all of a portrait.
  const covered = samplePoints.filter(point => {
    const x = bounds.x + point.x * bounds.width, y = bounds.y + point.y * bounds.height;
    return y <= 66 || y >= image.height - 64
      || (x >= 599 && x <= 937 && y >= 79 && y <= 198)
      || (x >= 1216 && x <= 1456 && y >= 97 && y <= 222);
  });
  if (covered.length > samplePoints.length * 0.26) return null;

  const variations = [];
  for (const dx of [-10.5, -9.5, -8.5, -7.5]) {
    for (const dy of [-108.5, -107.5, -106.5, -105.5, -104.5]) {
      for (const size of [39.5, 40.5, 41.5]) {
        variations.push({ x: centerX + dx * scale, y: centerY + dy * scale, width: size * scale, height: size * scale });
      }
    }
  }
  return { bounds, variations };
}

export type WarDefensePortraitReference = { reference: string; colors: Float32Array; championClass?: string };
export async function prepareWarDefensePortrait(reference: string, input: string | Buffer): Promise<WarDefensePortraitReference> {
  const image = await loadRgb(input, undefined, true);
  const colors = sampleArt(image, { x: 0, y: 0, width: image.width - 1, height: image.height - 1 });
  return { reference, colors };
}

function rankPortraits(image: Pixels, variations: Box[], references: WarDefensePortraitReference[]): Match[] {
  const samples = variations.map(box => sampleArt(image, box));
  return references.map(({ reference, colors }) => {
    let best = Infinity;
    for (const sample of samples) {
      let total = 0;
      for (let i = 0; i < sample.length; i += 3) {
        const red = sample[i] - colors[i];
        const green = sample[i + 1] - colors[i + 1];
        const blue = sample[i + 2] - colors[i + 2];
        // Cap the error contributed by a pixel to tolerate small overlays and effects.
        total += Math.min(red * red + green * green + blue * blue, 3 * 70 ** 2);
      }
      best = Math.min(best, total);
    }
    return { reference, error: roundScore(Math.sqrt(best / colors.length)) };
  }).sort((a, b) => a.error - b.error).slice(0, 3);
}

// The class glyph sits next to the power rating, just below the portrait.
// Only break close ties for manual review. Keep the original ranking for confidence and duplicate checks.
function suggestByClass(image: Pixels, { x, y, width }: Box, candidates: Match[], references: WarDefensePortraitReference[]) {
  const [first, second] = candidates;
  if (!second || second.error - first.error >= MIN_PORTRAIT_MATCH_LEAD) return;
  const left = Math.round(x + width * 0.89), right = Math.round(x + width * 1.1);
  const top = Math.round(y + width * 1.29), bottom = Math.round(y + width * 1.52);
  if (right > image.width || bottom > image.height) return;
  const votes = new Map<string, number>();
  for (let sy = top; sy < bottom; sy++) {
    for (let sx = left; sx < right; sx++) {
      const offset = (sy * image.width + sx) * 3;
      const name = classFromPixel(image.data[offset], image.data[offset + 1], image.data[offset + 2]);
      if (name) votes.set(name, (votes.get(name) ?? 0) + 1);
    }
  }
  const [best, runnerUp] = [...votes].sort((a, b) => b[1] - a[1]);
  if (!best || best[1] < (right - left) * (bottom - top) * 0.2 || best[1] <= (runnerUp?.[1] ?? 0) * 3) return;
  return candidates.find(candidate => candidate.error - first.error < MIN_PORTRAIT_MATCH_LEAD
    && references.find(ref => ref.reference === candidate.reference)?.championClass === best[0]);
}

function mergeReadings(readings: Reading[]) {
  return Array.from(allowedNodes, node => {
    const sources = readings.filter(reading => reading.node === node);
    const withPortrait = sources.filter(reading => reading.candidates.length >= 2);
    const confirmed = withPortrait.filter(reading => reading.nodeReliable);
    const ranked = (confirmed.length ? confirmed : withPortrait)
      .sort((a, b) => a.candidates[0].error - b.candidates[0].error);
    const reliable = ranked.filter(({ candidates: [first, second] }) =>
      first.error <= MAX_PORTRAIT_MATCH_ERROR && second.error - first.error >= MIN_PORTRAIT_MATCH_LEAD,
    );
    const best = reliable[0] ?? ranked[0];
    const candidate = best?.reviewSuggestion ?? best?.candidates[0] ?? null;
    const conflict = reliable.some(reading => reading.candidates[0].reference !== candidate?.reference);
    const status = !sources.length ? "missing" : reliable.length && !conflict ? "matched" : "review";
    const corroborated = reliable.filter(({ candidates }) => candidates[0].reference === candidate?.reference).length >= 2;
    const source = best ?? sources.find(reading => reading.nodeReliable) ?? sources[0];
    const clearBadge = corroborated || source?.nodeReliable;
    return {
      node,
      status,
      nodeNeedsReview: !clearBadge,
      candidate,
      screenshot: source?.screenshot ?? null,
      sightings: sources.length,
      ...(source?.evidence && { evidence: source.evidence }),
      ...(source?.badgeEvidence && { badgeEvidence: source.badgeEvidence }),
    };
  });
}

async function cropEvidence(image: Pixels, bounds: Box) {
  const patch = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
    .extract({
      left: Math.floor(bounds.x),
      top: Math.floor(bounds.y),
      width: Math.floor(bounds.width),
      height: Math.floor(bounds.height),
    })
    .webp({ quality: 85 })
    .toBuffer();
  return `data:image/webp;base64,${patch.toString("base64")}`;
}

function cropBadgeEvidence(image: Pixels, badge: Box) {
  const scale = image.width / SCREEN_WIDTH;
  const padding = 3;
  return cropEvidence(image, {
    x: (badge.x - padding) * scale,
    y: (badge.y - padding) * scale,
    width: (badge.width + 2 * padding) * scale,
    height: (badge.height + 2 * padding) * scale,
  });
}

async function loadWarScreenshot(input: string | Buffer) {
  const metadata = await sharp(input, { limitInputPixels: 24_000_000 }).metadata();
  const image = await loadRgb(input, SCREEN_WIDTH);
  const ocrWidth = Math.min(metadata.autoOrient?.width ?? metadata.width ?? SCREEN_WIDTH, MAX_OCR_WIDTH);
  // Keep the map geometry stable while reading digits with the source's extra pixels.
  const ocrImage = ocrWidth > SCREEN_WIDTH ? await loadRgb(input, ocrWidth) : image;
  return { image, ocrImage };
}

function unreadableScreenshot(index: number, cause: unknown): never {
  throw new WarDefenseScreenshotReadError(
    `Screenshot ${index + 1} could not be decoded. Try uploading the original image.`, { cause },
  );
}

/** Analyze screenshots from one battlegroup on the standard war map. */
export async function analyzeWarDefenseScreenshots(
  inputs: readonly (string | Buffer)[],
  references: WarDefensePortraitReference[],
  { includeEvidence = false }: { includeEvidence?: boolean } = {},
) {
  if (references.length < 2) throw new Error("Too few champion portraits to compare.");
  const screenshots: { input: string | Buffer; index: number; badges: Badge[] }[] = [];
  let remainingOcrCalls = MAX_OCR_CALLS_PER_BATCH;
  // Count every initial read before permitting retries. Keep only the badge locations between passes.
  for (const [index, input] of inputs.entries()) {
    const image = await loadRgb(input, SCREEN_WIDTH).catch(cause => unreadableScreenshot(index, cause));
    const badges = findBadges(image);
    if (badges.length > MAX_BADGES_PER_SCREENSHOT) {
      throw new WarDefenseScreenshotReadError(`Screenshot ${index + 1} has too many node markers. Use a closer view of the war map.`);
    }
    remainingOcrCalls -= badges.length * badgeOcrModes.length;
    if (remainingOcrCalls < 0) {
      throw new WarDefenseScreenshotReadError("This batch has too many node markers. Scan fewer screenshots at a time.");
    }
    if (badges.length) screenshots.push({ input, index, badges });
  }

  const reserveRetry = () => {
    if (remainingOcrCalls < badgeOcrModes.length) return false;
    remainingOcrCalls -= badgeOcrModes.length;
    return true;
  };
  const readings: Reading[] = [];
  let worker: Worker | undefined;
  try {
    for (const { input, index, badges } of screenshots) {
      const { image, ocrImage } = await loadWarScreenshot(input).catch(cause => unreadableScreenshot(index, cause));
      if (!worker) {
        const { langPath: legacyLanguagePath }: { langPath: string } = require("@tesseract.js-data/eng");
        const langPath = join(dirname(legacyLanguagePath), "4.0.0_best_int");
        worker = await createWorker("eng", OEM.LSTM_ONLY, { langPath, cacheMethod: "none" });
        await worker.setParameters({ tessedit_char_whitelist: "0123456789", user_defined_dpi: "70" });
      }
      const scale = mapScale(badges);
      for (const badge of badges) {
        const { node, nodeReliable, ocr } = await readBadge(worker, image, ocrImage, badge, reserveRetry);
        const portrait = node === null ? null : portraitForBadge(image, badge, scale);
        const candidates = portrait ? rankPortraits(image, portrait.variations, references) : [];
        const reviewSuggestion = portrait ? suggestByClass(image, portrait.bounds, candidates, references) : undefined;
        const [evidence, badgeEvidence] = includeEvidence && node !== null ? await Promise.all([
          portrait ? cropEvidence(image, portrait.bounds) : undefined,
          cropBadgeEvidence(ocrImage, badge),
        ]) : [];
        readings.push({ screenshot: index + 1, badge, node, nodeReliable, ocr, candidates, reviewSuggestion,
          portrait: portrait?.bounds ?? null, evidence, badgeEvidence });
      }
    }
  } finally {
    await worker?.terminate();
  }
  return { nodes: mergeReadings(readings), readings };
}

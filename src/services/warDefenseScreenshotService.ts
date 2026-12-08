import { dirname, join } from "node:path";
import sharp from "sharp";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { getWarMapNodeNumbers } from "../domain/war-map.js";

type Pixels = { data: Buffer; width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };
type Match = { reference: string; error: number };
type Reading = {
  screenshot: number;
  badge: Box;
  node: number | null;
  ocr: { text: string; confidence: number }[];
  candidates: Match[];
  portrait: Box | null;
  evidence?: string;
};

export class WarDefenseScreenshotReadError extends Error {}

const SCREEN_WIDTH = 1536;
const allowedNodes = new Set(getWarMapNodeNumbers("STANDARD"));
const badgeOcrModes = [PSM.SINGLE_WORD, PSM.SINGLE_LINE] as const;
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

function findBadges(image: Pixels): Box[] {
  const { data, width, height } = image;
  const dark = new Uint8Array(width * height);
  for (let pixel = 0; pixel < dark.length; pixel++) {
    const offset = pixel * 3;
    dark[pixel] = Number(Math.max(data[offset], data[offset + 1], data[offset + 2]) < 48);
  }

  const queue = new Int32Array(dark.length);
  const badges: Box[] = [];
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
    if (w < 20 || w > 52 || h < 12 || h > 32 || w / h < 1.47 || w / h > 1.99) continue;
    if (tail < w * h * 0.49 || left < 4 || top < 4 || right + 4 >= width || bottom + 4 >= height) continue;

    let ink = 0;
    for (let y = top + 2; y <= bottom - 2; y++) {
      for (let x = left + 4; x <= right - 4; x++) {
        const offset = (y * width + x) * 3;
        if (data[offset] + data[offset + 1] + data[offset + 2] > 330) ink++;
      }
    }
    if (ink < 6 || ink > w * h * 0.32) continue;

    const box = { x: left, y: top, width: w, height: h };
    if (hasBadgeRim(image, box)) badges.push(box);
  }
  return badges.sort((a, b) => a.y - b.y || a.x - b.x);
}

function hasBadgeRim(image: Pixels, { x, y, width: w, height: h }: Box): boolean {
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
    let orange = 0, silver = 0;
    for (let sy = strip.y; sy < strip.y + strip.height; sy++) {
      for (let sx = strip.x; sx < strip.x + strip.width; sx++) {
        const offset = (sy * image.width + sx) * 3;
        const r = image.data[offset], g = image.data[offset + 1], b = image.data[offset + 2];
        if (r > 128 && g > 59 && r > g * 1.17 && g > b * 1.19 && r - b > 40) orange++;
        if (r > 115 && Math.abs(r - g) < 26 && Math.abs(r - b) < 28) silver++;
      }
    }
    const pixels = strip.width * strip.height;
    return { orange: orange / pixels, silver: silver / pixels };
  });
  const [upper, lower, left, right] = colors;
  const orange = upper.orange + lower.orange + left.orange + right.orange;
  const silver = upper.silver + lower.silver + left.silver + right.silver;
  // The boss badge has a silver rim. Other badges can lose a rim edge in bright lava.
  return (Math.min(upper.orange, lower.orange) >= 0.02 && Math.min(left.orange, right.orange) >= 0.06 && orange >= 0.5)
    || (Math.min(left.orange, right.orange) >= 0.35 && orange >= 0.9)
    || (Math.min(upper.silver, lower.silver) >= 0.13 && Math.min(left.silver, right.silver) >= 0.08 && silver >= 0.8);
}

async function badgeForOcr(image: Pixels, box: Box): Promise<Buffer> {
  const insetX = Math.round(box.width * 0.132), insetY = Math.round(box.height * 0.15);
  const width = box.width - 2 * insetX, height = box.height - 2 * insetY;
  const ink = [];
  for (let y = box.y + insetY; y < box.y + insetY + height; y++) {
    for (let x = box.x + insetX; x < box.x + insetX + width; x++) {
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

async function readBadge(worker: Worker, image: Pixels, box: Box) {
  const crop = await badgeForOcr(image, box);
  const ocr: Reading["ocr"] = [];
  for (const mode of badgeOcrModes) {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(crop);
    ocr.push({ text: data.text.trim(), confidence: data.confidence });
  }
  const [word, line] = ocr;
  const number = ({ text }: typeof word) => /^\d{1,2}$/.test(text) && allowedNodes.has(Number(text))
    ? Number(text) : null;
  const node = line.confidence >= 70 && line.confidence > word.confidence + 10
    ? number(line) ?? number(word)
    : number(word) ?? (line.confidence >= 70 ? number(line) : null);
  return { node, ocr };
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

function portraitForBadge(image: Pixels, badge: Box): { bounds: Box; variations: Box[] } | null {
  const scale = badge.width >= 32 ? (badge.width + badge.height * 1.75) / 47.1 : 1;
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

export type WarDefensePortraitReference = { reference: string; colors: Float32Array };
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

function mergeReadings(readings: Reading[]) {
  return Array.from(allowedNodes, node => {
    const sources = readings.filter(reading => reading.node === node);
    const ranked = sources.filter(reading => reading.candidates.length >= 2)
      .sort((a, b) => a.candidates[0].error - b.candidates[0].error);
    const reliable = ranked.filter(({ candidates: [first, second] }) => first.error <= 35 && second.error - first.error >= 8);
    const best = reliable[0] ?? ranked[0];
    const candidate = best?.candidates[0] ?? null;
    const conflict = reliable.some(reading => reading.candidates[0].reference !== candidate?.reference);
    const status = !sources.length ? "missing" : reliable.length && !conflict ? "matched" : "review";
    const corroborated = reliable.filter(({ candidates }) => candidates[0].reference === candidate?.reference).length >= 2;
    const clearBadge = corroborated || ranked.some(({ candidates, ocr }) => {
      if (candidates[0].reference !== candidate?.reference) return false;
      const votes = ocr.filter(read => Number(read.text) === node);
      return votes.length === ocr.length || (votes.some(read => read.confidence >= 55)
        && !ocr.some(read => allowedNodes.has(Number(read.text)) && Number(read.text) !== node && read.confidence >= 70));
    });
    return {
      node,
      status,
      nodeNeedsReview: !clearBadge,
      candidate,
      screenshot: best?.screenshot ?? null,
      sightings: sources.length,
      ...(best?.evidence && { evidence: best.evidence }),
    };
  });
}

async function cropEvidence(image: Pixels, portrait: Box) {
  const patch = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
    .extract({
      left: Math.floor(portrait.x),
      top: Math.floor(portrait.y),
      width: Math.floor(portrait.width),
      height: Math.floor(portrait.height),
    })
    .webp({ quality: 85 })
    .toBuffer();
  return `data:image/webp;base64,${patch.toString("base64")}`;
}

/** Analyze screenshots from one battlegroup on the standard war map. */
export async function analyzeWarDefenseScreenshots(
  inputs: readonly (string | Buffer)[],
  references: WarDefensePortraitReference[],
  { includeEvidence = false }: { includeEvidence?: boolean } = {},
) {
  if (references.length < 2) throw new Error("Too few champion portraits to compare.");
  let worker: Worker | undefined;
  let ocrCalls = 0;
  const readings: Reading[] = [];
  try {
    for (const [index, input] of inputs.entries()) {
      const image = await loadRgb(input, SCREEN_WIDTH).catch(cause => {
        throw new WarDefenseScreenshotReadError(
          `Screenshot ${index + 1} could not be decoded. Try uploading the original image.`, { cause },
        );
      });
      const badges = findBadges(image);
      if (badges.length > MAX_BADGES_PER_SCREENSHOT) {
        throw new WarDefenseScreenshotReadError(`Screenshot ${index + 1} has too many node markers. Use a closer view of the war map.`);
      }
      ocrCalls += badges.length * badgeOcrModes.length;
      if (ocrCalls > MAX_OCR_CALLS_PER_BATCH) {
        throw new WarDefenseScreenshotReadError("This batch has too many node markers. Scan fewer screenshots at a time.");
      }
      if (!badges.length) continue;

      if (!worker) {
        const { langPath: legacyLanguagePath }: { langPath: string } = require("@tesseract.js-data/eng");
        const langPath = join(dirname(legacyLanguagePath), "4.0.0_best_int");
        worker = await createWorker("eng", OEM.LSTM_ONLY, { langPath, cacheMethod: "none" });
        await worker.setParameters({ tessedit_char_whitelist: "0123456789", user_defined_dpi: "70" });
      }
      for (const badge of badges) {
        const { node, ocr } = await readBadge(worker, image, badge);
        const portrait = node === null ? null : portraitForBadge(image, badge);
        const candidates = portrait ? rankPortraits(image, portrait.variations, references) : [];
        const evidence = includeEvidence && portrait ? await cropEvidence(image, portrait.bounds) : undefined;
        readings.push({ screenshot: index + 1, badge, node, ocr, candidates, portrait: portrait?.bounds ?? null, evidence });
      }
    }
  } finally {
    await worker?.terminate();
  }
  return { nodes: mergeReadings(readings), readings };
}

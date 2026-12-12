import { join } from "node:path";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { analyzeWarDefenseScreenshots, prepareWarDefensePortrait } from "../services/warDefenseScreenshotService";

const { createWorker } = vi.hoisted(() => ({ createWorker: vi.fn() }));
vi.mock("tesseract.js", async importOriginal => {
  const actual = await importOriginal<typeof import("tesseract.js")>();
  return { ...actual, createWorker: createWorker.mockImplementation(actual.createWorker) };
});

function prepareReferences(colors = ["black", "white"]) {
  return Promise.all(colors.map(async color => {
    const image = await sharp({ create: { width: 48, height: 48, channels: 3, background: color } }).png().toBuffer();
    return prepareWarDefensePortrait(color, image);
  }));
}

function screenshotWithBadges(count: number, y = 240, classColor?: string) {
  const badges = Array.from({ length: count }, (_, index) => {
    const x = 40 + index * 48;
    return `<rect x="${x}" y="${y}" width="32" height="20" fill="#141414" stroke="#dc8214" stroke-width="2"/>
      <rect x="${x + 14}" y="${y + 7}" width="5" height="5" fill="white"/>`;
  }).join("");
  const image = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="512">
    <rect width="1536" height="512" fill="#555"/>${badges}
    ${classColor ? `<rect x="90" y="${y - 69}" width="12" height="12" fill="${classColor}"/>` : ""}</svg>`);
  return sharp(image).png().toBuffer();
}

it("reads tightly framed mobile node numbers, including a faint silver boss badge", async () => {
  // Keep the JPEG badge regions at their original coordinates in a small, lossless fixture.
  const fixture = join(__dirname, "fixtures/war-defense-screenshots/mobile-jpeg-badges.png");
  const result = await analyzeWarDefenseScreenshots([fixture], await prepareReferences());
  expect(result.nodes.filter(row => row.status !== "missing").map(row => row.node)).toEqual([1, 11, 28, 46, 49, 50]);
}, 20_000);

// Three boss badges from separate battlegroups, spaced apart at their original phone scale.
const blueSilverBadges = join(__dirname, "fixtures/war-defense-screenshots/blue-silver-boss-badges.png");

it("reads each blue-tinted silver boss badge with real OCR", async () => {
  const { readings } = await analyzeWarDefenseScreenshots([blueSilverBadges], await prepareReferences());
  expect(readings.map(row => [row.node, row.nodeReliable])).toEqual([[50, true], [50, true], [50, true]]);
}, 20_000);

it.each([["49", 90], ["50", 30]] as const)("rejects an unsupported boss reading of %s at confidence %i", async (text, confidence) => {
  const recognize = vi.fn().mockResolvedValue({ data: { text, confidence } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });
  const { readings } = await analyzeWarDefenseScreenshots([blueSilverBadges], await prepareReferences());
  expect(readings.map(row => row.node)).toEqual([null, null, null]);
});

async function scanPhoneBadges(width: number, heights: number[], node: string) {
  const recognize = vi.fn().mockResolvedValue({ data: { text: node, confidence: 90 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });
  const rim = node === "50" ? "#bbb" : "#dc8214";
  const badges = heights.map((height, index) => {
    const x = 200 + index * 100;
    return `<rect x="${x}" y="${420 - Math.floor(height / 2) - 1}" width="${width + 2}" height="${height + 2}"
      fill="#111" stroke="${rim}" stroke-width="2"/>
      <rect x="${x + width / 2 - 2}" y="418" width="5" height="5" fill="white"/>`;
  });
  const image = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="710">
    <rect width="1536" height="710" fill="#555"/>${badges.join("")}
  </svg>`)).png().toBuffer();
  return analyzeWarDefenseScreenshots([image], await prepareReferences(), { includeEvidence: true });
}

// Dimensions and offsets measured on the phone map, normalized to 1536px wide.
it.each([
  [26, 15, 96, 45, "1"],
  [30, 17, 107, 50, "49"],
  [82, 48, 295, 139, "50"],
] as const)("aligns the portrait with a %i by %i badge", async (width, height, offset, size, node) => {
  const { readings } = await scanPhoneBadges(width, [height], node);

  expect(readings).toHaveLength(1);
  expect(readings[0].node).toBe(Number(node));
  const portrait = readings[0].portrait!;
  expect(Math.abs(portrait.width - size)).toBeLessThan(size * 0.04);
  expect(Math.abs(portrait.y + portrait.height / 2 - (420 - offset))).toBeLessThan(size * 0.07);
  expect(readings[0].evidence).toBeTruthy();
});

it("uses the same zoom for a clipped badge and its intact neighbors", async () => {
  const { readings } = await scanPhoneBadges(26, [15, 13, 15], "4");
  expect(readings.map(row => row.badge.height)).toEqual([15, 15, 13]);
  for (const row of readings) expect(row.portrait?.width).toBeCloseTo(44, 0);
});

it.each([
  ["#313131", "#2a2a2a", "matched"],
  ["#313131", "#2d2d2d", "review"],
  ["#2e2e2e", "#242424", "review"],
])("rates portrait %s against %s as %s", async (first, second, status) => {
  const recognize = vi.fn().mockResolvedValue({ data: { text: "10", confidence: 90 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });

  const result = await analyzeWarDefenseScreenshots([await screenshotWithBadges(1)], await prepareReferences([first, second]));

  expect(result.nodes.find(row => row.node === 10)).toMatchObject({ status, candidate: { reference: first } });
});

it.each([
  ["#ffda00", "#2d2d2d", "#2d2d2d", "review"],
  ["#555555", "#2d2d2d", "#313131", "review"],
  ["#ffda00", "#222222", "#313131", "matched"],
])("uses a clear class icon (%s) only to suggest a close match (%s)", async (color, second, expected, status) => {
  const recognize = vi.fn().mockResolvedValue({ data: { text: "50", confidence: 90 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });
  const [first, runnerUp] = await prepareReferences(["#313131", second]);
  const { nodes } = await analyzeWarDefenseScreenshots([await screenshotWithBadges(1, 240, color)], [
    { ...first, championClass: "MYSTIC" }, { ...runnerUp, championClass: "MUTANT" },
  ]);
  expect(nodes.find(row => row.node === 50)).toMatchObject({ status, candidate: { reference: expected } });
});

it("keeps the node badge and its source when the portrait is behind the HUD", async () => {
  const recognize = vi.fn().mockResolvedValue({ data: { text: "10", confidence: 90 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });
  const inputs = await Promise.all([screenshotWithBadges(0), screenshotWithBadges(1, 100)]);
  const result = await analyzeWarDefenseScreenshots(inputs, await prepareReferences(), { includeEvidence: true });

  const node = result.nodes.find(row => row.node === 10);
  expect(node).toMatchObject({ screenshot: 2, candidate: null });
  expect(node?.badgeEvidence).toMatch(/^data:image\/webp;base64,/);
  expect(node?.evidence).toBeUndefined();
});

it("flags the winning number when another reading is confident, even below the runner-up", async () => {
  const recognize = vi.fn()
    .mockResolvedValueOnce({ data: { text: "10", confidence: 90 } })
    .mockResolvedValueOnce({ data: { text: "30", confidence: 60 } })
    .mockResolvedValue({ data: { text: "20", confidence: 54 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });

  const result = await analyzeWarDefenseScreenshots([await screenshotWithBadges(1)], await prepareReferences());

  expect(result.readings).toMatchObject([{ node: 10, nodeReliable: false }]);
  expect(result.nodes.find(row => row.node === 10)?.nodeNeedsReview).toBe(true);
});

it("reads every badge when the initial reads alone fill the OCR budget", async () => {
  const recognize = vi.fn().mockResolvedValue({ data: { text: "1", confidence: 90 } });
  createWorker.mockResolvedValueOnce({ setParameters: vi.fn(), recognize, terminate: vi.fn() });
  const screenshot = await screenshotWithBadges(30);

  const result = await analyzeWarDefenseScreenshots(Array.from({ length: 10 }, () => screenshot), await prepareReferences());

  expect(result.readings).toHaveLength(300);
  expect(recognize).toHaveBeenCalledTimes(600);
}, 20_000);

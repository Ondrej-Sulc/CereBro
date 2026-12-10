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

function screenshotWithBadges(count: number, y = 240) {
  const badges = Array.from({ length: count }, (_, index) => {
    const x = 40 + index * 48;
    return `<rect x="${x}" y="${y}" width="32" height="20" fill="#141414" stroke="#dc8214" stroke-width="2"/>
      <rect x="${x + 14}" y="${y + 7}" width="5" height="5" fill="white"/>`;
  }).join("");
  const image = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="512">
    <rect width="1536" height="512" fill="#555"/>${badges}</svg>`);
  return sharp(image).png().toBuffer();
}

it("reads tightly framed mobile node numbers, including a faint silver boss badge", async () => {
  // Keep the JPEG badge regions at their original coordinates in a small, lossless fixture.
  const fixture = join(__dirname, "fixtures/war-defense-screenshots/mobile-jpeg-badges.png");
  const result = await analyzeWarDefenseScreenshots([fixture], await prepareReferences());
  expect(result.nodes.filter(row => row.status !== "missing").map(row => row.node)).toEqual([1, 11, 28, 46, 49, 50]);
}, 20_000);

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

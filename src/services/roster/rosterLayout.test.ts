import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import expectations from '../../tests/fixtures/roster-expectations.json';
import { describe, expect, it } from 'vitest';
import { alignCardFrames, RosterLayoutService } from './rosterLayout.js';

describe('Battlegrounds card alignment', () => {
  const image = { width: 320, height: 300 };
  const cell = (x: number) => ({
    bounds: { x, y: 20, width: 200, height: 250 },
    piBounds: { x: x + 40, y: 232, width: 90, height: 22 },
    powerRating: 45000,
  });

  function frame(left: number, right: number, brightness = 180) {
    const data = Buffer.alloc(image.width * image.height * 4);
    for (let y = 40; y < 260; y++) {
      data.fill(brightness, (y * image.width + left) * 4, (y * image.width + right) * 4);
    }
    return data;
  }

  it.each([-20, -5, 5, 20])('recovers a %ipx offset without rewriting OCR data', offset => {
    const card = cell(60 + offset);
    const original = structuredClone(card);
    alignCardFrames([card], frame(58, 258), image);
    expect(card).toEqual({ ...original, bounds: { ...original.bounds, x: 60 } });
  });

  it('keeps the estimate for jitter, weak contrast, a single edge or incompatible spacing', () => {
    for (const data of [frame(58, 258), frame(47, 247, 25), frame(47, 320), frame(47, 260)]) {
      const card = cell(61);
      alignCardFrames([card], data, image);
      expect(card).toEqual(cell(61));
    }
  });
});

function detection(description: string, x: number, y: number, width: number, height = 23) {
  return {
    description,
    boundingPoly: {
      vertices: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }],
    },
  };
}

function rankAndSignature(x: number, signature: string) {
  return [
    detection('Rank', x, 984, 52, 20),
    detection('3', x + 59, 984, 14, 20),
    detection('Sig.', x + 80, 984, 37, 20),
    detection(signature, x + 127, 984, 47, 20),
  ];
}

describe('RosterLayoutService', () => {
  it('accepts 2-star PI below 301 without anchoring to signature levels', async () => {
    const image = await sharp({ create: { width: 2000, height: 922, channels: 3, background: '#222' } }).png().toBuffer();
    const detections = [
      detection('combined OCR text', 0, 0, 2000),
      ...[194, 205, 270, 300].flatMap((pi, i) => [
        detection('Rank', 167 + i * 160, 260, 38, 13),
        detection('1', 208 + i * 160, 260, 9, 13),
        detection('Sig.', 225 + i * 160, 260, 24, 13),
        detection('200', 255 + i * 160, 260, 34, 13),
        detection(String(pi), 190 + i * 160, 280, 44, 16),
      ]),
      detection('215', 1000, 280, 44, 16),
    ];
    const { grid, avgColDist } = await new RosterLayoutService().estimateGridFromBG(detections, image);
    expect(avgColDist).toBe(160);
    expect(grid.map(cell => cell.powerRating)).toEqual([194, 205, 270, 300]);
    expect(grid.map(cell => cell.rank)).toEqual([1, 1, 1, 1]);
  });

  it.each([true, false])('ignores background text and deck counters before measuring columns (footer visible: %s)', async footer => {
    const image = await sharp({ create: { width: 2000, height: 922, channels: 3, background: '#222' } }).png().toBuffer();
    const ratings = ['53576', '53356', '53331', '53306', '52926', '52867'];
    const detections = [
      detection('combined OCR text', 0, 0, 2000),
      ...ratings.map((pi, i) => detection(pi, 190 + i * 160, 280, 72, 16)),
      detection('411', 763, 789, 46, 120),
      ...(footer ? [detection('DRAFTED', 240, 786, 110, 20), detection('276488', 154, 817, 190, 25)] : []),
    ];

    const { grid, avgColDist } = await new RosterLayoutService().estimateGridFromBG(detections, image);
    expect(avgColDist).toBe(160);
    expect(grid.map(cell => cell.powerRating)).toEqual(ratings.map(Number));
  });

  it('keeps expected card ratings without using deck counters or clocks as grid anchors', async () => {
    const layout = new RosterLayoutService();
    for (const [file, cards] of Object.entries(expectations)) {
      const image = await readFile(`src/tests/fixtures/roster-images/${file}`);
      const hash = createHash('md5').update(image).digest('hex');
      const detections = JSON.parse(await readFile(`src/tests/fixtures/roster-ocr/${hash}.json`, 'utf8'));
      const { grid } = await layout.estimateGridFromBG(detections, image);
      expect.soft(grid.map(cell => cell.powerRating).sort(), file).toEqual(cards.map(card => card.pi).sort());
    }
  });

  it.each([0, 15])('recovers joined power ratings with a %ipx left shift', async offset => {
    const image = await sharp({ create: { width: 2796, height: 1290, channels: 3, background: '#222' } }).png().toBuffer();
    const detections = [
      detection('combined OCR text', 0, 0, 2796),
      detection('43550', 1955, 728, 102),
      detection('43332', 2179, 730, 104),
      detection('42900', 2403, 729, 103),
      ...rankAndSignature(1924, '20'),
      ...rankAndSignature(2147, '100'),
      ...rankAndSignature(2372, '20'),
      detection('4174841646', 1955 - offset, 1010, 329 + offset),
      detection('41634', 2403, 1010, 103),
    ];

    const { grid } = await new RosterLayoutService().estimateGridFromBG(detections, image);

    expect(grid.slice(3).map(cell => [cell.powerRating, cell.rank, cell.sigLevel])).toEqual([
      [41748, 3, 20],
      [41646, 3, 100],
      [41634, 3, 20],
    ]);
  });
});

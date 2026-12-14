import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import expectations from '../../tests/fixtures/roster-expectations.json';
import { describe, expect, it } from 'vitest';
import { RosterLayoutService } from './rosterLayout.js';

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

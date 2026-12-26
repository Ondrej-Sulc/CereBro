import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getAssetsPath } from '../../utils/assets.js';
import { CONFIG } from './rosterConfig.js';
import { RawImageOptions, RosterFeatureService } from './rosterFeatures.js';
import { GridCell } from './types.js';

const imageWidth = 260;
const imageHeight = 300;
const cellBounds = { x: 0, y: 0, width: 220, height: 270 };

async function buildRawImageWithAscensionDigit(digit?: string, customDigitMarkup?: string): Promise<{
  rawImage: Buffer;
  rawOpts: RawImageOptions;
  cell: GridCell;
}> {
  const left = Math.round(cellBounds.x + cellBounds.width * CONFIG.ASCENSION_ICON_RATIO.x);
  const top = Math.round(cellBounds.y + cellBounds.height * CONFIG.ASCENSION_ICON_RATIO.y);
  const width = Math.round(cellBounds.width * CONFIG.ASCENSION_ICON_RATIO.width);
  const height = Math.round(cellBounds.height * CONFIG.ASCENSION_ICON_RATIO.height);

  const overlays: sharp.OverlayOptions[] = [];
  if (digit) {
    const digitMarkup = customDigitMarkup ?? (digit === '1'
      ? '<rect x="14" y="5" width="3" height="16" rx="1" fill="#f4f3ee"/>'
      : `<text x="15" y="21" text-anchor="middle" font-family="Arial, sans-serif" font-size="21" font-weight="700" fill="#f4f3ee">${digit}</text>`);

    overlays.push({
      left,
      top,
      input: Buffer.from(`
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
          <rect width="100%" height="100%" fill="#282828"/>
          <polygon points="0,8 9,5 15,13 9,22 0,19 5,14" fill="#d6a331"/>
          <polygon points="${width},8 ${width - 9},5 ${width - 15},13 ${width - 9},22 ${width},19 ${width - 5},14" fill="#d6a331"/>
          <circle cx="15" cy="14" r="11" fill="#5a240f" stroke="#d6a331" stroke-width="2"/>
          ${digitMarkup}
        </svg>
      `),
    });
  }

  const { data, info } = await sharp({
    create: {
      width: imageWidth,
      height: imageHeight,
      channels: 4,
      background: { r: 30, g: 30, b: 30, alpha: 1 },
    },
  })
    .composite(overlays)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    rawImage: data,
    rawOpts: { raw: { width: info.width, height: info.height, channels: 4 } },
    cell: { bounds: cellBounds, stars: 7 },
  };
}

it('packages the Superior icon as PNG for both roster recognition and the public URLs', async () => {
  const root = path.dirname(getAssetsPath());
  for (const dir of ['assets/icons', 'web/public/assets/icons', 'web/public/icons']) {
    const file = path.join(root, dir, 'Superior.png');
    expect((await sharp(file).metadata()).format, dir).toBe('png');
  }
});

it('loads every class before the first classification using the exact packaged filenames', async () => {
  const filenames = await fs.readdir(getAssetsPath('icons'));
  const reads = vi.spyOn(fs, 'readFile');
  try {
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit();
    const service = new RosterFeatureService();
    await service.identifyClass(rawImage, rawOpts, cell);
    for (const name of ['COSMIC', 'TECH', 'MUTANT', 'SKILL', 'SCIENCE', 'MYSTIC', 'SUPERIOR'] as const) {
      expect(service.getClassIcon(name), name).toHaveLength(32 * 32 * 4);
    }
    for (const [file] of reads.mock.calls) {
      if (path.dirname(String(file)) === getAssetsPath('icons')) {
        expect(filenames).toContain(path.basename(String(file)));
      }
    }
  } finally {
    reads.mockRestore();
  }
});

describe('RosterFeatureService ascension detection', () => {
  it.each([
    { format: 'PNG', digit: [
      [103, 137, 136, 133, 84], [54, 67, 76, 181, 226], [28, 39, 41, 156, 232],
      [60, 179, 183, 225, 154], [33, 43, 46, 159, 240], [162, 216, 219, 240, 219],
    ] },
    { format: 'JPEG', digit: [
      [98, 144, 132, 126, 85], [53, 69, 74, 179, 222], [30, 47, 41, 158, 221],
      [64, 160, 194, 220, 156], [40, 42, 43, 157, 227], [151, 217, 214, 235, 219],
    ] },
  ])('reads A3 when the top bar is dim on a six-column deck ($format)', async ({ digit }) => {
    // Green channel of the 5 x 6 numeral on a 148px card. The top bar
    // disappears at the usual brightness threshold on this scrolled row.
    const bounds = { x: 0, y: 0, width: 148, height: 185 };
    const raw = { width: 148, height: 185, channels: 4 as const };
    const data = Buffer.alloc(raw.width * raw.height * 4);
    for (let y = 0; y < 19; y++) {
      for (let x = 0; x < 24; x++) {
        const green = digit[y - 7]?.[x - 9] ?? 28;
        const offset = ((155 + y) * raw.width + 115 + x) * 4;
        data.set(x < 5 || x > 18 ? [215, 164, 48, 255] : [green, green, green, 255], offset);
      }
    }
    const service = new RosterFeatureService();
    expect(await service.identifyAscension(data, { raw }, { bounds, stars: 7 }))
      .toEqual({ isAscended: true, ascensionLevel: 3 });
  });

  it('returns no ascension when the badge is absent', async () => {
    const service = new RosterFeatureService();
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit();

    await expect(service.identifyAscension(rawImage, rawOpts, cell)).resolves.toEqual({
      isAscended: false,
      ascensionLevel: 0,
    });
  });

  it('keeps level 1 for a 7-star ascension badge with a 1 digit', async () => {
    const service = new RosterFeatureService();
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit('1');

    await expect(service.identifyAscension(rawImage, rawOpts, cell)).resolves.toEqual({
      isAscended: true,
      ascensionLevel: 1,
    });
  });

  it.each([2, 3, 4, 5, 6])('reads A%i from a full-size 7-star badge', async level => {
    const service = new RosterFeatureService();
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit(String(level));

    await expect(service.identifyAscension(rawImage, rawOpts, cell)).resolves.toEqual({
      isAscended: true,
      ascensionLevel: level,
    });
  });

  it.each([
    // Transcribed green-channel masks from the compressed BG upload. Even
    // when the bars bleed together, the lower bend runs in opposite directions.
    { level: 2, rows: ['######', '.....#', '...###', '.####.', '##....', '######', '.#####'] },
    { level: 3, rows: ['######', '....##', '.#####', '.#####', '....##', '..####', '#####.'] },
    { level: 3, rows: ['#..#.', '#####', '....#', '##.##', '#####', '....#', '#####', '####.'] },
    // Synthetic phone-size glyphs for levels absent in the upload.
    { level: 4, rows: ['#..##', '#..##', '#..##', '#####', '...##', '...##', '...##'] },
    { level: 5, rows: ['#####', '##...', '##...', '####.', '...##', '...##', '####.'] },
    { level: 6, rows: ['.###.', '##...', '##...', '####.', '##..#', '##..#', '.###.'] },
  ])('distinguishes a small A$level badge by its lower stroke', async ({ level, rows }) => {
    const glyph = rows.map((row, y) => [...row].map((pixel, x) => pixel === '#'
      ? `<rect x="${x + 12}" y="${y + 10}" width="1" height="1" fill="#f4f3ee"/>`
      : '').join('')).join('');
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit(String(level), glyph);
    const service = new RosterFeatureService();
    await expect(service.identifyAscension(rawImage, rawOpts, cell)).resolves.toEqual({
      isAscended: true, ascensionLevel: level,
    });
  });

  it('keeps ascended lower rarities at level 1', async () => {
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit('3');
    const service = new RosterFeatureService();
    await expect(service.identifyAscension(rawImage, rawOpts, { ...cell, stars: 6 })).resolves.toEqual({
      isAscended: true, ascensionLevel: 1,
    });
  });

  it.each([
    { badge: 'a separate bright fragment', rimConnection: '' },
    { badge: 'a bright fragment and a dim connection to the rim', rimConnection: '<rect x="13" y="2" width="1" height="8" fill="#d6a331"/>' },
  ])('reads A2 from a badge with $badge', async ({ rimConnection }) => {
    const service = new RosterFeatureService();
    const { rawImage, rawOpts, cell } = await buildRawImageWithAscensionDigit('2', `
      ${rimConnection}
      <path d="M9 10H16V13H14V15H12V16H16V17H9V15H10V14H12V13H14V11H9Z" fill="#f4f3ee"/>
      <rect x="17" y="10" width="1" height="7" fill="#f4f3ee"/>
    `);

    await expect(service.identifyAscension(rawImage, rawOpts, cell)).resolves.toEqual({
      isAscended: true,
      ascensionLevel: 2,
    });
  });

  it.each([1, 2])('reads A%i from a compressed screenshot badge', async level => {
    const service = new RosterFeatureService();
    const bounds = { x: 0, y: 0, width: 200, height: 250 };
    const badge = await sharp('src/tests/fixtures/roster-images/compressed-ascension-badges.png')
      .extract({ left: (level - 1) * 32, top: 0, width: 32, height: 25 }).png().toBuffer();
    const { data, info } = await sharp({
      create: { width: 220, height: 260, channels: 4, background: '#222' },
    }).composite([{ input: badge, left: 156, top: 210 }]).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

    await expect(service.identifyAscension(data, { raw: { width: info.width, height: info.height, channels: 4 } }, {
      bounds, stars: 7,
    })).resolves.toEqual({ isAscended: true, ascensionLevel: level });
  });

  it.each([
    { source: 'phone', champion: 'Peni Parker', offset: 0, level: 2 },
    { source: 'phone', champion: 'Patriot', offset: 33, level: 2 },
    { source: 'phone', champion: 'Moondragon', offset: 66, level: 1 },
    { source: 'tablet', champion: 'Peni Parker', offset: 99, level: 2 },
    { source: 'tablet', champion: 'Patriot', offset: 132, level: 2 },
  ])('reads $champion as A$level from a small $source badge', async ({ source, offset, level }) => {
    const service = new RosterFeatureService();
    const bounds = {
      x: 0,
      y: 0,
      width: source === 'phone' ? 181 : 206,
      height: source === 'phone' ? 230 : 250,
    };
    const { x, y, width, height } = CONFIG.ASCENSION_ICON_RATIO;
    const badge = await sharp('src/tests/fixtures/roster-images/small-ascension-badges.png')
      .extract({ left: offset, top: 0, width: Math.round(bounds.width * width), height: Math.round(bounds.height * height) })
      .png().toBuffer();
    const { data, info } = await sharp({
      create: { width: 220, height: 260, channels: 4, background: '#222' },
    }).composite([{ input: badge, left: Math.round(bounds.width * x), top: Math.round(bounds.height * y) }])
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });

    await expect(service.identifyAscension(data, { raw: { width: info.width, height: info.height, channels: 4 } }, {
      bounds, stars: 7,
    })).resolves.toEqual({ isAscended: true, ascensionLevel: level });
  });
});

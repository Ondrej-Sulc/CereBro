import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { WarMapType } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { warNodesData, warNodesDataBig } from '../data/war-planning/nodes-data';
import { MapImageService } from '../services/mapImageService';
import { createMapImageFixture } from './fixtures/mapImage';

const maps = [
    { name: 'Big Thing', type: WarMapType.BIG_THING, nodes: warNodesDataBig, width: 700, height: 740 },
    { name: 'standard', type: WarMapType.STANDARD, nodes: warNodesData, width: 1330, height: 1305 },
];

beforeEach(() => {
    // Entropy and network are boundaries; exercise the actual SVG and PNG renderer.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network access'); }));
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

async function saveArtifact(name: string, png: Buffer) {
    const directory = process.env.MAP_IMAGE_ARTIFACT_DIR;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, `${name}.png`), png);
}

async function pixels(png: Buffer) {
    return sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
}

function colorBounds(
    image: Awaited<ReturnType<typeof pixels>>,
    color: readonly number[],
    fromX: number,
) {
    let count = 0, top = Infinity, bottom = -Infinity;
    for (let y = 0; y < image.info.height; y++) {
        for (let x = fromX; x < image.info.width; x++) {
            const offset = (y * image.info.width + x) * image.info.channels;
            if (image.data[offset] === color[0] && image.data[offset + 1] === color[1] && image.data[offset + 2] === color[2]) {
                count++;
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        }
    }
    return { count, top, bottom };
}

describe('war map path glows', () => {
    it('keeps the standard overview blur work local to each line', () => {
        const width = 2080, height = 1305;
        const svg = MapImageService['buildSvg'](width, height, 735, 1165, warNodesData, new Map(), new Map());
        const lines = [...svg.matchAll(/<line [^>]*filter="url\(#(path-glow-\d+)\)"/g)];
        const filters = [...svg.matchAll(/<filter id="(path-glow-\d+)" [^>]*width="(\d+)" height="(\d+)"/g)];

        expect(lines.length).toBeGreaterThan(0);
        expect(filters.map(match => match[1])).toEqual(lines.map(match => match[1]));
        // Check the region budget directly so the test is independent of CPU speed.
        const area = filters.reduce((sum, [, , w, h]) => sum + Number(w) * Number(h), 0);
        expect(area).toBeLessThan(width * height);
    });

    it('matches full-canvas glows for overlapping, axis-aligned, long diagonal and clipped paths', async () => {
        // Use a cropped viewport here since generateMapImage always pads the outermost nodes.
        const nodes = [
            { id: 1, x: 25.75, y: 62.5, paths: [2, 3] },
            { id: 2, x: 738.25, y: 62.5, paths: [1] },
            { id: 3, x: 25.75, y: 292.75, paths: [] },
            { id: 4, x: 794.25, y: 301.25, paths: [5] },
            { id: 5, x: 7.25, y: 5.75, paths: [] },
            { id: 6, x: 156.5, y: 62.5, paths: [7] },
            { id: 7, x: 805, y: 62.5, paths: [] },
            { id: 8, x: 428.5, y: -50, paths: [9] },
            { id: 9, x: 428.5, y: 350, paths: [] },
            { id: 10, x: -55.5, y: 310.5, paths: [11] },
            { id: 11, x: 850, y: -32.25, paths: [] },
        ].map(node => ({ ...node, isPortal: true }));
        const svg = MapImageService['buildSvg'](800, 320, 0, 0, nodes, new Map(), new Map(), undefined, 0, '#ff34a8');
        const reference = svg.replace(/filter="url\(#path-glow-\d+\)"/g, 'filter="url(#reference)"')
            .replace('<defs>', `<defs>
                <filter id="reference" filterUnits="userSpaceOnUse" x="0" y="0" width="800" height="320">
                    <feGaussianBlur stdDeviation="2" result="blur" />
                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>`);
        expect(reference.match(/url\(#reference\)/g)).toHaveLength(6);
        const render = (source: string) => sharp(Buffer.from(source)).raw().toBuffer();
        const actual = await render(svg);
        expect(actual.equals(await render(reference))).toBe(true);
    }, 30_000);
});

describe('war map PNG export', () => {
    it.each(maps)('shows all ten $name defense assignments with complete player rows and portraits', async map => {
        const fixture = await createMapImageFixture();
        const png = await MapImageService.generateMapImage(
            map.type, map.nodes, fixture.assignments, fixture.imageCache, fixture.legend,
        );
        await saveArtifact(`${map.type.toLowerCase().replace('_', '-')}-ten-defenders`, png);
        const image = await pixels(png);
        expect(image.info.width).toBe(map.width + 750);
        if (map.type === WarMapType.STANDARD) expect(image.info.height).toBe(map.height);

        let lastRowBottom = 0;
        for (const [index, color] of fixture.portraitColors.entries()) {
            const portrait = colorBounds(image, color, map.width);
            expect(portrait.count, `Player ${index + 1} defender portrait is visible`).toBeGreaterThan(1200);
            const playerColor = fixture.legend[index].color.match(/[0-9a-f]{2}/gi)!.map(hex => parseInt(hex, 16));
            const row = colorBounds(image, playerColor, map.width);
            expect(row.bottom - row.top, `Player ${index + 1} row is not clipped`).toBeGreaterThanOrEqual(70);
            lastRowBottom = Math.max(lastRowBottom, row.bottom);
        }
        expect(image.info.height - lastRowBottom, 'bottom padding below the last player row').toBeGreaterThan(20);
        expect(fetch).not.toHaveBeenCalled();
    }, 120_000);

    it.each([1, 10, 11])('keeps %i banned-champion portraits fully visible below the player rows', async bannedCount => {
        const fixture = await createMapImageFixture(bannedCount);
        const png = await MapImageService.generateMapImage(
            WarMapType.BIG_THING, warNodesDataBig, fixture.assignments, fixture.imageCache,
            fixture.legend, undefined, fixture.bannedChampions,
        );
        await saveArtifact(`big-thing-${bannedCount}-bans`, png);
        const image = await pixels(png);
        const lastPlayer = colorBounds(image, fixture.portraitColors[9], 0);
        let lastBannedBottom = 0;
        for (const [index, color] of fixture.bannedColors.entries()) {
            const banned = colorBounds(image, color, 0);
            expect(banned.count, `Banned champion ${index + 1} portrait is visible`).toBeGreaterThan(2000);
            expect(banned.bottom - banned.top, 'the full banned portrait height is visible').toBeGreaterThanOrEqual(50);
            expect(banned.top, 'bans appear below the last player').toBeGreaterThan(lastPlayer.bottom);
            lastBannedBottom = Math.max(lastBannedBottom, banned.bottom);
        }
        expect(image.info.height - lastBannedBottom, 'bottom padding below wrapped bans').toBeGreaterThan(20);
        expect(fetch).not.toHaveBeenCalled();
    }, 30_000);

    it.each(maps)('preserves $name map-only output for an absent or empty legend', async map => {
        const fixture = await createMapImageFixture();
        const mapOnly = await MapImageService.generateMapImage(
            map.type, map.nodes, fixture.assignments, fixture.imageCache,
        );
        const emptyLegend = await MapImageService.generateMapImage(
            map.type, map.nodes, fixture.assignments, fixture.imageCache, [], undefined, [],
        );
        await saveArtifact(`${map.type.toLowerCase().replace('_', '-')}-empty-legend`, emptyLegend);
        expect(emptyLegend).toEqual(mapOnly);
        expect(await sharp(emptyLegend).metadata()).toMatchObject({ width: map.width, height: map.height });
        expect(fetch).not.toHaveBeenCalled();
    }, 120_000);

    it.each(maps)('shows all ten players in the default $name attack legend with no bans', async map => {
        const fixture = await createMapImageFixture();
        const legend = fixture.legend.map(item => ({ ...item, variant: undefined, pathLabel: 'P1' }));
        const png = await MapImageService.generateMapImage(
            map.type, map.nodes, fixture.assignments, fixture.imageCache, legend, undefined, [],
        );
        await saveArtifact(`${map.type.toLowerCase().replace('_', '-')}-attack-legend`, png);
        const image = await pixels(png);
        for (const [index, color] of fixture.portraitColors.entries()) {
            expect(colorBounds(image, color, map.width).count, `Player ${index + 1} attacker portrait is visible`)
                .toBeGreaterThan(1200);
        }
        if (map.type === WarMapType.STANDARD) expect(image.info.height).toBe(map.height);
        expect(fetch).not.toHaveBeenCalled();
    }, 120_000);
});

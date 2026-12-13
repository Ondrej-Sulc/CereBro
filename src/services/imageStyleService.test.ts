import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { expect, it, vi } from 'vitest';
import { downloadImage } from '../commands/roster/ocr/imageUtils';

vi.mock('../commands/roster/ocr/imageUtils', () => ({ downloadImage: vi.fn() }));
vi.mock('./loggerService', () => ({ default: { error: vi.fn() } }));

it('styles and reuses help images without writing to the application directory', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cerebro-style-test-'));
  const mkdir = fs.mkdir.bind(fs);
  const attempted: string[] = [];
  vi.spyOn(os, 'tmpdir').mockReturnValue(tmp);
  vi.spyOn(fs, 'mkdir').mockImplementation(async (dir, options) => {
    attempted.push(String(dir));
    if (!String(dir).startsWith(tmp + path.sep)) {
      throw Object.assign(new Error('Read-only application directory'), { code: 'EACCES' });
    }
    return mkdir(dir, options);
  });
  try {
    const { getStyledImagePath } = await import('./imageStyleService');
    expect(attempted).toEqual([]);
    const url = 'https://example.test/help.jpg';
    const input = await sharp({ create: { width: 96, height: 80, channels: 3, background: 'blue' } }).jpeg().toBuffer();
    vi.mocked(downloadImage).mockResolvedValue(input);
    const result = await getStyledImagePath(url);
    expect(result).toBeTruthy();
    expect(path.dirname(result!)).toBe(path.join(tmp, 'cerebro', 'styled-images'));
    expect(path.extname(result!)).toBe('.png');
    expect(await sharp(result!).metadata()).toMatchObject({ format: 'png', width: 134, height: 118 });
    expect(await getStyledImagePath(url)).toBe(result);
    expect(downloadImage).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

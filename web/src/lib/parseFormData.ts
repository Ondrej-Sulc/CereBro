import type { NextRequest } from 'next/server';
import busboy from 'busboy';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import logger from "@/lib/logger";

interface ParsedFormData {
  fields: Record<string, string>;
  tempFilePath: string | null;
}

export class InvalidUploadForm extends Error {}

export async function cleanupUpload(tempFilePath: string | null) {
  if (!tempFilePath) return;
  try {
    await fs.promises.rm(tempFilePath, { force: true });
  } catch {
    logger.warn("Could not clean up temporary video file");
  }
}

export async function parseFormData(req: NextRequest): Promise<ParsedFormData> {
  const fields: Record<string, string> = Object.create(null);
  let tempFilePath: string | null = null;
  let invalidFile = false;
  let write: Promise<void> | undefined;
  try {
    if (!req.body) throw new InvalidUploadForm();
    const parser = busboy({ headers: { 'content-type': req.headers.get('content-type') ?? '' } });
    parser.on('file', (field, file, { filename }) => {
      if (field !== 'videoFile' || tempFilePath || !filename) {
        invalidFile = true;
        file.resume();
        return;
      }
      const extension = path.extname(filename);
      const suffix = /^\.[a-z0-9]{1,10}$/i.test(extension) ? extension : '';
      tempFilePath = path.join(os.tmpdir(), crypto.randomBytes(16).toString('hex') + suffix);
      write = pipeline(file, fs.createWriteStream(tempFilePath));
      // A file write can fail before the request stream has finished.
      void write.catch(() => parser.destroy(new Error("Upload write failed")));
    });
    parser.on('field', (name, value, info) => {
      if (info.valueTruncated) invalidFile = true;
      fields[name] = value;
    });
    await pipeline(Readable.fromWeb(req.body as unknown as NodeReadableStream<Uint8Array>), parser);
    await write;
    if (invalidFile) throw new InvalidUploadForm();
    return { fields, tempFilePath };
  } catch {
    await write?.catch(() => {});
    await cleanupUpload(tempFilePath);
    const length = Number(req.headers.get('content-length'));
    logger.warn({ contentLength: Number.isSafeInteger(length) && length > 0 ? length : undefined }, "Invalid video upload form");
    throw new InvalidUploadForm("Invalid video upload form");
  }
}

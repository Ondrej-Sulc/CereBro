import type { Champion } from "@prisma/client";
import { getChampionImageUrl } from "../../utils/championHelper";
import { generateChampionThumbnail } from "./thumbnail";

const TTL_MS = 60_000;
const MAX_ENTRIES = 16;
const MAX_BYTES = 8 * 1024 * 1024;
const thumbnails = new Map<string, { png: Buffer; expiresAt: number; bytes: number }>();
let cachedBytes = 0;

export async function getChampionViewThumbnail(
  champion: Pick<Champion, "name" | "class" | "images">,
  view: string
): Promise<Buffer> {
  // Only the artwork is shared. Page content, emoji and attachments belong to each reply.
  const options = {
    championName: champion.name.toUpperCase(),
    championClass: champion.class,
    secondaryImageUrl: getChampionImageUrl(champion.images, "full", "secondary"),
    primaryImageUrl: getChampionImageUrl(champion.images, "full", "primary"),
    subcommand: view,
    width: 800,
    height: 300,
  };
  const key = JSON.stringify(options);
  const cached = thumbnails.get(key);
  if (cached && cached.expiresAt > performance.now()) return Buffer.from(cached.png);

  // Keep requests independent: failed or aborted renders never enter the cache.
  const png = await generateChampionThumbnail(options);
  const bytes = png.length + key.length * 2;
  if (bytes > MAX_BYTES) return png;

  const now = performance.now();
  // Another request may have finished rendering the same key while we waited.
  const existing = thumbnails.get(key);
  if (existing && existing.expiresAt > now) return png;

  // Insertion order is also expiry order. Hits don't extend the lifetime of stale art.
  for (const [oldKey, entry] of thumbnails) {
    if (
      entry.expiresAt > now &&
      thumbnails.size < MAX_ENTRIES &&
      cachedBytes + bytes <= MAX_BYTES
    ) break;
    thumbnails.delete(oldKey);
    cachedBytes -= entry.bytes;
  }
  thumbnails.set(key, { png: Buffer.from(png), expiresAt: now + TTL_MS, bytes });
  cachedBytes += bytes;
  return png;
}

import { buildTimestampedUrl } from "../parseTimestamps";
import { parseFightTime, validFightTime } from "../war-video-time";
import { youtubePreviewId } from "../youtube";

function chapterSeconds(raw: string): number | null {
  if (raw.includes(":")) return parseFightTime(raw);
  if (/^\d{1,6}$/.test(raw)) return Number(raw);
  const parts = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/i.exec(raw);
  if (!parts) return null;
  const [, hours, minutes, seconds] = parts;
  // A standalone 90s or 90m is valid. In a compound time each lower unit is below 60.
  if ((hours && Number(minutes) >= 60) || ((hours || minutes) && Number(seconds) >= 60)) return null;
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
}

function startSeconds(url: URL) {
  const hash = url.hash.slice(1).replace(/^\?/, "");
  const fragment = new URLSearchParams(hash);
  const offsets = [url.searchParams, fragment].flatMap(params => [
    ...params.getAll("t"), ...params.getAll("start"),
  ]);
  // A malformed or ambiguous offset must never replace a usable video with a guessed chapter.
  const starts = new Set(offsets.map(chapterSeconds));
  // A bare #1m35s can accompany a query start. Other anchors do not specify a chapter.
  const [anchor] = hash.split("&", 1);
  const bare = anchor ? chapterSeconds(anchor) : null;
  if (validFightTime(bare)) starts.add(bare);
  const [seconds] = starts;
  return starts.size === 1 && validFightTime(seconds) ? seconds : 0;
}

/** Rebuild a public link from an allowlisted video ID and optional chapter only. */
export function guideVideoUrl(value: string | null | undefined): string | null {
  const input = value?.trim();
  if (!input) return null;
  // Check the literal address before URL normalizes userinfo, dot segments or backslashes.
  const address = input.split(/[?#]/, 1)[0];
  if (!/^https?:\/\/[a-z0-9.-]+(?::\d+)?\/(?:watch|(?:(?:embed|shorts|live|v)\/)?[\w-]{11})\/?$/i.test(address)) {
    return null;
  }
  const id = youtubePreviewId(input);
  if (!id) return null;
  const url = new URL(input);
  if (url.port || url.searchParams.getAll("v").length > 1) return null;
  const seconds = startSeconds(url);
  return seconds ? buildTimestampedUrl(id, seconds) : "https://www.youtube.com/watch?v=" + id;
}

export function guideVideos(values: readonly (string | null | undefined)[]): { url: string }[] {
  const urls = new Set<string>();
  for (const value of values) {
    const url = guideVideoUrl(value);
    if (url) urls.add(url);
  }
  return [...urls].map(url => ({ url }));
}

// A blank chapter inherits any start time already present in the video link.
export function parseFightTime(input: string): number | null {
  const text = input.trim();
  if (!text) return null;
  const match = /^(?:(\d{1,2}):([0-5]\d)|(\d{1,4})):([0-5]\d)$/.exec(text);
  if (!match) return NaN;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? match[3]) * 60 + Number(match[4]);
  return validFightTime(seconds) ? seconds : NaN;
}

export function validFightTime(seconds: unknown): seconds is number {
  return typeof seconds === "number" && Number.isInteger(seconds) && seconds >= 0 && seconds < 360000;
}

export function formatFightTime(seconds: number): string {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, "0"));
  if (seconds >= 3600) parts.unshift(String(Math.floor(seconds / 3600)));
  return parts.join(":");
}

export function warVideoHref(videoId: string, fightId?: string) {
  return `/war-videos/${videoId}${fightId ? `?fight=${encodeURIComponent(fightId)}` : ""}`;
}

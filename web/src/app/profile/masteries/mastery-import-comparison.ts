export const symbols = { up: "↑", down: "↓", same: "=", new: "+" };

// A skipped or unread rank never replaces a draft value, even if it is zero.
export function rankChange(before: number | undefined, after: number | undefined): keyof typeof symbols | undefined {
  if (after === undefined) return undefined;
  if (before === undefined) return "new";
  if (before === after) return "same";
  return after > before ? "up" : "down";
}

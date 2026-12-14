import type { GridCell } from "./types.js";

type Bounds = GridCell["bounds"];
export interface RosterReviewSlot {
  bounds: Bounds;
  confidence: "likely" | "uncertain";
  rank?: number;
  stars?: number;
  sigLevel?: number;
}

function intersection(a: Bounds, b: Bounds) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x);
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y);
  return { x, y, width, height };
}

function area(rect: Bounds) {
  return rect.width * rect.height;
}

// Two OCR anchors can point at the same portrait. Require substantial overlap
// of both boxes so adjacent cards and small overlaid UI elements stay distinct.
function sameCard(a: Bounds, b: Bounds) {
  return area(intersection(a, b)) >= 0.8 * Math.max(area(a), area(b));
}

export function reviewRosterCells(grid: GridCell[], screen: { width: number; height: number }) {
  const named = grid.filter(cell => cell.championName);
  const slots: RosterReviewSlot[] = [];
  for (const cell of grid) {
    if (cell.championName || named.some(other => sameCard(cell.bounds, other.bounds))) continue;
    const bounds = intersection(cell.bounds, { x: 0, y: 0, ...screen });
    if (!(area(bounds) > 0)) continue;
    const rank = cell.rank && cell.rank >= 1 && cell.rank <= 6 ? cell.rank : undefined;
    // The star detector returns 1 for an empty strip. A bright strip alone
    // can also be menu text, so never treat it as proof of a missed champion.
    const stars = cell.stars && cell.stars > 1 && cell.stars <= 7 ? cell.stars : undefined;
    if (!rank && !stars && !cell.class) continue;
    const signals = [rank, stars, cell.class].filter(Boolean).length;
    const likely = signals >= 2 && area(bounds) >= 0.9 * area(cell.bounds);
    const slot: RosterReviewSlot = { bounds, confidence: likely ? "likely" : "uncertain", rank, stars };
    if (cell.sigLevel != null && cell.sigLevel >= 0 && cell.sigLevel <= 200) slot.sigLevel = cell.sigLevel;
    const duplicate = slots.findIndex(other => sameCard(bounds, other.bounds));
    if (duplicate < 0) slots.push(slot);
    else if (likely && slots[duplicate].confidence === "uncertain") slots[duplicate] = slot;
  }
  return slots;
}

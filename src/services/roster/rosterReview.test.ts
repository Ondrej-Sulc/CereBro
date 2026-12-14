import { expect, it } from "vitest";
import { reviewRosterCells } from "./rosterReview.js";
import type { GridCell } from "./types.js";

const card: GridCell = {
  bounds: { x: 10, y: 30, width: 100, height: 140 },
  rank: 3, stars: 7, powerRating: 31000,
};
const screen = { width: 800, height: 400 };

it("offers a detected signature for confirmation without passing along debug data or impossible values", () => {
  const [first, second] = reviewRosterCells([
    { ...card, sigLevel: 38, debugInfo: { bestMatchBuffer: Buffer.from("private") } },
    { ...card, sigLevel: 999, bounds: { ...card.bounds, x: 120 } },
  ], screen);
  expect(first.sigLevel).toBe(38);
  expect(first).not.toHaveProperty("debugInfo");
  expect(second).not.toHaveProperty("sigLevel");
});

it("keeps cropped cards optional, reports each region once and excludes off-screen detections", () => {
  const cells = [-30, -30, 200, 201, 900].map(x => ({ ...card, bounds: { ...card.bounds, x } }));
  expect(reviewRosterCells(cells, screen)).toEqual([
    { bounds: { ...card.bounds, x: 0, width: 70 }, confidence: "uncertain", rank: 3, stars: 7 },
    { bounds: { ...card.bounds, x: 200 }, confidence: "likely", rank: 3, stars: 7 },
  ]);
});

it("separates a potential missed card from a stray star reading and ignores repeats of a saved card", () => {
  const cells: GridCell[] = [
    { ...card, bounds: { ...card.bounds, x: 14 } },
    { ...card, championName: "Angela", class: "COSMIC" },
    { ...card, bounds: { ...card.bounds, x: 120 } },
    { bounds: { ...card.bounds, x: 230 }, stars: 6 },
  ];
  expect(reviewRosterCells(cells, screen)).toEqual([
    { bounds: cells[2].bounds, confidence: "likely", rank: 3, stars: 7 },
    { bounds: cells[3].bounds, confidence: "uncertain", stars: 6 },
  ]);
});

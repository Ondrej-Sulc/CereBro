import { describe, it, expect } from "vitest";
import { creditLabel, fightCredit, isSolo, setContribution, validContributions } from "./war-attempts";

describe("shared war fights", () => {
  const rows = [1, 2, 3].map(n => ({ playerId: String(n), attackerId: n, death: 0, contribution: null }));
  it("balances any edited row and supports zero credit", () => {
    const split = setContribution(rows.slice(0, 2), 0, 30);
    expect(split.map(r => r.contribution)).toEqual([30, 70]);
    expect(setContribution(split, 1, 100).map(r => r.contribution)).toEqual([0, 100]);
    expect(fightCredit({ contribution: 0 })).toBe(0);
    const three = setContribution([...split, rows[2]], 1, 20);
    expect(three.map(r => r.contribution)).toEqual([30, 20, 50]);
    expect(setContribution(three, 2, 90).map(r => r.contribution)).toEqual([10, 0, 90]);
  });
  it("distinguishes estimated splits from explicit percentages", () => {
    expect(creditLabel({ attemptCount: 3 })).toEqual("≈33.3%");
    expect(creditLabel({ attemptCount: 2, contribution: 50 })).toEqual("50%");
    expect(validContributions(rows)).toBe(true);
    for (const pair of [[0, 100], [30, 70], [100, 0]]) expect(validContributions(pair.map(contribution => ({ contribution })))).toBe(true);
    for (const pair of [[1, null], [40, 50], [50, 51], [-1, 101], [0.1, 99.9]]) expect(validContributions(pair.map(contribution => ({ contribution })))).toBe(false);
  });
  it("never counts cleanups as solos", () => {
    expect(isSolo({ death: 0 })).toBe(true);
    expect(isSolo({ death: 0, attemptCount: 2, attemptNumber: 2 })).toBe(false);
    expect(isSolo({ death: 1, attemptCount: 1 })).toBe(false);
  });
});

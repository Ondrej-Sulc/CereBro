import { describe, expect, it } from "vitest";
import {
  createMcocPrestigeProjector,
  applyAscensionToPrestige,
  applyAscensionToStatValue,
  expandMcocPrestigeCurve,
  maxAscensionLevelForRarity,
  maxSigForRarity,
  projectMcocPrestige,
  projectMcocPrestigeFromCurve,
} from "./mcoc-prestige";

const sevenStarRankThree = {
  rarity: 7,
  rank: 3,
  prestige: 22000,
};

const endpoints = [
  { rarity: 7, rank: 3, sig: 0, prestige: 22000 },
  { rarity: 7, rank: 3, sig: 1, prestige: 22100 },
  { rarity: 7, rank: 3, sig: 200, prestige: 26000 },
];

describe("MCOC Prestige Projection", () => {
  it("owns max signature and ascension caps by rarity", () => {
    expect(maxSigForRarity(4)).toBe(99);
    expect(maxSigForRarity(5)).toBe(200);
    expect(maxSigForRarity(7)).toBe(200);

    expect(maxAscensionLevelForRarity(4)).toBe(1);
    expect(maxAscensionLevelForRarity(5)).toBe(1);
    expect(maxAscensionLevelForRarity(6)).toBe(1);
    expect(maxAscensionLevelForRarity(7)).toBe(6);
  });

  it("projects lower-rarity stat ascension without applying those boosts to prestige", () => {
    expect(applyAscensionToStatValue(10000, 4, 1)).toBe(13000);
    expect(applyAscensionToStatValue(10000, 5, 1)).toBe(12000);
    expect(applyAscensionToStatValue(10000, 6, 1)).toBe(12200);
    expect(applyAscensionToPrestige(10000, 6, 1)).toBe(10000);
    expect(applyAscensionToStatValue(10000, 3, 1)).toBe(10000);
  });

  it("projects game-display prestige with compounded 7-star ascension scaling from base", () => {
    expect(projectMcocPrestige({
      prestigeData: endpoints,
      stat: sevenStarRankThree,
      sigLevel: 0,
      ascensionLevel: 0,
    })).toBe(22000);

    expect(projectMcocPrestige({
      prestigeData: endpoints,
      stat: sevenStarRankThree,
      sigLevel: 0,
      ascensionLevel: 1,
    })).toBe(23760);

    expect(projectMcocPrestige({
      prestigeData: endpoints,
      stat: sevenStarRankThree,
      sigLevel: 0,
      ascensionLevel: 2,
    })).toBe(25660);

    expect(projectMcocPrestige({
      prestigeData: endpoints,
      stat: sevenStarRankThree,
      sigLevel: 0,
      ascensionLevel: 5,
    })).toBe(32330);
  });

  it("expands chart curves through the same projection rules", () => {
    const curve = expandMcocPrestigeCurve({
      prestigeData: endpoints,
      stat: sevenStarRankThree,
    });

    expect(curve).toHaveLength(201);
    expect(curve[0]).toEqual({ sig: 0, prestige: 22000 });
    expect(curve[1]).toEqual({ sig: 1, prestige: 22100 });
    expect(curve[200]).toEqual({ sig: 200, prestige: 26000 });
    expect(projectMcocPrestigeFromCurve({
      curve,
      sigLevel: 200,
      rarity: 7,
      ascensionLevel: 5,
    })).toBe(38200);
  });

  it("projects by champion, rarity, and rank through an indexed lookup", () => {
    const projector = createMcocPrestigeProjector([
      { championId: 1, rarity: 7, rank: 3, sig: 0, prestige: 22000 },
      { championId: 1, rarity: 7, rank: 3, sig: 1, prestige: 22100 },
      { championId: 1, rarity: 7, rank: 3, sig: 200, prestige: 26000 },
      { championId: 2, rarity: 7, rank: 3, sig: 0, prestige: 30000 },
    ]);

    expect(projector.project({
      championId: 1,
      rarity: 7,
      rank: 3,
      sigLevel: 1,
      ascensionLevel: 1,
    })).toBe(23870);

    expect(projector.project({
      championId: 2,
      rarity: 7,
      rank: 3,
      sigLevel: 1,
    })).toBe(30000);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 0])("keeps invalid/unascended inputs at base prestige (%s)", ascensionLevel => {
    expect(projectMcocPrestige({ prestigeData: endpoints, stat: sevenStarRankThree, sigLevel: 0, ascensionLevel })).toBe(22000);
  });

  it.each([1, 2, 3, 4, 5, 6, null, undefined])("does not apply seven-star growth to another or unknown rarity (%s)", rarity => {
    expect(projectMcocPrestige({ prestigeData: [], stat: { rarity, rank: 3, prestige: 10000 }, sigLevel: 0, ascensionLevel: 2 })).toBe(10000);
  });
});

describe("champion-specific prestige progression", () => {
  function build(gameId: string, rarity: number, base: number, first: number, max: number) {
    const stat = { rarity, rank: 5, prestige: base };
    const prestigeData = [[0, base], [1, first], [maxSigForRarity(rarity), max]].map(([sig, prestige]) =>
      ({ rarity, rank: 5, sig, prestige }));
    return { stat, prestigeData, gameId };
  }

  it.each([
    ["juggernaut", 7, 26390, 28520, 38330, 100, 37050],
    ["juggernaut", 7, 26390, 28520, 38330, 20, 34070],
    ["juggernaut", 6, 12170, 13150, 17670, 100, 17080],
    ["cyclops", 6, 12400, 13020, 15850, 100, 15480],
    ["ironfist", 6, 13320, 14000, 17150, 100, 16740],
    ["daredevil_netflix", 7, 29370, 33940, 39070, 100, 37380],
    ["ultron", 7, 29220, 33010, 37690, 100, 36150],
    ["ultron_prime", 7, 28640, 29450, 38620, 100, 35150],
    ["domino", 7, 29400, 30040, 38550, 100, 35360],
    ["ironman_movie", 7, 29430, 30080, 38600, 100, 35410],
    ["kittypryde", 4, 3939, 4020, 4929, 50, 4610],
    ["cable", 4, 3879, 4088, 4855, 50, 4560],
    ["kraven", 7, 29320, 29990, 39370, 100, 35820],
    ["hawkeye", 7, 28410, 29610, 38700, 100, 35260],
  ] as const)("projects %s %i-star through direct, chart and roster paths", (gameId, rarity, base, first, max, sigLevel, expected) => {
    const data = build(gameId, rarity, base, first, max);
    const curve = expandMcocPrestigeCurve(data);
    const projector = createMcocPrestigeProjector(data.prestigeData.map(row => ({
      ...row, championId: 123, champion: { gameId },
    })));
    expect(projectMcocPrestige({ ...data, sigLevel })).toBe(expected);
    expect(projectMcocPrestigeFromCurve({ curve, rarity, sigLevel })).toBe(expected);
    expect(projector.project({ championId: 123, rarity, rank: 5, sigLevel })).toBe(expected);
    expect(curve[1].prestige).toBe(first);
    expect(curve.at(-1)?.prestige).toBe(max);
    expect(curve.every((p, i) => i === 0 || p.prestige >= curve[i - 1].prestige)).toBe(true);
  });

  it("ignores stale midpoints and compounds ascension once", () => {
    const data = build("juggernaut", 7, 26390, 28520, 38330);
    data.prestigeData.push({ rarity: 7, rank: 5, sig: 150, prestige: 36030 });
    const curve = expandMcocPrestigeCurve(data);
    expect(projectMcocPrestige({ ...data, sigLevel: 150 })).toBe(37800);
    expect(projectMcocPrestige({ ...data, sigLevel: 100, ascensionLevel: 2 })).toBe(
      projectMcocPrestigeFromCurve({ curve, sigLevel: 100, rarity: 7, ascensionLevel: 2 })
    );
  });

  it("recovers a missing first point only from a bounded sample at the same rank", () => {
    const data = build("isophyne", 7, 29160, 30080, 39410);
    data.prestigeData[1] = { rarity: 7, rank: 5, sig: 20, prestige: 31890 };
    expect(projectMcocPrestige({ ...data, sigLevel: 100 })).toBe(35880);
    data.prestigeData[1].rank = 4;
    expect(projectMcocPrestige({ ...data, sigLevel: 100 })).toBe(29160);
    data.prestigeData.push({ rarity: 7, rank: 5, sig: 20, prestige: 1000 });
    expect(projectMcocPrestige({ ...data, sigLevel: 1 })).toBe(29160);
    expect(projectMcocPrestige({ ...data, sigLevel: 200 })).toBe(39410);
  });

  it("does not display foreign 200-sig rows on a 99-sig tier", () => {
    const stat = { rarity: 2, rank: 3, prestige: null };
    const prestigeData = [0, 99, 200].map((sig, i) => ({ rarity: 2, rank: 3, sig, prestige: [19910, 745, 27880][i] }));
    expect(expandMcocPrestigeCurve({ stat, prestigeData })).toEqual([]);
    expect(projectMcocPrestige({ stat, prestigeData, sigLevel: 0 })).toBeNull();
  });
});

describe("Juggernaut precision from game rating components", () => {
  // 7-star A0 gameplay observations. The stored hero rating is already rounded.
  it.each([
    [3, 60, 19690, 19694, 26490, 26487, 24943, 24940],
    [4, 120, 24040, 24042, 32330, 32335, 31535, 31540],
    [4, 140, 24040, 24042, 32330, 32335, 31777, 31780],
    [5, 100, 28520, 28520, 38330, 38335, 37051, 37050],
  ])("matches 7-star R%i sig %i across details, roster and chart", (rank, sigLevel, first, low, max, high, raw, expected) => {
    const gameId = "juggernaut";
    const stat = { rarity: 7, rank, prestige: rank === 3 ? 18220 : rank === 4 ? 22240 : 26390 };
    const prestigeData = [
      { rarity: 7, rank, sig: 0, prestige: stat.prestige },
      { rarity: 7, rank, sig: 1, prestige: first, ratingSum: low },
      { rarity: 7, rank, sig: 200, prestige: max, ratingSum: high },
    ];
    const curve = expandMcocPrestigeCurve({ stat, gameId, prestigeData });
    expect(curve[sigLevel].prestige).toBe(raw);
    expect(curve[1].prestige).toBe(first);
    expect(curve[200].prestige).toBe(max);
    expect(projectMcocPrestigeFromCurve({ curve, rarity: 7, sigLevel })).toBe(expected);
    expect(projectMcocPrestige({ stat, gameId, prestigeData, sigLevel })).toBe(expected);
    const projector = createMcocPrestigeProjector(prestigeData.map(row => ({
      ...row, championId: 1, champion: { gameId },
    })));
    expect(projector.project({ championId: 1, rarity: 7, rank, sigLevel })).toBe(expected);
    const build = { championId: 1, rarity: 7, rank };
    expect(projector.projectTeamRating({ ...build, sigLevel: 1 })).toBe(low);
    expect(projector.projectTeamRating({ ...build, sigLevel: 200, ascensionLevel: 1 })).toBeCloseTo(high * 1.08);
  });

  it.each([null, 31335])("ignores incomplete or mismatched component pairs (%s)", ratingSum => {
    const prestigeData = [
      { rarity: 7, rank: 4, sig: 1, prestige: 24040, ratingSum: 24042 },
      { rarity: 7, rank: 4, sig: 200, prestige: 32330, ratingSum },
    ];
    const curve = expandMcocPrestigeCurve({
      stat: { rarity: 7, rank: 4, prestige: 22240 }, gameId: "juggernaut", prestigeData,
    });
    expect(curve[140].prestige).toBe(31772);
    const projector = createMcocPrestigeProjector([
      { rarity: 7, rank: 4, sig: 0, prestige: 22240, championId: 1 },
      ...prestigeData.map(row => ({ ...row, championId: 1 })),
    ]);
    expect(projector.projectTeamRating({ championId: 1, rarity: 7, rank: 4, sigLevel: 1 })).toBe(24040);
  });
});

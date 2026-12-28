import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { processRosterScreenshot } from "./process";

// Use the Battle Deck fixture only for pixels. Supply a My Champions layout
// so the real grid estimator, name matcher and awakened pass run offline.
const names = [
  "Hulk", "Thor", "Sentry", "Hela", "Odin", "Knull", "Bishop", "Iceman",
  "Wolverine", "Gamora", "Juggernaut", "Medusa", "Venom", "Silk", "Blade", "Groot",
];
const champions = names.map((name, id) => ({ id, name, shortName: name, gameId: name.toLowerCase(), class: "SCIENCE" }));
const detections = [{ description: "full text" }, ...names.flatMap((name, i) => {
  const x = 130 + (i % 8) * 335;
  const y = 565 + Math.floor(i / 8) * 530;
  const detection = (description: string, top: number) => ({
    description,
    boundingPoly: { vertices: [
      { x, y: top }, { x: x + 150, y: top },
      { x: x + 150, y: top + 27 }, { x, y: top + 27 },
    ] },
  });
  return [detection(name.toUpperCase(), y), detection("12,345", y + 42)];
})];

vi.mock("../../../services/googleVisionService.js", () => ({
  getGoogleVisionService: async () => ({ detectText: async () => detections }),
}));
vi.mock("../../../services/prismaService.js", () => ({
  prisma: {
    champion: { findMany: async () => champions },
    roster: { upsert: async ({ create }: { create: unknown }) => create },
  },
}));

it("preserves the saved champion order and awakened flags for a multi-row grid", async () => {
  const image = readFileSync("src/tests/fixtures/roster-images/Screenshot_20260127-141531.png");
  const benchmark = process.env.BENCH_ROSTER_AWAKENED === "1";
  const timings: number[] = [];
  for (let i = 0; i < (benchmark ? 8 : 1); i++) {
    const start = performance.now();
    const result = await processRosterScreenshot(image, 7, 3, false, 0, false, "offline");
    const elapsed = performance.now() - start;
    if (i) timings.push(elapsed);
    if (!("champions" in result)) throw new Error("Missing champions");
    const cards = result.champions.flat();
    expect(cards.map(c => c.championId)).toEqual(champions.map(c => c.id));
    expect(cards.map(c => Number(c.isAwakened)).join("")).toBe("1111011111111101");
  }
  if (benchmark) console.log("Median ms after warmup", timings.sort((a, b) => a - b)[3], timings);
}, 90_000);

// From the repo root: node scripts/benchmark-roster-facets.cjs b736ae7d
const { deepStrictEqual } = require("node:assert");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { buildSync } = createRequire(require.resolve("react-scan", { paths: ["web"] }))("esbuild");

const file = "web/src/lib/roster-filtering.ts";
function load(revision) {
  const contents = revision
    ? execFileSync("git", ["show", "--end-of-options", `${revision}:${file}`], { encoding: "utf8" })
    : require("node:fs").readFileSync(file, "utf8");
  const bundle = buildSync({
    stdin: { contents, loader: "ts", resolveDir: "web/src/lib" },
    tsconfig: "web/tsconfig.json", bundle: true, format: "cjs", write: false,
  });
  const mod = {};
  new Function("module", bundle.outputFiles[0].text)(mod);
  return mod.exports;
}

function champion(_, i) {
  return {
    id: i, name: `Champion ${i}`, class: "SCIENCE", obtainable: ["4", "5", "6", "7"], tags: [{ name: `T${i % 10}` }],
    abilities: Array.from({ length: 17 }, (_, j) => {
      const k = (17 * i + 7 * j) % 80;
      return {
        id: 17 * i + j, type: j % 8 === 7 ? "IMMUNITY" : "ABILITY", source: null, synergyChampions: [],
        effectForm: ["BUFF", "DEBUFF", "PASSIVE", "UNKNOWN"][j % 4],
        effectDirection: ["GAIN", "INFLICT", "UNKNOWN"][j % 3],
        ability: { name: `A${k}`, categories: [{ name: `C${k % 12}` }] },
      };
    }),
  };
}

const defaults = {
  search: "", classes: [], stars: [], ranks: [], ascension: [], tags: [], tagLogic: "AND",
  abilities: [], categories: [], immunities: [], effectForms: [], effectDirections: [],
  abilityLogic: "AND", categoryLogic: "OR", immunityLogic: "AND", includeResistances: true, minResistancePotency: null,
};
const before = load(process.argv[2] ?? "HEAD");
const after = load();
const output = ({ entries, counts }) => ({ ids: entries.map(entry => entry.id), counts });
console.log(process.version, process.argv[2] ?? "HEAD", "vs working tree, median ms per call");
for (const catalog of [true, false]) {
  const champions = Array.from({ length: catalog ? 353 : 300 }, champion);
  const rows = catalog ? [] : champions.flatMap(champion => [4, 5, 6, 7].map(stars => ({
    id: `${champion.id}-${stars}`, championId: champion.id, champion, stars, rank: 3, isAscended: false, ascensionLevel: 0,
  })));
  const index = after.createRosterFilterIndex(rows, champions);
  for (const selection of [{}, { categories: ["C3"] }, { immunities: ["A7"] }, { abilities: ["A1"] }]) {
    const filters = { ...defaults, showUnowned: catalog, ...selection };
    const run = version => version.filterRosterWithFacets(index, filters);
    const expected = output(run(before));
    deepStrictEqual(output(run(after)), expected);
    const samples = [[], []];
    for (let i = 0; i < 13; i++) {
      for (const side of i % 2 ? [1, 0] : [0, 1]) {
        const version = side ? after : before;
        const start = performance.now();
        run(version);
        if (i >= 4) samples[side].push(performance.now() - start);
      }
    }
    const [base, current] = samples.map(times => times.sort((a, b) => a - b)[4]);
    console.log(catalog ? "catalog" : "personal", selection, expected.ids.length, base.toFixed(2), current.toFixed(2),
      (base / current).toFixed(1) + "x");
  }
}

// Exercise mixed criteria on smaller kits so the reference implementation is cheap to run.
const champions = Array.from({ length: 10 }, champion);
for (const hero of champions) {
  const [first, second, third, fourth, , , , immunity] = hero.abilities;
  second.source = "Synergy: Team (7★) with Ally (7★): Gain Fury.";
  third.resistances = [{ effect: { name: "A7" }, mechanism: "POTENCY", percent: hero.id * 10 }];
  fourth.ability = { ...first.ability, categories: [{ name: "C3" }] };
  hero.abilities = [first, second, third, fourth, immunity, first];
}
const rows = champions.slice(0, 7).flatMap(champion => [6, 7].map(stars => ({
  id: `${champion.id}-${stars}`, championId: champion.id, champion, stars, rank: stars - 3, isAscended: false, ascensionLevel: 0,
})));
let checks = 0;
for (const index of [
  after.createRosterFilterIndex([], champions),
  after.createRosterFilterIndex(rows, champions),
  after.createOwnedRosterFilterIndex([...rows, ...rows.map(row => ({ ...row, id: "other-" + row.id, rank: 2 }))]),
]) {
  for (const logic of ["AND", "OR"]) {
    for (const scope of [{}, { stars: [5, 6] }, { search: "champion 0" }, { tags: ["T0", "T1"], tagLogic: "OR", ranks: [3] }]) {
      for (const criteria of [
        {}, { abilities: ["A0"] }, { abilities: ["A7"] }, { categories: ["C3"] }, { categories: ["C0"] },
        { immunities: ["A7"] }, { immunities: ["A49"] }, { immunities: ["Missing"] },
        { categories: ["C3", "C0"] }, { abilities: ["A0", "A7"] }, { immunities: ["A7", "A49"] },
        { abilities: ["A0"], categories: ["C3"] }, { immunities: ["A7"], includeResistances: false },
        { immunities: ["A7"], minResistancePotency: 50 }, { categories: ["C3"], effectForms: ["UNKNOWN"] },
        { abilities: ["A0"], effectDirections: ["GAIN"], immunities: ["A49"] },
      ]) {
        const filters = { ...defaults, showUnowned: true, abilityLogic: logic, categoryLogic: logic, immunityLogic: logic, ...scope, ...criteria };
        deepStrictEqual(output(after.filterRosterWithFacets(index, filters)), output(before.filterRosterWithFacets(index, filters)));
        checks++;
      }
    }
  }
}
console.log(checks, "differential checks passed");

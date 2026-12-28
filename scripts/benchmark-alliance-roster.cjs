// From the repo root with pnpm dependencies and Chrome installed:
// node scripts/benchmark-alliance-roster.cjs <base commit> [CPU slowdown, e.g. 4]
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
// Use the browser tooling already pinned by the web workspace.
const scan = createRequire(require.resolve("react-scan", { paths: ["web"] }));
const { chromium } = scan("playwright");
const { build } = scan("esbuild");

// Swap only the matcher so both versions see the same index and wrapper.
async function bundle(globalName, revision) {
  const result = await build({
    entryPoints: ["web/src/lib/alliance-roster-filter.ts"], tsconfig: "web/tsconfig.json",
    bundle: true, globalName, write: false,
    plugins: revision ? [{
      name: "baseline",
      setup(builder) {
        builder.onLoad({ filter: /[\\/]roster-filtering\.ts$/ }, () => ({
          loader: "ts",
          contents: execFileSync("git", ["show", "--end-of-options", `${revision}:web/src/lib/roster-filtering.ts`]),
        }));
      },
    }] : [],
  });
  return result.outputFiles[0].text;
}

function measure({ players, size, filtered }) {
  const { createAllianceRosterFilterIndex, createAllianceRosterFilters } = window.after;
  const champions = Array.from({ length: 300 }, (_, id) => ({
    id, name: `Champion ${id}`, class: "SCIENCE", tags: [{ name: `Tag ${id % 10}` }],
    abilities: Array.from({ length: 18 }, (_, i) => ({
      id: id * 18 + i, type: i < 16 ? "ABILITY" : "IMMUNITY", source: null, synergyChampions: [],
      effectForm: i % 2 ? "BUFF" : "DEBUFF", effectDirection: i % 2 ? "GAIN" : "INFLICT",
      ability: { name: `Effect ${(id * 17 + i) % 80}`, categories: [{ name: `Category ${i % 8}` }] },
    })),
  }));
  const rows = Array.from({ length: players * size }, (_, id) => {
    const player = Math.floor(id / size);
    const variant = (player * 37 + id % size) % 900;
    const champion = champions[variant % 300];
    return {
      id: String(id), playerId: String(player), battlegroup: player % 3 + 1, championId: champion.id, champion,
      stars: 5 + Math.floor(variant / 300), rank: id % 4 + 1, isAscended: false, ascensionLevel: 0,
    };
  });
  const index = createAllianceRosterFilterIndex(rows);
  const filters = createAllianceRosterFilters();
  if (filtered) filters.abilities = ["Effect 0"];
  const run = version => version.filterAllianceRosterWithFacets(index, filters, "ALL", 10);
  const ids = entries => entries.map(entry => entry.id);
  const output = result => JSON.stringify([ids(result.entries), result.counts, [...result.matchingByPlayer],
    [...result.championsByPlayer].map(([player, entries]) => [player, ids(entries)])]);
  const baseline = run(window.before);
  if (output(baseline) !== output(run(window.after))) throw new Error("Roster results differ");

  const samples = { before: [], after: [] };
  for (let i = 0; i < 5; i++) {
    for (const version of i % 2 ? ["after", "before"] : ["before", "after"]) {
      const start = performance.now();
      run(window[version]);
      samples[version].push(+(performance.now() - start).toFixed(1));
    }
  }
  const median = times => [...times].sort((a, b) => a - b)[2];
  return {
    kits: new Set(index.base([], false).map(item => item.kit)).size,
    matches: baseline.entries.length, beforeMs: median(samples.before), afterMs: median(samples.after), samples,
  };
}

async function main() {
  const revision = process.argv[2];
  if (!revision) throw new Error("Supply a baseline commit");
  const rate = Number(process.argv[3] ?? 1);
  const before = await bundle("before", revision);
  const after = await bundle("after");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: before });
    await page.addScriptTag({ content: after });
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate });
    console.log(`Chrome ${browser.version()}, CPU slowdown ${rate}x`);
    for (const scenario of [
      { players: 1, size: 720, filtered: true },
      { players: 10, size: 180, filtered: true },
      { players: 30, size: 720, filtered: true },
      { players: 30, size: 720, filtered: false },
    ]) {
      console.log(JSON.stringify({ ...scenario, ...await page.evaluate(measure, scenario) }));
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

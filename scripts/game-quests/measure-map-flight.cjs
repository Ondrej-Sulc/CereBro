// From the repo root: node --conditions=react-server --import tsx scripts/game-quests/measure-map-flight.cjs
// Isolate the explorer's {map} prop, without a Next build, database or browser.
process.env.NODE_ENV = "production";
const assert = require("node:assert/strict");
const { gzipSync } = require("node:zlib");
const { createRequire } = require("node:module");
const webRequire = createRequire(require.resolve("../../web/package.json"));
const { renderToReadableStream } = webRequire("next/dist/compiled/react-server-dom-webpack/server.node.js");
const { createFromReadableStream } = webRequire("next/dist/compiled/react-server-dom-webpack/client.node.js");
const { loadQuestMap } = require("../../src/data/game-quests");
const { packQuestMap, unpackQuestMap } = require("../../web/src/lib/game-quests/map-transport");

async function measure(map, packed) {
  const start = performance.now();
  const payload = packed ? packQuestMap(map) : map;
  const stream = renderToReadableStream({ map: payload }, {});
  const bytes = Buffer.from(await new Response(stream).arrayBuffer());
  const sent = performance.now();
  const model = await createFromReadableStream(new Response(bytes).body, {
    serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null },
  });
  const received = performance.now();
  const decoded = packed ? unpackQuestMap(model.map) : model.map;
  const end = performance.now();
  return { bytes, decoded, serverMs: sent - start, clientMs: end - sent, unpackMs: packed ? end - received : 0 };
}

async function benchmark(id) {
  const map = await loadQuestMap(id);
  assert.ok(map, id);
  const rows = [];
  for (const packed of [false, true]) {
    const { bytes, decoded } = await measure(map, packed);
    assert.deepStrictEqual(decoded, map);
    const gzip = gzipSync(bytes).length;
    const runs = [];
    for (let i = 0; i < 9; i++) {
      const { serverMs, clientMs, unpackMs } = await measure(map, packed);
      runs.push({ serverMs, clientMs, unpackMs });
    }
    const median = key => Number(runs.map(run => run[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)].toFixed(3));
    rows.push({
      id, variant: packed ? "after" : "before", bytes: bytes.length, gzip, gzipMsAt1Mbps: Math.round(gzip * 8 / 1000),
      serverMs: median("serverMs"), clientMs: median("clientMs"), unpackMs: median("unpackMs"),
    });
  }
  console.table(rows);
}

async function main() {
  const ids = process.argv.slice(2);
  for (const id of ids.length ? ids : ["realm3", "a09_ch03_q02", "a05_ch01_q01", "p01_ch01_q01"]) {
    await benchmark(id);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

// Run from the repo root with node --expose-gc --require tsx/cjs scripts/benchmark-champion-crystal-summary.cjs
const { getChampionCrystalSummary: summary, getCrystalChampions } = require("../src/data/game-crystals")
const ids = getCrystalChampions().map(row => row.gameId)
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
const heap = () => {
  global.gc()
  global.gc()
  return process.memoryUsage().heapUsed
}

function time(id, calls) {
  const start = performance.now()
  for (let i = 0; i < calls; i++) summary(id)
  return (performance.now() - start) / calls
}

const before = heap()
const cold = ids.map(id => time(id, 1))
const after = heap()
console.log({
  champions: ids.length,
  medianFirstMs: median(cold),
  totalFirstMs: cold.reduce((sum, value) => sum + value, 0),
  heapDeltaMiB: (after - before) / 2 ** 20,
})

for (const id of ["hulk", "domino", "gwenom"]) {
  const calls = Math.min(1000, Math.ceil(5 / time(id, 5)))
  const samples = Array.from({ length: 31 }, () => time(id, calls))
  console.log({ id, calls, medianWarmMs: median(samples) })
}

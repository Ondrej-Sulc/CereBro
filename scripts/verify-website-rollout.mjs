// Start before a website deployment. One sample per second, no retries.
import { setTimeout as sleep } from "node:timers/promises";

const [origin, expected] = process.argv.slice(2);
if (!origin || !expected || new URL(origin).origin !== origin) {
  throw new Error("Usage: node scripts/verify-website-rollout.mjs <origin> <new-version>");
}

const started = Date.now();
// The first two minutes of live traffic can be slow even after a clean handoff.
const observationMs = 180_000;
const newVersionMs = [];
let initial, stableSince;
let failures = 0, samples = 0;
const pending = new Set();
async function sample() {
  const at = Date.now();
  const stamp = new Date(at).toISOString();
  samples++;
  try {
    const [health, version] = await Promise.all(["/api/ready", "/api/version"].map(async path => {
      const response = await fetch(origin + path, {
        signal: AbortSignal.timeout(20_000), cache: "no-store", redirect: "error",
      });
      if (!response.ok) throw new Error(`${path} returned ${response.status}`);
      return response.text();
    }));
    const current = JSON.parse(version).version;
    if (health !== "ready" || !current) throw new Error("Unexpected probe response");
    if (!initial) {
      initial = current;
      console.log(stamp, "First response", initial);
    }
    if (current === expected) {
      newVersionMs.push(Date.now() - at);
      if (!stableSince) {
        stableSince = Date.now();
        console.log(stamp, "New version serving requests", current);
      }
    } else {
      stableSince = undefined;
    }
  } catch (error) {
    failures++;
    console.error(stamp, error.message, Date.now() - at, "ms");
  }
}

while (Date.now() - started < 15 * 60_000 && (!stableSince || Date.now() - stableSince < observationMs)) {
  const task = sample().finally(() => pending.delete(task));
  pending.add(task);
  await sleep(1000);
}
await Promise.all(pending);
const switched = Boolean(initial && initial !== expected && stableSince && Date.now() - stableSince >= observationMs);
newVersionMs.sort((a, b) => a - b);
console.log({
  samples, failures, switched, newVersionSamples: newVersionMs.length,
  p95Ms: newVersionMs[Math.ceil(newVersionMs.length * 0.95) - 1],
  worstMs: newVersionMs.at(-1),
});
if (failures || !switched) process.exitCode = 1;

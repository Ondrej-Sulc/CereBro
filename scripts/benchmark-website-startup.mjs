// Run after a production web build with DATABASE_URL pointing to a seeded local database.
// Each run starts a new process. No requests are sent to deployed environments.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

if (!process.env.DATABASE_URL || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname)) {
  throw new Error("Set DATABASE_URL to a local PostgreSQL database for this benchmark");
}

const routes = [
  "/champions",
  "/crystals/cfh_sg_womenofpower_march2025_crystal",
  "/crystals/cavalier_crystal_v2",
  "/crystals/compare",
  "/champions", "/champions",
  "/api/champions", "/api/champions", "/api/champions",
];
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "0", "-H", "127.0.0.1"], {
  cwd: new URL("../web/", import.meta.url),
  windowsHide: true,
  stdio: ["ignore", "pipe", "inherit"],
  env: {
    ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    AUTH_TRUST_HOST: "true", AUTH_SECRET: randomBytes(32).toString("hex"),
    DISCORD_CLIENT_ID: "local", DISCORD_CLIENT_SECRET: "fixture",
  },
});

try {
  let log = "";
  server.stdout.on("data", chunk => { if (!log.includes("Ready in")) log += chunk });
  for (let n = 0; n < 300 && server.exitCode === null && !log.includes("Ready in"); n++) await sleep(100);
  const origin = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  if (!origin || !log.includes("Ready in")) throw new Error("Next failed to start. Build the web workspace first.");

  async function measure(path) {
    const start = performance.now();
    const response = await fetch(origin + path, { redirect: "error", signal: AbortSignal.timeout(60_000) });
    const bytes = (await response.arrayBuffer()).byteLength;
    if (!response.ok) throw new Error(path + " returned " + response.status);
    return { path, bytes, ms: Math.round(performance.now() - start) };
  }

  const firstReady = await measure("/api/ready");
  const start = performance.now();
  const checks = [];
  let finished = false;
  const traffic = Promise.all(routes.map(async (path, i) => {
    await sleep(i * 100);
    return measure(path);
  })).finally(() => { finished = true });
  const probe = async () => {
    do {
      await sleep(100);
      checks.push((await measure("/api/ready")).ms);
    } while (!finished);
  };
  const [results] = await Promise.all([traffic, probe()]);
  console.log(JSON.stringify({
    firstReadyMs: firstReady.ms, elapsedMs: Math.round(performance.now() - start),
    readinessSamples: checks.length, worstReadyMs: Math.max(...checks), results,
  }, null, 2));
} finally {
  server.kill();
}

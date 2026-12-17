import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";
import quests from "./vitest.config.mjs";

// Each suite can run independently. The aggregate check must never silently skip one.
const suites = [
  ["web/src/lib/explorer-planning/legacy-port.postgres.test.ts", "EXPLORER_PORT_TEST_DATABASE_URL", "explorer_port_test"],
  ["web/src/lib/explorer-planning/guides.postgres.test.ts", "EXPLORER_GUIDE_TEST_DATABASE_URL", "cerebro_test_explorer_guides"],
  ["web/src/lib/explorer-quest-runs/store.postgres.test.ts", "EXPLORER_RUN_TEST_DATABASE_URL", "cerebro_test_explorer_runs"],
  ["web/src/app/actions/quest-plan-links.postgres.test.ts", "LEGACY_LINK_TEST_DATABASE_URL", "cerebro_test_legacy_links"],
] as const;

if (process.env.NODE_ENV === "production") throw new Error("Use a local test environment.");
for (const [file, name, database] of suites) {
  if (!existsSync(file)) throw new Error(`Missing quest test suite: ${file}`);
  const raw = process.env[name];
  const url = raw && URL.canParse(raw) ? new URL(raw) : null;
  if (url?.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port ||
      url.pathname !== "/" + database || url.search || url.hash) {
    throw new Error(`Set ${name} to the disposable loopback database ${database} with an explicit port.`);
  }
}

export default defineConfig({
  resolve: quests.resolve,
  esbuild: quests.esbuild,
  test: {
    include: suites.map(([file]) => file),
    env: { DATABASE_URL: "postgresql://unused@127.0.0.1:1/unused" },
    maxWorkers: 1,
    hookTimeout: 30000,
    testTimeout: 30000,
  },
});

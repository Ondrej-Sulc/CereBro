import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: {
    "@": fileURLToPath(new URL("../../web/src", import.meta.url)),
    "@cerebro/core": fileURLToPath(new URL("../../src", import.meta.url)),
  } },
  esbuild: { jsx: "automatic" },
  test: {
    include: [
      "src/tests/game-quests/*.test.ts",
      "web/src/components/game-quests/*.test.{ts,tsx}",
      "web/src/lib/game-quests/*.test.ts",
      "web/src/lib/explorer-{planning,quest-runs}/*.test.ts",
      "web/src/lib/quest-*.test.ts",
      "web/src/lib/*-quest-*.test.ts",
      "web/src/components/planning/quest-timeline-*.test.ts",
      "web/src/app/actions/quest-*.test.ts",
      "web/src/app/planning/quests/**/*.test.{ts,tsx}",
    ],
    // The local PostgreSQL entry point requires four dedicated, disposable databases.
    exclude: [...configDefaults.exclude, "**/*.postgres.test.{ts,tsx}"],
    maxWorkers: 1,
    testTimeout: 30000,
  },
});

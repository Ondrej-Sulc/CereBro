import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: { alias: {
    "@": fileURLToPath(new URL("./web/src", import.meta.url)),
    "@cerebro/core": fileURLToPath(new URL("./src", import.meta.url)),
  } },
  esbuild: { jsx: "automatic" },
})

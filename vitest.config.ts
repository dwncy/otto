import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // Server suites are Node ESM (.mjs); client logic could add jsdom later.
    environment: "node",
    include: ["test/**/*.test.mjs", "src/**/*.test.{ts,tsx}"],
    // The live-Codex integration test is kept OUT of the default suite (PRD §08).
    exclude: ["**/node_modules/**", "**/*.live.test.*"],
  },
})

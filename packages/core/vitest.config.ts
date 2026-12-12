import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 30_000,
    coverage: {
      provider: "istanbul",
      include: ["src/**"],
      exclude: ["src/**/*.test.ts", "src/**/index.ts", "src/**/testing/**", "src/e2e/**"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 }
    }
  }
})

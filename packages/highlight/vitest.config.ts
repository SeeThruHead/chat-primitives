import { defineConfig } from "vitest/config"

export default defineConfig({
  ssr: {
    resolve: {
      conditions: ["bun"]
    }
  },
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 30_000,
    coverage: {
      provider: "istanbul",
      include: ["src/**"],
      exclude: ["src/**/*.test.ts", "src/**/index.ts", "src/testing/**"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 }
    }
  }
})

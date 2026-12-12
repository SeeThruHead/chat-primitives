import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["*.test.ts"],
    coverage: {
      provider: "istanbul",
      include: ["attribution.ts"],
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 }
    }
  }
})

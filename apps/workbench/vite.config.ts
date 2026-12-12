import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig, defaultClientConditions } from "vite"

export default defineConfig({
  resolve: { conditions: ["bun", ...defaultClientConditions] },
  plugins: [DevToolsVite.plugin({ workbench: { cases: "/src/cases.ts", setup: "/src/setup.ts" } })]
})

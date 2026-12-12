import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [DevToolsVite.plugin({ workbench: { cases: "/src/cases.ts", setup: "/src/setup.ts" } })]
})

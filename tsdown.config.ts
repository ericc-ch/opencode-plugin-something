import { defineConfig, type UserConfigExport } from "tsdown"

const config: UserConfigExport = defineConfig({
  entry: ["src/main.ts", "src/cli.ts", "src/tui.tsx"],

  target: "esnext",
  platform: "node",

  unbundle: true,
  sourcemap: true,

  // External dependencies - don't bundle these
  deps: {
    neverBundle: ["@opentui/core", "@opentui/solid", "@opencode-ai/plugin", "solid-js"],
  },
})

export default config

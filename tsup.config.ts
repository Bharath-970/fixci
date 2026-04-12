import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { cli: "src/cli/index.ts" },
    format: ["esm"],
    target: "node18",
    outDir: "dist",
    splitting: false,
    clean: true,
    banner: {
      js: "#!/usr/bin/env node",
    },
    external: ["@anthropic-ai/sdk"],
  },
  {
    entry: { index: "src/core/pipeline.ts" },
    format: ["esm"],
    target: "node18",
    outDir: "dist",
    dts: true,
    splitting: false,
    clean: false,
    external: ["@anthropic-ai/sdk"],
  },
]);

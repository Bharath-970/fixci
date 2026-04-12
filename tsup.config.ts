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
    external: ["@anthropic-ai/sdk", "openai", "@google/generative-ai"],
  },
  {
    entry: { index: "src/core/pipeline.ts" },
    format: ["esm"],
    target: "node18",
    outDir: "dist",
    dts: false,
    splitting: false,
    clean: false,
    // @ts-ignore
    external: ["@anthropic-ai/sdk", "openai", "@google/generative-ai"],
  },
]);

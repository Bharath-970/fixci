import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/action/index.ts" },
  format: ["cjs"],
  target: "node20",
  outDir: "action-dist",
  clean: true,
  noExternal: [/^((?!@anthropic-ai\/sdk|openai|@google\/generative-ai).)*$/],
  external: ["@anthropic-ai/sdk", "openai", "@google/generative-ai"],
});

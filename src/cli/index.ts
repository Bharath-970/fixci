import { existsSync, readFileSync } from "node:fs";
import { explain } from "../core/pipeline.js";
import type { ExplainerMode, AIProvider } from "../core/types.js";

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function getProviderInfo(): { provider: AIProvider; apiKey?: string } {
  if (process.env.ANTHROPIC_API_KEY) {
    return { provider: "anthropic", apiKey: process.env.ANTHROPIC_API_KEY };
  }
  if (process.env.OPENAI_API_KEY) {
    return { provider: "openai", apiKey: process.env.OPENAI_API_KEY };
  }
  if (process.env.GEMINI_API_KEY) {
    return { provider: "google", apiKey: process.env.GEMINI_API_KEY };
  }
  return { provider: "anthropic" }; // Default
}

function printUsage(): void {
  console.log(`fixci — Fix your failed CI in 3 seconds. Multi-Player AI support.

Usage:
  fixci <logfile>
  cat logs.txt | fixci
  fixci --help

Options:
  --mode <instant|ai|hybrid>  Analysis mode (default: hybrid)
  --provider <name>           AI Player: anthropic, openai, google, ollama
  --model <model>             Model name (e.g. gpt-4o, gemini-1.5-pro)
  --max-lines <n>             Max output lines (default: 8)
  --json                      Output raw JSON instead of formatted text
  --help                      Show this help

Environment:
  ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY
  Set any to enable AI boost. No AI required — works instantly without it.`);
}

async function readInput(args: string[]): Promise<string> {
  const positional = args.filter((a) => !a.startsWith("--"));
  const file = positional[0];

  if (file) {
    try {
      return readFileSync(file, "utf-8");
    } catch {
      console.error(`Error: Cannot read file '${file}'`);
      process.exit(1);
    }
  }

  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      let data = "";
      process.stdin.setEncoding("utf-8");
      process.stdin.on("data", (chunk) => (data += chunk));
      process.stdin.on("end", () => resolve(data));
    });
  }

  console.error("Error: No input. Provide a log file or pipe via stdin.");
  process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printUsage();
    process.exit(0);
  }

  const mode = (getFlag(args, "--mode") ?? "hybrid") as ExplainerMode;
  const providerFlag = getFlag(args, "--provider") as AIProvider | undefined;
  const model = getFlag(args, "--model");
  const maxLines = parseInt(getFlag(args, "--max-lines") ?? "8", 10);
  const jsonOutput = hasFlag(args, "--json");

  const { provider, apiKey } = getProviderInfo();
  
  // Detect environment
  const monorepo = existsSync("pnpm-workspace.yaml") || 
                   existsSync("lerna.json") || 
                   (existsSync("package.json") && 
                    readFileSync("package.json", "utf-8").includes("\"workspaces\""));

  const rawLog = await readInput(args);

  const result = await explain(rawLog, {
    apiKey,
    provider: providerFlag ?? provider,
    model,
    mode,
    maxLines,
    environment: {
      nodeVersion: process.version,
      os: process.platform,
      monorepo,
    },
  });

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.terminal);
  }
}

main();

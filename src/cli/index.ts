import { readFileSync } from "node:fs";
import { explain } from "../core/pipeline.js";
import type { ExplainerMode } from "../core/types.js";

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function printUsage(): void {
  console.log(`fixci — Fix your failed CI in 3 seconds. No AI required.

Usage:
  fixci <logfile>
  cat logs.txt | fixci
  fixci --help

Options:
  --mode <instant|ai|hybrid>  Analysis mode (default: hybrid)
                               instant = no AI, deterministic fixes
                               ai      = Claude-powered analysis
                               hybrid  = AI if available, else instant
  --model <model>             Claude model (default: claude-sonnet-4-6-20250514)
  --max-lines <n>             Max output lines (default: 8)
  --json                      Output raw JSON instead of formatted text
  --help                      Show this help

Environment:
  ANTHROPIC_API_KEY  Set this to enable AI mode. No AI required — works instantly without it.`);
}

async function readInput(args: string[]): Promise<string> {
  // Find positional arg (first arg that doesn't start with --)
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

  // Read from stdin
  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      let data = "";
      process.stdin.setEncoding("utf-8");
      process.stdin.on("data", (chunk) => (data += chunk));
      process.stdin.on("end", () => resolve(data));
    });
  }

  console.error("Error: No input. Provide a log file or pipe via stdin.");
  console.error("Run fixci --help for usage.");
  process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printUsage();
    process.exit(0);
  }

  const mode = (getFlag(args, "--mode") ?? "hybrid") as ExplainerMode;
  const model = getFlag(args, "--model");
  const maxLines = parseInt(getFlag(args, "--max-lines") ?? "8", 10);
  const jsonOutput = hasFlag(args, "--json");
  const apiKey = process.env.ANTHROPIC_API_KEY;

  const rawLog = await readInput(
    args.filter(
      (a) =>
        a !== "--mode" &&
        a !== "--model" &&
        a !== "--max-lines" &&
        a !== "--json" &&
        a !== mode &&
        a !== model &&
        a !== String(maxLines),
    ),
  );

  const result = await explain(rawLog, { apiKey, model, mode, maxLines });

  if (jsonOutput) {
    // Parse back the structured data for JSON output
    console.log(
      JSON.stringify(
        { output: result.terminal, markdown: result.markdown },
        null,
        2,
      ),
    );
  } else {
    console.log(result.terminal);
  }
}

main();

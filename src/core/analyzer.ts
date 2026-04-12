import type {
  AnalysisResult,
  ClassifiedError,
  ExplainerConfig,
} from "./types.js";
import { CATEGORY_LABELS } from "./types.js";
import { analyzeWithHeuristics } from "./heuristics.js";

const LLM_SYSTEM_PROMPT = `You are a senior JS/TS engineer diagnosing CI failures.

Given CI logs and an extracted error classification, return a concise diagnosis.

Rules:
- Action comes FIRST — tell the developer what to do
- Max 1 line for root cause
- Max 1 line for fix (actionable command or code change)
- Reference specific files and line numbers when visible in logs
- No paragraphs, no generic advice like "check your code"
- Confidence is 0–100 based on how certain you are

Respond in this exact JSON format:
{
  "rootCause": "one line",
  "fix": "actionable fix",
  "file": "path/to/file.ts:42 or null",
  "confidence": 85
}`;

function buildUserPrompt(classified: ClassifiedError): string {
  return `Error category: ${CATEGORY_LABELS[classified.category]} (classifier confidence: ${classified.confidence}%)

Diagnostic lines:
${classified.diagnosticLines.slice(0, 30).join("\n")}`;
}

async function analyzeWithLLM(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  // Dynamic import so @anthropic-ai/sdk is not required for instant mode
  const { default: Anthropic } = await import("@anthropic-ai/sdk");

  const client = new Anthropic({ apiKey: config.apiKey });

  const response = await client.messages.create({
    model: config.model ?? "claude-sonnet-4-6-20250514",
    max_tokens: 256,
    system: LLM_SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserPrompt(classified) }],
  });

  const text =
    response.content[0].type === "text" ? response.content[0].text : "";

  // Parse JSON response
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("LLM response did not contain valid JSON");
  }

  const parsed = JSON.parse(jsonMatch[0]);

  return {
    category: classified.category,
    rootCause: parsed.rootCause ?? "Unknown",
    fix: parsed.fix ?? "Check the error output manually",
    file: parsed.file ?? null,
    confidence: Math.min(parsed.confidence ?? 80, 95),
    source: "llm",
    warning: classified.warning,
  };
}

export async function analyze(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  const shouldUseLLM =
    config.mode === "ai" ||
    (config.mode === "hybrid" && config.apiKey);

  if (shouldUseLLM) {
    if (!config.apiKey) {
      throw new Error(
        "ANTHROPIC_API_KEY is required when mode is 'ai'. Set it as an environment variable or use --mode instant.",
      );
    }

    try {
      return await analyzeWithLLM(classified, config);
    } catch (error) {
      // In hybrid mode, fall back to instant fix engine on LLM failure
      if (config.mode === "hybrid") {
        return analyzeWithHeuristics(classified);
      }
      // In explicit ai mode, surface the error but still return something
      console.error(
        `AI analysis failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return analyzeWithHeuristics(classified);
    }
  }

  const result = await analyzeWithHeuristics(classified);
  return { ...result, warning: classified.warning };
}

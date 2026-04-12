import type {
  AnalysisResult,
  ClassifiedError,
  ExplainerConfig,
  AIProvider,
} from "./types.js";
import { CATEGORY_LABELS } from "./types.js";
import { analyzeWithHeuristics } from "./heuristics.js";

const LLM_SYSTEM_PROMPT = `You are a senior JS/TS engineer diagnosing CI failures.

Given CI logs, an error classification, and environment metadata, return a concise diagnosis.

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
  const env = classified.environment;
  const envInfo = env
    ? `\nEnvironment: Node ${env.nodeVersion}, OS: ${env.os}, Monorepo: ${env.monorepo}`
    : "";

  return `Error category: ${CATEGORY_LABELS[classified.category]} (classifier confidence: ${classified.confidence}%)${envInfo}

Diagnostic lines:
${classified.diagnosticLines.slice(0, 30).join("\n")}`;
}

async function analyzeWithAnthropic(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  // @ts-ignore
  const { default: Anthropic } = (await import("@anthropic-ai/sdk")) as any;
  const client = new Anthropic({ apiKey: config.apiKey });

  const response = await client.messages.create({
    model: config.model ?? "claude-3-5-sonnet-20240620",
    max_tokens: 256,
    system: LLM_SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserPrompt(classified) }],
  });

  const text =
    response.content[0].type === "text" ? response.content[0].text : "";
  return parseLLMResponse(text, classified, "anthropic");
}

async function analyzeWithOpenAI(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  // @ts-ignore
  const { default: OpenAI } = (await import("openai")) as any;
  const client = new OpenAI({ apiKey: config.apiKey });

  const response = await client.chat.completions.create({
    model: config.model ?? "gpt-4o",
    messages: [
      { role: "system", content: LLM_SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(classified) },
    ],
    response_format: { type: "json_object" },
  });

  return parseLLMResponse(
    response.choices[0].message.content || "",
    classified,
    "openai",
  );
}

async function analyzeWithGoogle(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  // @ts-ignore
  const { GoogleGenerativeAI } = (await import("@google/generative-ai")) as any;
  const genAI = new GoogleGenerativeAI(config.apiKey!);
  const model = genAI.getGenerativeModel({
    model: config.model ?? "gemini-1.5-pro",
  });

  const result = await model.generateContent([
    LLM_SYSTEM_PROMPT,
    buildUserPrompt(classified),
  ]);
  return parseLLMResponse(result.response.text(), classified, "google");
}

async function analyzeWithOllama(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  const response = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({
      model: config.model ?? "llama3.2",
      messages: [
        { role: "system", content: LLM_SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(classified) },
      ],
      stream: false,
      format: "json",
    }),
  });

  const data = (await response.json()) as any;
  return parseLLMResponse(data.message.content, classified, "ollama");
}

function parseLLMResponse(
  text: string,
  classified: ClassifiedError,
  provider: AIProvider,
): AnalysisResult {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(`${provider} response did not contain valid JSON`);
  }

  const parsed = JSON.parse(jsonMatch[0]);

  return {
    category: classified.category,
    rootCause: parsed.rootCause ?? "Unknown",
    fix: parsed.fix ?? "Check the error output manually",
    file: parsed.file ?? null,
    confidence: Math.min(parsed.confidence ?? 80, 95),
    source: "llm",
    provider,
    warning: classified.warning,
  };
}

export async function analyze(
  classified: ClassifiedError,
  config: ExplainerConfig,
): Promise<AnalysisResult> {
  const provider = config.provider ?? "anthropic";
  const shouldUseLLM =
    config.mode === "ai" ||
    (config.mode === "hybrid" && config.apiKey);

  if (!shouldUseLLM) {
    const result = await analyzeWithHeuristics(classified);
    return { ...result, warning: classified.warning };
  }

  if (!config.apiKey && provider !== "ollama") {
    throw new Error(
      `${provider.toUpperCase()}_API_KEY is required for AI mode.`,
    );
  }

  try {
    switch (provider) {
      case "openai":
        return await analyzeWithOpenAI(classified, config);
      case "google":
        return await analyzeWithGoogle(classified, config);
      case "ollama":
        return await analyzeWithOllama(classified, config);
      case "anthropic":
      default:
        return await analyzeWithAnthropic(classified, config);
    }
  } catch (error) {
    if (config.mode === "hybrid") {
      return analyzeWithHeuristics(classified);
    }
    console.error(
      `${provider} analysis failed: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
    return analyzeWithHeuristics(classified);
  }
}

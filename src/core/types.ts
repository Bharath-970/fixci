export type ErrorCategory =
  | "typescript"
  | "dependency"
  | "test-failure"
  | "runtime"
  | "lint"
  | "build"
  | "unknown";

export type AIProvider = "anthropic" | "openai" | "google" | "ollama";

export interface EnvironmentMeta {
  nodeVersion?: string;
  os?: string;
  monorepo?: boolean;
  packageManager?: "npm" | "yarn" | "pnpm";
}

export interface ParsedLog {
  rawLines: string[];
  errorLines: string[];
  stackTrace: string[];
  failedStep: string | null;
  context: string;
  truncated: boolean;
  warning?: string;
  environment?: EnvironmentMeta;
}

export interface ClassifiedError {
  category: ErrorCategory;
  confidence: number;
  diagnosticLines: string[];
  warning?: string;
  environment?: EnvironmentMeta;
}

export interface AnalysisResult {
  category: ErrorCategory;
  rootCause: string;
  fix: string;
  file: string | null;
  confidence: number;
  source: "local" | "llm";
  provider?: AIProvider;
  warning?: string;
}

export interface FormattedOutput {
  terminal: string;
  markdown: string;
}

export type ExplainerMode = "hybrid" | "instant" | "ai";

export interface ExplainerConfig {
  apiKey?: string;
  model?: string;
  mode: ExplainerMode;
  maxLines: number;
  provider?: AIProvider;
  environment?: EnvironmentMeta;
}

export const CATEGORY_LABELS: Record<ErrorCategory, string> = {
  typescript: "TypeScript Build Failed",
  dependency: "Dependency Error",
  "test-failure": "Test Failed",
  runtime: "Runtime Error",
  lint: "Lint Error",
  build: "Build Failed",
  unknown: "Unknown Error",
};

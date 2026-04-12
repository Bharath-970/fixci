export type ErrorCategory =
  | "typescript"
  | "dependency"
  | "test-failure"
  | "runtime"
  | "lint"
  | "build"
  | "unknown";

export interface ParsedLog {
  rawLines: string[];
  errorLines: string[];
  stackTrace: string[];
  failedStep: string | null;
  context: string;
  truncated: boolean;
  warning?: string;
}

export interface ClassifiedError {
  category: ErrorCategory;
  confidence: number;
  diagnosticLines: string[];
  warning?: string;
}

export interface AnalysisResult {
  category: ErrorCategory;
  rootCause: string;
  fix: string;
  file: string | null;
  confidence: number;
  source: "local" | "llm";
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

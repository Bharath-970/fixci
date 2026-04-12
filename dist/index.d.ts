type ErrorCategory = "typescript" | "dependency" | "test-failure" | "runtime" | "lint" | "build" | "unknown";
type AIProvider = "anthropic" | "openai" | "google" | "ollama";
interface EnvironmentMeta {
    nodeVersion?: string;
    os?: string;
    monorepo?: boolean;
    packageManager?: "npm" | "yarn" | "pnpm";
}
interface ParsedLog {
    rawLines: string[];
    errorLines: string[];
    stackTrace: string[];
    failedStep: string | null;
    context: string;
    truncated: boolean;
    warning?: string;
    environment?: EnvironmentMeta;
}
interface ClassifiedError {
    category: ErrorCategory;
    confidence: number;
    diagnosticLines: string[];
    warning?: string;
    environment?: EnvironmentMeta;
}
interface AnalysisResult {
    category: ErrorCategory;
    rootCause: string;
    fix: string;
    file: string | null;
    confidence: number;
    source: "local" | "llm";
    provider?: AIProvider;
    warning?: string;
}
interface FormattedOutput {
    terminal: string;
    markdown: string;
}
type ExplainerMode = "hybrid" | "instant" | "ai";
interface ExplainerConfig {
    apiKey?: string;
    model?: string;
    mode: ExplainerMode;
    maxLines: number;
    provider?: AIProvider;
    environment?: EnvironmentMeta;
}

declare function parseLogs(raw: string): ParsedLog;

declare function classifyError(parsed: ParsedLog): ClassifiedError;

declare function analyze(classified: ClassifiedError, config: ExplainerConfig): Promise<AnalysisResult>;

declare function formatOutput(result: AnalysisResult): FormattedOutput;

declare function analyzeWithHeuristics(classified: ClassifiedError): AnalysisResult;

declare function explain(rawLog: string, config?: Partial<ExplainerConfig>): Promise<FormattedOutput>;

export { type AnalysisResult, type ClassifiedError, type ErrorCategory, type ExplainerConfig, type FormattedOutput, type ParsedLog, analyze, analyzeWithHeuristics, classifyError, explain, formatOutput, parseLogs };

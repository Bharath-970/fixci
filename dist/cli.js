#!/usr/bin/env node

// src/cli/index.ts
import { existsSync, readFileSync } from "fs";

// src/core/parser.ts
var MAX_DIAGNOSTIC_CHARS = 4e3;
var TAIL_CHARS_LIMIT = 5e5;
var MAX_INPUT_SIZE = 10 * 1024 * 1024;
var ANSI_REGEX = /\x1b\[[0-9;]*[a-zA-Z]/g;
var GHA_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s*/;
var GHA_GROUP_REGEX = /^##\[(group|endgroup|command|debug)\]/;
var ERROR_PATTERNS = [
  /\berror\b/i,
  /\bERR!\b/,
  /\bFAIL\b/,
  /\bfailed\b/i,
  /TypeError/,
  /ReferenceError/,
  /SyntaxError/,
  /Cannot find/,
  /Module not found/,
  /ERESOLVE/,
  /TS\d{4}/,
  /✕|✖|×/,
  /AssertionError/,
  /Expected.*but/i,
  /npm ERR/
];
var STACK_TRACE_REGEX = /^\s+at\s+/;
var FILE_LINE_REGEX = /[\w./\\-]+\.[a-z]{1,4}[:(]\d+/;
var STEP_REGEX = /^##\[error\](.*)/;
function stripAnsi(line) {
  return line.replace(ANSI_REGEX, "");
}
function stripTimestamp(line) {
  return line.replace(GHA_TIMESTAMP_REGEX, "");
}
function isNoiseLine(line) {
  if (GHA_GROUP_REGEX.test(line)) return true;
  if (line.trim() === "") return true;
  if (/^>/.test(line.trim()) && !/error/i.test(line)) return true;
  return false;
}
function isErrorLine(line) {
  return ERROR_PATTERNS.some((pattern) => pattern.test(line));
}
function isStackLine(line) {
  return STACK_TRACE_REGEX.test(line) || FILE_LINE_REGEX.test(line);
}
function getEnvironmentMeta() {
  return {
    nodeVersion: process.version,
    os: process.platform,
    monorepo: false
    // Will be updated by CLI/Action with better detection
  };
}
function parseLogs(raw) {
  let processed = raw;
  let warning;
  const environment = getEnvironmentMeta();
  const anchorLines = [];
  const linesForAnchors = raw.split("\n");
  if (linesForAnchors.length > 2e3) {
    let anchorsFound = 0;
    for (let i = 0; i < linesForAnchors.length && anchorsFound < 10; i++) {
      if (isErrorLine(linesForAnchors[i])) {
        anchorLines.push(`[Global Anchor] ${linesForAnchors[i].trim()}`);
        if (i > 0) anchorLines.push(linesForAnchors[i - 1].trim());
        if (i < linesForAnchors.length - 1) anchorLines.push(linesForAnchors[i + 1].trim());
        anchorsFound++;
        i += 2;
      }
    }
  }
  if (processed.length > TAIL_CHARS_LIMIT) {
    const tailStart = processed.length - TAIL_CHARS_LIMIT;
    const nextNewline = processed.indexOf("\n", tailStart);
    processed = processed.slice(nextNewline === -1 ? tailStart : nextNewline + 1);
    warning = `Large log detected. Analyzing anchors + last ${Math.round(TAIL_CHARS_LIMIT / 1024)}KB.`;
  }
  const rawLines = processed.split("\n");
  const cleaned = rawLines.map(stripAnsi).map(stripTimestamp).filter((line) => !isNoiseLine(line));
  const errorLines = [];
  const stackTrace = [];
  let failedStep = null;
  const contextLines = /* @__PURE__ */ new Set();
  anchorLines.forEach((l) => contextLines.add(l));
  for (let i = 0; i < cleaned.length; i++) {
    const line = cleaned[i];
    const stepMatch = line.match(STEP_REGEX);
    if (stepMatch && !failedStep) {
      failedStep = stepMatch[1].trim();
    }
    if (isErrorLine(line)) {
      errorLines.push(line);
      const before = Math.max(0, i - 2);
      for (let j = before; j < i; j++) {
        contextLines.add(cleaned[j]);
      }
      const after = Math.min(cleaned.length - 1, i + 2);
      for (let j = i + 1; j <= after; j++) {
        contextLines.add(cleaned[j]);
      }
    }
    if (isStackLine(line) && !isErrorLine(line)) {
      if (stackTrace.length < 50) {
        stackTrace.push(line);
      }
    }
  }
  const diagnosticParts = [
    ...errorLines.slice(-20),
    // Top errors
    ...stackTrace.slice(0, 10),
    // Top stack
    ...Array.from(contextLines).slice(-30)
    // Context (including anchors)
  ];
  let context = diagnosticParts.join("\n");
  let truncated = false;
  if (context.length > MAX_DIAGNOSTIC_CHARS) {
    context = context.slice(0, MAX_DIAGNOSTIC_CHARS);
    truncated = true;
  }
  return {
    rawLines,
    errorLines,
    stackTrace,
    failedStep,
    context,
    truncated,
    warning,
    environment
  };
}

// src/core/classifier.ts
var RULES = [
  {
    category: "typescript",
    patterns: [
      /TS\d{4}/,
      /\btsc\b/,
      /type\s.*is not assignable/i,
      /Property .* does not exist on type/,
      /Cannot find name/,
      /has no exported member/,
      /is not assignable to parameter/
    ],
    weight: 2
  },
  {
    category: "dependency",
    patterns: [
      /npm ERR/,
      /ERESOLVE/,
      /peer dep/i,
      /MODULE_NOT_FOUND/,
      /Cannot find module/,
      /ENOENT.*package\.json/,
      /npm warn.*peer/i,
      /could not resolve/i
    ],
    weight: 2
  },
  {
    category: "test-failure",
    patterns: [
      /FAIL\s+\S+\.(?:test|spec)\./,
      /✕|✖/,
      /expect\(/,
      /AssertionError/,
      /Expected.*(?:to be|to equal|but received)/i,
      /\bvitest\b.*fail/i,
      /\bjest\b.*fail/i,
      /Test Suites:.*failed/,
      /Tests:.*failed/
    ],
    weight: 2
  },
  {
    category: "runtime",
    patterns: [
      /TypeError:/,
      /ReferenceError:/,
      /RangeError:/,
      /Cannot read properties of (?:undefined|null)/,
      /is not a function/,
      /is not defined/,
      /Unhandled.*rejection/i
    ],
    weight: 2
  },
  {
    category: "lint",
    patterns: [
      /eslint/i,
      /\d+ problems? \(\d+ errors?/,
      /prettier/i,
      /lint.*(?:error|warning)/i,
      /\bno-unused-vars\b/,
      /\bno-explicit-any\b/
    ],
    weight: 1.5
  },
  {
    category: "build",
    patterns: [
      /webpack.*error/i,
      /esbuild.*error/i,
      /vite.*error/i,
      /build failed/i,
      /rollup.*error/i,
      /Module build failed/,
      /Bundle (?:failed|error)/i
    ],
    weight: 1.5
  }
];
function classifyError(parsed) {
  const scores = /* @__PURE__ */ new Map();
  const allLines = [
    ...parsed.errorLines,
    ...parsed.stackTrace.slice(0, 5)
  ].join("\n");
  for (const rule of RULES) {
    let score = 0;
    for (const pattern of rule.patterns) {
      const matches = allLines.match(new RegExp(pattern, "g"));
      if (matches) {
        score += matches.length * rule.weight;
      }
    }
    if (score > 0) {
      scores.set(rule.category, score);
    }
  }
  let bestCategory = "unknown";
  let bestScore = 0;
  let totalScore = 0;
  for (const [category, score] of scores) {
    totalScore += score;
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }
  const confidence = totalScore > 0 ? bestScore / totalScore : 0;
  if (confidence < 0.3) {
    bestCategory = "unknown";
  }
  const seen = /* @__PURE__ */ new Set();
  const diagnosticLines = [];
  const allDiagnosticLines = [
    ...parsed.errorLines,
    ...parsed.stackTrace.slice(0, 10)
  ];
  for (const line of allDiagnosticLines) {
    const trimmed = line.trim();
    if (!seen.has(trimmed) && trimmed.length > 0) {
      seen.add(trimmed);
      diagnosticLines.push(trimmed);
    }
    if (diagnosticLines.length >= 30) break;
  }
  return {
    category: bestCategory,
    confidence: Math.round(confidence * 100),
    diagnosticLines,
    warning: parsed.warning,
    environment: parsed.environment
  };
}

// src/core/types.ts
var CATEGORY_LABELS = {
  typescript: "TypeScript Build Failed",
  dependency: "Dependency Error",
  "test-failure": "Test Failed",
  runtime: "Runtime Error",
  lint: "Lint Error",
  build: "Build Failed",
  unknown: "Unknown Error"
};

// src/core/heuristics.ts
function extractTsFile(lines) {
  for (const line of lines) {
    const match = line.match(/([\w./-]+\.tsx?)\((\d+),\d+\)/);
    if (match) return `${match[1]}:${match[2]}`;
  }
  return null;
}
function extractStackFile(lines) {
  for (const line of lines) {
    const match = line.match(/\(([\w./-]+\.[a-z]{1,4}):(\d+):\d+\)/);
    if (match) return `${match[1]}:${match[2]}`;
    const match2 = line.match(/at\s+([\w./-]+\.[a-z]{1,4}):(\d+):\d+/);
    if (match2) return `${match2[1]}:${match2[2]}`;
  }
  return null;
}
function extractGenericFile(lines) {
  for (const line of lines) {
    const match = line.match(/([\w./-]+\.[a-z]{1,4}):(\d+)/);
    if (match) return `${match[1]}:${match[2]}`;
  }
  return null;
}
var TS_RULES = [
  {
    pattern: /TS2322/,
    rootCause: "Type mismatch in assignment",
    fix: "Adjust the type annotation or add a type assertion",
    extractFile: extractTsFile
  },
  {
    pattern: /TS2345/,
    rootCause: "Argument type mismatch",
    fix: "Check function parameter types \u2014 the argument doesn't match the expected type",
    extractFile: extractTsFile
  },
  {
    pattern: /TS2304/,
    rootCause: "Cannot find name",
    fix: "Add the missing import or install the type declaration package",
    extractFile: extractTsFile
  },
  {
    pattern: /TS2339/,
    rootCause: "Property does not exist on type",
    fix: "Add the property to the type definition or use a type assertion",
    extractFile: extractTsFile
  },
  {
    pattern: /TS2307/,
    rootCause: "Cannot find module",
    fix: "Install the missing package or fix the import path",
    extractFile: extractTsFile
  },
  {
    pattern: /TS18046/,
    rootCause: "Value is of type 'unknown'",
    fix: "Add type narrowing (type guard or assertion) before using the value",
    extractFile: extractTsFile
  },
  {
    pattern: /TS7006/,
    rootCause: "Parameter implicitly has 'any' type",
    fix: "Add an explicit type annotation to the parameter",
    extractFile: extractTsFile
  },
  {
    pattern: /TS\d{4}/,
    rootCause: "TypeScript compilation error",
    fix: "Check the error code and fix the type issue at the indicated location",
    extractFile: extractTsFile
  }
];
var DEPENDENCY_RULES = [
  {
    pattern: /ERESOLVE/,
    rootCause: "Dependency version conflict",
    fix: "Run `npm install --legacy-peer-deps` or resolve the version conflict in package.json"
  },
  {
    pattern: /MODULE_NOT_FOUND|Cannot find module/,
    rootCause: "Missing dependency",
    fix: "Run `npm install` to install missing dependencies",
    extractFile: (lines) => {
      for (const line of lines) {
        const match = line.match(/Cannot find module '([^']+)'/);
        if (match) return match[1];
      }
      return null;
    }
  },
  {
    pattern: /peer dep/i,
    rootCause: "Peer dependency conflict",
    fix: "Check conflicting package versions and align them in package.json"
  },
  {
    pattern: /npm ERR.*404/,
    rootCause: "Package not found in registry",
    fix: "Check the package name for typos or verify it exists on npm"
  },
  {
    pattern: /npm ERR/,
    rootCause: "npm installation error",
    fix: "Delete node_modules and package-lock.json, then run `npm install`"
  }
];
var TEST_RULES = [
  {
    pattern: /Expected.*(?:to be|to equal)\s+"?([^"]*)"?.*(?:but received|Received)\s+"?([^"]*)"?/i,
    rootCause: "Assertion mismatch",
    fix: "Expected value doesn't match received \u2014 check the logic producing the result",
    extractFile: extractStackFile
  },
  {
    pattern: /Expected.*but/i,
    rootCause: "Test assertion failed",
    fix: "Check the expected vs actual values in the failing assertion",
    extractFile: extractStackFile
  },
  {
    pattern: /Snapshot.*(?:mismatch|obsolete)/i,
    rootCause: "Snapshot mismatch",
    fix: "Run tests with `--update` flag to update snapshots, or fix the component output",
    extractFile: extractStackFile
  },
  {
    pattern: /FAIL\s+([\w./-]+)/,
    rootCause: "Test suite failed",
    fix: "Check the failing test file for assertion errors",
    extractFile: (lines) => {
      for (const line of lines) {
        const match = line.match(/FAIL\s+([\w./-]+\.(?:test|spec)\.\w+)/);
        if (match) return match[1];
      }
      return null;
    }
  }
];
var RUNTIME_RULES = [
  {
    pattern: /Cannot read properties of (?:undefined|null) \(reading '(\w+)'\)/,
    rootCause: "Null/undefined property access",
    fix: "Add a null check before accessing the property",
    extractFile: extractStackFile
  },
  {
    pattern: /(\w+) is not a function/,
    rootCause: "Called a non-function value",
    fix: "Check the import \u2014 the value is not callable or was imported incorrectly",
    extractFile: extractStackFile
  },
  {
    pattern: /(\w+) is not defined/,
    rootCause: "Undefined variable reference",
    fix: "Add the missing import or variable declaration",
    extractFile: extractStackFile
  },
  {
    pattern: /Maximum call stack size exceeded/,
    rootCause: "Infinite recursion",
    fix: "Add a base case to the recursive function or break the circular dependency",
    extractFile: extractStackFile
  },
  {
    pattern: /TypeError:|ReferenceError:|RangeError:/,
    rootCause: "Runtime error",
    fix: "Check the stack trace for the source of the error",
    extractFile: extractStackFile
  }
];
var LINT_RULES = [
  {
    pattern: /(\d+) problems? \((\d+) errors?/,
    rootCause: "ESLint violations",
    fix: "Run `npx eslint --fix .` to auto-fix, then manually fix remaining errors",
    extractFile: extractGenericFile
  },
  {
    pattern: /prettier/i,
    rootCause: "Formatting violations",
    fix: "Run `npx prettier --write .` to auto-format all files",
    extractFile: extractGenericFile
  }
];
var BUILD_RULES = [
  {
    pattern: /Module build failed/,
    rootCause: "Module build failure",
    fix: "Check the loader configuration and the source file for syntax errors",
    extractFile: extractGenericFile
  },
  {
    pattern: /build failed/i,
    rootCause: "Build process failed",
    fix: "Check the build output for the specific error and fix the source file",
    extractFile: extractGenericFile
  }
];
var CATEGORY_RULES = {
  typescript: TS_RULES,
  dependency: DEPENDENCY_RULES,
  "test-failure": TEST_RULES,
  runtime: RUNTIME_RULES,
  lint: LINT_RULES,
  build: BUILD_RULES
};
var GENERIC_FIXES = {
  typescript: {
    rootCause: "TypeScript compilation error",
    fix: "Check the error code and fix the type issue at the indicated location"
  },
  dependency: {
    rootCause: "Dependency installation error",
    fix: "Delete node_modules and package-lock.json, then run `npm install`"
  },
  "test-failure": {
    rootCause: "Test assertion failed",
    fix: "Check the failing test output for expected vs actual values"
  },
  runtime: {
    rootCause: "Runtime error",
    fix: "Check the stack trace for the error source"
  },
  lint: {
    rootCause: "Linting violation",
    fix: "Run the linter with --fix flag to auto-fix issues"
  },
  build: {
    rootCause: "Build process failed",
    fix: "Check the build output for the specific error"
  },
  unknown: {
    rootCause: "CI step failed",
    fix: "Check the last failing step manually"
  }
};
function analyzeWithHeuristics(classified) {
  const rules = CATEGORY_RULES[classified.category] ?? [];
  const allText = classified.diagnosticLines.join("\n");
  for (const rule of rules) {
    if (rule.pattern.test(allText)) {
      const file = rule.extractFile ? rule.extractFile(classified.diagnosticLines) : extractGenericFile(classified.diagnosticLines);
      return {
        category: classified.category,
        rootCause: rule.rootCause,
        fix: rule.fix,
        file,
        confidence: Math.min(classified.confidence + 10, 75),
        source: "local"
      };
    }
  }
  const generic = GENERIC_FIXES[classified.category] ?? GENERIC_FIXES.unknown;
  return {
    category: classified.category,
    rootCause: generic.rootCause,
    fix: generic.fix,
    file: extractGenericFile(classified.diagnosticLines),
    confidence: Math.max(classified.confidence - 10, 30),
    source: "local"
  };
}

// src/core/analyzer.ts
var LLM_SYSTEM_PROMPT = `You are a senior JS/TS engineer diagnosing CI failures.

Given CI logs, an error classification, and environment metadata, return a concise diagnosis.

Rules:
- Action comes FIRST \u2014 tell the developer what to do
- Max 1 line for root cause
- Max 1 line for fix (actionable command or code change)
- Reference specific files and line numbers when visible in logs
- No paragraphs, no generic advice like "check your code"
- Confidence is 0\u2013100 based on how certain you are

Respond in this exact JSON format:
{
  "rootCause": "one line",
  "fix": "actionable fix",
  "file": "path/to/file.ts:42 or null",
  "confidence": 85
}`;
function buildUserPrompt(classified) {
  const env = classified.environment;
  const envInfo = env ? `
Environment: Node ${env.nodeVersion}, OS: ${env.os}, Monorepo: ${env.monorepo}` : "";
  return `Error category: ${CATEGORY_LABELS[classified.category]} (classifier confidence: ${classified.confidence}%)${envInfo}

Diagnostic lines:
${classified.diagnosticLines.slice(0, 30).join("\n")}`;
}
async function analyzeWithAnthropic(classified, config) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: config.apiKey });
  const response = await client.messages.create({
    model: config.model ?? "claude-3-5-sonnet-20240620",
    max_tokens: 256,
    system: LLM_SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildUserPrompt(classified) }]
  });
  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return parseLLMResponse(text, classified, "anthropic");
}
async function analyzeWithOpenAI(classified, config) {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey: config.apiKey });
  const response = await client.chat.completions.create({
    model: config.model ?? "gpt-4o",
    messages: [
      { role: "system", content: LLM_SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(classified) }
    ],
    response_format: { type: "json_object" }
  });
  return parseLLMResponse(
    response.choices[0].message.content || "",
    classified,
    "openai"
  );
}
async function analyzeWithGoogle(classified, config) {
  const { GoogleGenerativeAI } = await import("@google/generative-ai");
  const genAI = new GoogleGenerativeAI(config.apiKey);
  const model = genAI.getGenerativeModel({
    model: config.model ?? "gemini-1.5-pro"
  });
  const result = await model.generateContent([
    LLM_SYSTEM_PROMPT,
    buildUserPrompt(classified)
  ]);
  return parseLLMResponse(result.response.text(), classified, "google");
}
async function analyzeWithOllama(classified, config) {
  const response = await fetch("http://localhost:11434/api/chat", {
    method: "POST",
    body: JSON.stringify({
      model: config.model ?? "llama3.2",
      messages: [
        { role: "system", content: LLM_SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(classified) }
      ],
      stream: false,
      format: "json"
    })
  });
  const data = await response.json();
  return parseLLMResponse(data.message.content, classified, "ollama");
}
function parseLLMResponse(text, classified, provider) {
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
    warning: classified.warning
  };
}
async function analyze(classified, config) {
  const provider = config.provider ?? "anthropic";
  const shouldUseLLM = config.mode === "ai" || config.mode === "hybrid" && config.apiKey;
  if (!shouldUseLLM) {
    const result = await analyzeWithHeuristics(classified);
    return { ...result, warning: classified.warning };
  }
  if (!config.apiKey && provider !== "ollama") {
    throw new Error(
      `${provider.toUpperCase()}_API_KEY is required for AI mode.`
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
      `${provider} analysis failed: ${error instanceof Error ? error.message : "Unknown error"}`
    );
    return analyzeWithHeuristics(classified);
  }
}

// src/core/formatter.ts
import chalk from "chalk";
function formatOutput(result) {
  const category = CATEGORY_LABELS[result.category];
  const sourceTag = result.source === "llm" ? `(Deep AI: ${result.provider})` : "(Local Fix)";
  const label = result.source === "llm" ? "DEEP DIAGNOSIS" : "INSTANT FIX";
  const icon = result.source === "llm" ? "\u{1F9E0}" : "\u26A1";
  const terminalLines = [
    chalk.bold[result.source === "llm" ? "magenta" : "cyan"](`${icon} ${label}: ${category}`),
    "",
    chalk.bold.green("\u{1F449} DO THIS:"),
    chalk.white(`   ${result.fix}`),
    "",
    chalk.bold.blue("\u{1F50D} ROOT CAUSE:"),
    chalk.white(`   ${result.rootCause}`)
  ];
  if (result.file) {
    terminalLines.push("", chalk.dim(`\u{1F4CD} File: ${result.file}`));
  }
  terminalLines.push(
    "",
    chalk.dim(`Confidence: ${result.confidence}% ${sourceTag}`),
    chalk.dim("---"),
    chalk.italic.gray("Generated by fixci")
  );
  const mdLines = [];
  if (result.warning) {
    mdLines.push(`> \u26A0\uFE0F **Notice**: ${result.warning}`, "");
  }
  mdLines.push(
    `### ${icon} ${label}: ${category}`,
    "",
    "#### \u{1F3AF} Actionable Fix",
    `> **${result.fix}**`,
    "",
    `**Root Cause:** ${result.rootCause}`
  );
  if (result.file) {
    mdLines.push("", `**Location:** \`${result.file}\``);
  }
  mdLines.push(
    "",
    "---",
    `<details><summary><b>Analysis Details</b></summary>`,
    "",
    `- **Source**: ${result.source === "llm" ? `Deep AI Reasoning (${result.provider})` : "Local Heuristics (Instant)"}`,
    `- **Confidence**: ${result.confidence}%`,
    "",
    "</details>",
    "",
    "*Generated by [fixci](https://github.com/Bharath-970/fixci)*"
  );
  if (result.warning) {
    terminalLines.unshift(chalk.yellow(`\u26A0\uFE0F ${result.warning}`), "");
  }
  return {
    terminal: terminalLines.join("\n"),
    markdown: mdLines.join("\n")
  };
}

// src/core/pipeline.ts
var DEFAULT_CONFIG = {
  mode: "hybrid",
  maxLines: 8
};
async function explain(rawLog, config = {}) {
  const fullConfig = { ...DEFAULT_CONFIG, ...config };
  let parsedWarning;
  try {
    const parsed = parseLogs(rawLog);
    parsedWarning = parsed.warning;
    const classified = classifyError(parsed);
    const result = await analyze(classified, fullConfig);
    return formatOutput(result);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    const terminal = (parsedWarning ? `\u26A0\uFE0F ${parsedWarning}

` : "") + `\u274C Analysis Error

Could not analyze logs: ${errorMsg}
Try running with --mode local`;
    const markdown = (parsedWarning ? `> \u26A0\uFE0F ${parsedWarning}

` : "") + `### \u274C Analysis Error

Could not analyze logs: ${errorMsg}

---
*Generated by fixci*`;
    return { terminal, markdown };
  }
}

// src/cli/index.ts
function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return void 0;
  return args[idx + 1];
}
function hasFlag(args, flag) {
  return args.includes(flag);
}
function getProviderInfo() {
  if (process.env.ANTHROPIC_API_KEY) {
    return { provider: "anthropic", apiKey: process.env.ANTHROPIC_API_KEY };
  }
  if (process.env.OPENAI_API_KEY) {
    return { provider: "openai", apiKey: process.env.OPENAI_API_KEY };
  }
  if (process.env.GEMINI_API_KEY) {
    return { provider: "google", apiKey: process.env.GEMINI_API_KEY };
  }
  return { provider: "anthropic" };
}
function printUsage() {
  console.log(`fixci \u2014 Fix your failed CI in 3 seconds. Multi-Player AI support.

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
  Set any to enable AI boost. No AI required \u2014 works instantly without it.`);
}
async function readInput(args) {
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
      process.stdin.on("data", (chunk) => data += chunk);
      process.stdin.on("end", () => resolve(data));
    });
  }
  console.error("Error: No input. Provide a log file or pipe via stdin.");
  process.exit(1);
}
async function main() {
  const args = process.argv.slice(2);
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printUsage();
    process.exit(0);
  }
  const mode = getFlag(args, "--mode") ?? "hybrid";
  const providerFlag = getFlag(args, "--provider");
  const model = getFlag(args, "--model");
  const maxLines = parseInt(getFlag(args, "--max-lines") ?? "8", 10);
  const jsonOutput = hasFlag(args, "--json");
  const { provider, apiKey } = getProviderInfo();
  const monorepo = existsSync("pnpm-workspace.yaml") || existsSync("lerna.json") || existsSync("package.json") && readFileSync("package.json", "utf-8").includes('"workspaces"');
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
      monorepo
    }
  });
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.terminal);
  }
}
main();

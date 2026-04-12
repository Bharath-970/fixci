import type { ParsedLog } from "./types.js";

const MAX_DIAGNOSTIC_CHARS = 4000;
const TAIL_CHARS_LIMIT = 500_000; // ~500KB cap for initial split
const MAX_INPUT_SIZE = 10 * 1024 * 1024; // 10MB hard cap

const ANSI_REGEX = /\x1b\[[0-9;]*[a-zA-Z]/g;

const GHA_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s*/;

const GHA_GROUP_REGEX = /^##\[(group|endgroup|command|debug)\]/;

const ERROR_PATTERNS = [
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
  /npm ERR/,
];

const STACK_TRACE_REGEX = /^\s+at\s+/;

const FILE_LINE_REGEX = /[\w./\\-]+\.[a-z]{1,4}[:(]\d+/;

const STEP_REGEX = /^##\[error\](.*)/;

function stripAnsi(line: string): string {
  return line.replace(ANSI_REGEX, "");
}

function stripTimestamp(line: string): string {
  return line.replace(GHA_TIMESTAMP_REGEX, "");
}

function isNoiseLine(line: string): boolean {
  if (GHA_GROUP_REGEX.test(line)) return true;
  if (line.trim() === "") return true;
  if (/^>/.test(line.trim()) && !/error/i.test(line)) return true;
  return false;
}

function isErrorLine(line: string): boolean {
  return ERROR_PATTERNS.some((pattern) => pattern.test(line));
}

function isStackLine(line: string): boolean {
  return STACK_TRACE_REGEX.test(line) || FILE_LINE_REGEX.test(line);
}

export function parseLogs(raw: string): ParsedLog {
  let processed = raw;
  let warning: string | undefined;

  // 1. Intelligent Tail-Truncate
  if (processed.length > TAIL_CHARS_LIMIT) {
    const tailStart = processed.length - TAIL_CHARS_LIMIT;
    // Find next newline to avoid splitting a line
    const nextNewline = processed.indexOf("\n", tailStart);
    processed = processed.slice(nextNewline === -1 ? tailStart : nextNewline + 1);
    warning = `Large log detected. Analyzing last ${Math.round(TAIL_CHARS_LIMIT / 1024)}KB for errors.`;
  }

  const rawLines = processed.split("\n");
  const cleaned = rawLines
    .map(stripAnsi)
    .map(stripTimestamp)
    .filter((line) => !isNoiseLine(line));

  const errorLines: string[] = [];
  const stackTrace: string[] = [];
  let failedStep: string | null = null;
  const contextLines = new Set<string>();

  for (let i = 0; i < cleaned.length; i++) {
    const line = cleaned[i];

    const stepMatch = line.match(STEP_REGEX);
    if (stepMatch && !failedStep) {
      failedStep = stepMatch[1].trim();
    }

    if (isErrorLine(line)) {
      errorLines.push(line);

      // 2-line context window - O(1) with Set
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
      // Prioritize stack lines but cap them
      if (stackTrace.length < 50) {
        stackTrace.push(line);
      }
    }
  }

  // Build diagnostic context string (Signal Prioritization)
  const diagnosticParts = [
    ...errorLines.slice(-20), // Top errors
    ...stackTrace.slice(0, 10), // Top stack
    ...Array.from(contextLines).slice(-20), // Context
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
  };
}

import type { ErrorCategory, ParsedLog, ClassifiedError } from "./types.js";

interface CategoryRule {
  category: ErrorCategory;
  patterns: RegExp[];
  weight: number;
}

const RULES: CategoryRule[] = [
  {
    category: "typescript",
    patterns: [
      /TS\d{4}/,
      /\btsc\b/,
      /type\s.*is not assignable/i,
      /Property .* does not exist on type/,
      /Cannot find name/,
      /has no exported member/,
      /is not assignable to parameter/,
    ],
    weight: 2,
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
      /could not resolve/i,
    ],
    weight: 2,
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
      /Tests:.*failed/,
    ],
    weight: 2,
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
      /Unhandled.*rejection/i,
    ],
    weight: 2,
  },
  {
    category: "lint",
    patterns: [
      /eslint/i,
      /\d+ problems? \(\d+ errors?/,
      /prettier/i,
      /lint.*(?:error|warning)/i,
      /\bno-unused-vars\b/,
      /\bno-explicit-any\b/,
    ],
    weight: 1.5,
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
      /Bundle (?:failed|error)/i,
    ],
    weight: 1.5,
  },
];

export function classifyError(parsed: ParsedLog): ClassifiedError {
  const scores = new Map<ErrorCategory, number>();

  const allLines = [
    ...parsed.errorLines,
    ...parsed.stackTrace.slice(0, 5),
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

  // Find highest scoring category
  let bestCategory: ErrorCategory = "unknown";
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

  // Deduplicate and select top diagnostic lines (errors + stack trace)
  const seen = new Set<string>();
  const diagnosticLines: string[] = [];

  const allDiagnosticLines = [
    ...parsed.errorLines,
    ...parsed.stackTrace.slice(0, 10),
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
    environment: parsed.environment,
  };
}

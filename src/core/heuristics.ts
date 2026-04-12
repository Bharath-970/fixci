import type { AnalysisResult, ClassifiedError } from "./types.js";

interface HeuristicRule {
  pattern: RegExp;
  rootCause: string;
  fix: string;
  extractFile?: (lines: string[]) => string | null;
}

// Extract file:line from TS error format: src/file.ts(42,5)
function extractTsFile(lines: string[]): string | null {
  for (const line of lines) {
    const match = line.match(/([\w./-]+\.tsx?)\((\d+),\d+\)/);
    if (match) return `${match[1]}:${match[2]}`;
  }
  return null;
}

// Extract file:line from stack trace
function extractStackFile(lines: string[]): string | null {
  for (const line of lines) {
    // at Object.<anonymous> (/path/to/file.ts:42:5)
    const match = line.match(/\(([\w./-]+\.[a-z]{1,4}):(\d+):\d+\)/);
    if (match) return `${match[1]}:${match[2]}`;
    // at /path/to/file.ts:42:5
    const match2 = line.match(/at\s+([\w./-]+\.[a-z]{1,4}):(\d+):\d+/);
    if (match2) return `${match2[1]}:${match2[2]}`;
  }
  return null;
}

// Extract file from generic error output
function extractGenericFile(lines: string[]): string | null {
  for (const line of lines) {
    const match = line.match(/([\w./-]+\.[a-z]{1,4}):(\d+)/);
    if (match) return `${match[1]}:${match[2]}`;
  }
  return null;
}

const TS_RULES: HeuristicRule[] = [
  {
    pattern: /TS2322/,
    rootCause: "Type mismatch in assignment",
    fix: "Adjust the type annotation or add a type assertion",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS2345/,
    rootCause: "Argument type mismatch",
    fix: "Check function parameter types — the argument doesn't match the expected type",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS2304/,
    rootCause: "Cannot find name",
    fix: "Add the missing import or install the type declaration package",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS2339/,
    rootCause: "Property does not exist on type",
    fix: "Add the property to the type definition or use a type assertion",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS2307/,
    rootCause: "Cannot find module",
    fix: "Install the missing package or fix the import path",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS18046/,
    rootCause: "Value is of type 'unknown'",
    fix: "Add type narrowing (type guard or assertion) before using the value",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS7006/,
    rootCause: "Parameter implicitly has 'any' type",
    fix: "Add an explicit type annotation to the parameter",
    extractFile: extractTsFile,
  },
  {
    pattern: /TS\d{4}/,
    rootCause: "TypeScript compilation error",
    fix: "Check the error code and fix the type issue at the indicated location",
    extractFile: extractTsFile,
  },
];

const DEPENDENCY_RULES: HeuristicRule[] = [
  {
    pattern: /ERESOLVE/,
    rootCause: "Dependency version conflict",
    fix: "Run `npm install --legacy-peer-deps` or resolve the version conflict in package.json",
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
    },
  },
  {
    pattern: /peer dep/i,
    rootCause: "Peer dependency conflict",
    fix: "Check conflicting package versions and align them in package.json",
  },
  {
    pattern: /npm ERR.*404/,
    rootCause: "Package not found in registry",
    fix: "Check the package name for typos or verify it exists on npm",
  },
  {
    pattern: /npm ERR/,
    rootCause: "npm installation error",
    fix: "Delete node_modules and package-lock.json, then run `npm install`",
  },
];

const TEST_RULES: HeuristicRule[] = [
  {
    pattern: /Expected.*(?:to be|to equal)\s+"?([^"]*)"?.*(?:but received|Received)\s+"?([^"]*)"?/i,
    rootCause: "Assertion mismatch",
    fix: "Expected value doesn't match received — check the logic producing the result",
    extractFile: extractStackFile,
  },
  {
    pattern: /Expected.*but/i,
    rootCause: "Test assertion failed",
    fix: "Check the expected vs actual values in the failing assertion",
    extractFile: extractStackFile,
  },
  {
    pattern: /Snapshot.*(?:mismatch|obsolete)/i,
    rootCause: "Snapshot mismatch",
    fix: "Run tests with `--update` flag to update snapshots, or fix the component output",
    extractFile: extractStackFile,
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
    },
  },
];

const RUNTIME_RULES: HeuristicRule[] = [
  {
    pattern: /Cannot read properties of (?:undefined|null) \(reading '(\w+)'\)/,
    rootCause: "Null/undefined property access",
    fix: "Add a null check before accessing the property",
    extractFile: extractStackFile,
  },
  {
    pattern: /(\w+) is not a function/,
    rootCause: "Called a non-function value",
    fix: "Check the import — the value is not callable or was imported incorrectly",
    extractFile: extractStackFile,
  },
  {
    pattern: /(\w+) is not defined/,
    rootCause: "Undefined variable reference",
    fix: "Add the missing import or variable declaration",
    extractFile: extractStackFile,
  },
  {
    pattern: /Maximum call stack size exceeded/,
    rootCause: "Infinite recursion",
    fix: "Add a base case to the recursive function or break the circular dependency",
    extractFile: extractStackFile,
  },
  {
    pattern: /TypeError:|ReferenceError:|RangeError:/,
    rootCause: "Runtime error",
    fix: "Check the stack trace for the source of the error",
    extractFile: extractStackFile,
  },
];

const LINT_RULES: HeuristicRule[] = [
  {
    pattern: /(\d+) problems? \((\d+) errors?/,
    rootCause: "ESLint violations",
    fix: "Run `npx eslint --fix .` to auto-fix, then manually fix remaining errors",
    extractFile: extractGenericFile,
  },
  {
    pattern: /prettier/i,
    rootCause: "Formatting violations",
    fix: "Run `npx prettier --write .` to auto-format all files",
    extractFile: extractGenericFile,
  },
];

const BUILD_RULES: HeuristicRule[] = [
  {
    pattern: /Module build failed/,
    rootCause: "Module build failure",
    fix: "Check the loader configuration and the source file for syntax errors",
    extractFile: extractGenericFile,
  },
  {
    pattern: /build failed/i,
    rootCause: "Build process failed",
    fix: "Check the build output for the specific error and fix the source file",
    extractFile: extractGenericFile,
  },
];

const CATEGORY_RULES: Record<string, HeuristicRule[]> = {
  typescript: TS_RULES,
  dependency: DEPENDENCY_RULES,
  "test-failure": TEST_RULES,
  runtime: RUNTIME_RULES,
  lint: LINT_RULES,
  build: BUILD_RULES,
};

const GENERIC_FIXES: Record<string, { rootCause: string; fix: string }> = {
  typescript: {
    rootCause: "TypeScript compilation error",
    fix: "Check the error code and fix the type issue at the indicated location",
  },
  dependency: {
    rootCause: "Dependency installation error",
    fix: "Delete node_modules and package-lock.json, then run `npm install`",
  },
  "test-failure": {
    rootCause: "Test assertion failed",
    fix: "Check the failing test output for expected vs actual values",
  },
  runtime: {
    rootCause: "Runtime error",
    fix: "Check the stack trace for the error source",
  },
  lint: {
    rootCause: "Linting violation",
    fix: "Run the linter with --fix flag to auto-fix issues",
  },
  build: {
    rootCause: "Build process failed",
    fix: "Check the build output for the specific error",
  },
  unknown: {
    rootCause: "CI step failed",
    fix: "Check the last failing step manually",
  },
};

export function analyzeWithHeuristics(
  classified: ClassifiedError,
): AnalysisResult {
  const rules = CATEGORY_RULES[classified.category] ?? [];
  const allText = classified.diagnosticLines.join("\n");

  for (const rule of rules) {
    if (rule.pattern.test(allText)) {
      const file = rule.extractFile
        ? rule.extractFile(classified.diagnosticLines)
        : extractGenericFile(classified.diagnosticLines);

      return {
        category: classified.category,
        rootCause: rule.rootCause,
        fix: rule.fix,
        file,
        confidence: Math.min(classified.confidence + 10, 75),
        source: "local",
      };
    }
  }

  // Generic fallback for the category
  const generic = GENERIC_FIXES[classified.category] ?? GENERIC_FIXES.unknown;

  return {
    category: classified.category,
    rootCause: generic.rootCause,
    fix: generic.fix,
    file: extractGenericFile(classified.diagnosticLines),
    confidence: Math.max(classified.confidence - 10, 30),
    source: "local",
  };
}

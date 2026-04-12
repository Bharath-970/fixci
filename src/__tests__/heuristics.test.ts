import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseLogs } from "../core/parser.js";
import { classifyError } from "../core/classifier.js";
import { analyzeWithHeuristics } from "../core/heuristics.js";

const fixturesDir = join(import.meta.dirname, "fixtures");

function heuristicResult(name: string) {
  const logs = readFileSync(join(fixturesDir, name), "utf-8");
  const parsed = parseLogs(logs);
  const classified = classifyError(parsed);
  return analyzeWithHeuristics(classified);
}

describe("analyzeWithHeuristics", () => {
  it("provides fix for TypeScript errors", () => {
    const result = heuristicResult("typescript.txt");
    expect(result.category).toBe("typescript");
    expect(result.source).toBe("local");
    expect(result.fix).toBeTruthy();
    expect(result.rootCause).toBeTruthy();
    expect(result.confidence).toBeGreaterThan(0);
  });

  it("extracts file from TypeScript errors", () => {
    const result = heuristicResult("typescript.txt");
    expect(result.file).toMatch(/\.tsx?:\d+/);
  });

  it("provides fix for dependency errors", () => {
    const result = heuristicResult("dependency.txt");
    expect(result.category).toBe("dependency");
    expect(result.fix).toContain("npm install");
    expect(result.source).toBe("local");
  });

  it("provides fix for test failures", () => {
    const result = heuristicResult("test-failure.txt");
    expect(result.category).toBe("test-failure");
    expect(result.fix).toBeTruthy();
    expect(result.source).toBe("local");
  });

  it("provides fix for runtime errors", () => {
    const result = heuristicResult("runtime.txt");
    expect(result.category).toBe("runtime");
    expect(result.fix).toContain("null check");
    expect(result.file).toBeTruthy();
    expect(result.source).toBe("local");
  });

  it("provides fix for lint errors", () => {
    const result = heuristicResult("lint.txt");
    expect(result.category).toBe("lint");
    expect(result.fix).toBeTruthy();
    expect(result.source).toBe("local");
  });

  it("provides generic fallback for unknown errors", () => {
    const classified = {
      category: "unknown" as const,
      confidence: 20,
      diagnosticLines: ["some random output"],
    };
    const result = analyzeWithHeuristics(classified);
    expect(result.category).toBe("unknown");
    expect(result.fix).toBeTruthy();
    expect(result.source).toBe("local");
    expect(result.confidence).toBeGreaterThan(0);
  });

  it("never returns empty fix or rootCause", () => {
    const categories = [
      "typescript",
      "dependency",
      "test-failure",
      "runtime",
      "lint",
      "build",
      "unknown",
    ] as const;

    for (const category of categories) {
      const result = analyzeWithHeuristics({
        category,
        confidence: 50,
        diagnosticLines: [],
      });
      expect(result.fix).toBeTruthy();
      expect(result.rootCause).toBeTruthy();
    }
  });
});

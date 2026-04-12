import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseLogs } from "../core/parser.js";
import { classifyError } from "../core/classifier.js";

const fixturesDir = join(import.meta.dirname, "fixtures");

function classifyFixture(name: string) {
  const logs = readFileSync(join(fixturesDir, name), "utf-8");
  return classifyError(parseLogs(logs));
}

describe("classifyError", () => {
  it("classifies TypeScript errors", () => {
    const result = classifyFixture("typescript.txt");
    expect(result.category).toBe("typescript");
    expect(result.confidence).toBeGreaterThan(30);
  });

  it("classifies dependency errors", () => {
    const result = classifyFixture("dependency.txt");
    expect(result.category).toBe("dependency");
    expect(result.confidence).toBeGreaterThan(30);
  });

  it("classifies test failures", () => {
    const result = classifyFixture("test-failure.txt");
    expect(result.category).toBe("test-failure");
    expect(result.confidence).toBeGreaterThan(30);
  });

  it("classifies runtime errors", () => {
    const result = classifyFixture("runtime.txt");
    expect(result.category).toBe("runtime");
    expect(result.confidence).toBeGreaterThan(30);
  });

  it("classifies lint errors", () => {
    const result = classifyFixture("lint.txt");
    expect(result.category).toBe("lint");
    expect(result.confidence).toBeGreaterThan(30);
  });

  it("falls back to unknown for garbage input", () => {
    const parsed = parseLogs("hello world\nnothing useful here\n");
    const result = classifyError(parsed);
    expect(result.category).toBe("unknown");
  });

  it("deduplicates diagnostic lines", () => {
    const logs = "error TS2322: Type mismatch\nerror TS2322: Type mismatch\n";
    const parsed = parseLogs(logs);
    const result = classifyError(parsed);
    // Should deduplicate
    const unique = new Set(result.diagnosticLines);
    expect(unique.size).toBe(result.diagnosticLines.length);
  });

  it("limits diagnostic lines to 30", () => {
    const logs = Array.from(
      { length: 50 },
      (_, i) => `error TS${2300 + i}: Error ${i}`,
    ).join("\n");
    const parsed = parseLogs(logs);
    const result = classifyError(parsed);
    expect(result.diagnosticLines.length).toBeLessThanOrEqual(30);
  });
});

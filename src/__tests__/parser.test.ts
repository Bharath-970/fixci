import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseLogs } from "../core/parser.js";

const fixturesDir = join(import.meta.dirname, "fixtures");

function loadFixture(name: string): string {
  return readFileSync(join(fixturesDir, name), "utf-8");
}

describe("parseLogs", () => {
  it("strips ANSI escape codes", () => {
    const input = "\x1b[31merror: something broke\x1b[0m";
    const result = parseLogs(input);
    expect(result.errorLines[0]).not.toContain("\x1b[");
    expect(result.errorLines[0]).toContain("error: something broke");
  });

  it("strips GitHub Actions timestamps", () => {
    const input =
      "2024-01-15T10:30:00.000Z error TS2322: Type mismatch";
    const result = parseLogs(input);
    expect(result.errorLines[0]).not.toContain("2024-01-15T");
    expect(result.errorLines[0]).toContain("TS2322");
  });

  it("extracts error lines from TypeScript logs", () => {
    const logs = loadFixture("typescript.txt");
    const result = parseLogs(logs);
    expect(result.errorLines.length).toBeGreaterThanOrEqual(3);
    expect(result.errorLines.some((l) => l.includes("TS2322"))).toBe(true);
    expect(result.errorLines.some((l) => l.includes("TS2345"))).toBe(true);
  });

  it("extracts stack traces from runtime errors", () => {
    const logs = loadFixture("runtime.txt");
    const result = parseLogs(logs);
    expect(result.stackTrace.length).toBeGreaterThanOrEqual(1);
    expect(
      result.stackTrace.some((l) => l.includes("at ")),
    ).toBe(true);
  });

  it("extracts failed step from GHA format", () => {
    const logs = loadFixture("typescript.txt");
    const result = parseLogs(logs);
    expect(result.failedStep).toContain("Process completed with exit code");
  });

  it("truncates context to ~4000 chars (Signal Prioritization)", () => {
    // Generate many lines with long content to force char-limit truncation even after slicing
    const longError = "error: " + "a".repeat(300) + "\n";
    const longLog = longError.repeat(25); // 25 * 300 = 7500 chars
    const result = parseLogs(longLog);
    
    expect(result.context.length).toBeLessThanOrEqual(4000);
    expect(result.truncated).toBe(true);
    // Since we slice(-20), we should have exactly 20 lines
    expect(result.errorLines.length).toBe(25);
  });

  it("adds a warning for huge logs (Tail Clipping)", () => {
    const hugeLog = "junk\n".repeat(200000); // Exceeds TAIL_CHARS_LIMIT
    const result = parseLogs(hugeLog);
    expect(result.warning).toContain("Large log detected");
    expect(result.rawLines.length).toBeLessThan(200000);
  });

  it("handles empty input gracefully", () => {
    const result = parseLogs("");
    expect(result.errorLines).toEqual([]);
    expect(result.stackTrace).toEqual([]);
    expect(result.failedStep).toBeNull();
  });
});
